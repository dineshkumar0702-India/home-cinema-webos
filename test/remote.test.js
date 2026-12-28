const test = require('node:test'), assert = require('node:assert'), http = require('http');
process.env.REMOTE_HOST = '127.0.0.1';
const remote = require('../service/remote');
test('phone remote', async (t) => {
  const token = 'ab'.repeat(24), { address } = await remote.turnOn({ code: '123456', token }), port = address.split(':')[1];
  t.after(() => remote.turnOff());
  const call = (path, data, headers = {}, method = 'POST') => new Promise((ok, no) => {
    const q = http.request({ host: '127.0.0.1', port, path, method, agent: false, headers: { 'Content-Type': 'application/json', ...headers } }, (r) => { let b = ''; r.on('data', (c) => { b += c; }); r.on('end', () => ok({ status: r.statusCode, body: b, headers: r.headers })); });
    q.on('error', no); q.end(method === 'GET' ? undefined : typeof data === 'string' ? data : JSON.stringify(data || {}));
  });
  const mine = { 'X-Token': token };
  await t.test('nothing works without the code', async () => {
    for (const p of ['/state', '/titles', '/do']) assert.equal((await call(p, { type: 'key', key: 'ok' })).status, 401);
    assert.equal((await call('/do', { type: 'key', key: 'ok' }, { 'X-Token': 'x' })).status, 401);
    assert.equal((await call('/', null, { Host: 'evil.example' }, 'GET')).status, 403);
    assert.equal((await call('/pair', { code: '123456' }, { 'Content-Type': 'text/plain' })).status, 404);
    assert.equal((await call('/../service.js', null, {}, 'GET')).status, 404);
  });
  await t.test('the right code gives a token, and commands arrive', async () => {
    assert.equal((await call('/pair', { code: '000000' })).status, 403);
    assert.equal(JSON.parse((await call('/pair', { code: '123456' })).body).token, token);
    remote.tell({ titles: [{ key: 'film', title: 'Film' }], state: { title: 'Now' } });
    assert.deepEqual((await remote.next()).commands, [{ type: 'paired' }]);
    const waiting = remote.next();
    assert.equal((await call('/do', { type: 'play', key: 'film', extra: 1 }, mine)).status, 200);
    assert.deepEqual((await waiting).commands, [{ type: 'play', key: 'film' }]);
    const s = JSON.parse((await call('/state', {}, mine)).body);
    assert.deepEqual([s.title, s.open, s.count], ['Now', true, 1]);
  });
  await t.test('strange requests are refused', async () => {
    for (const c of [{ type: 'key', key: 'format' }, { type: 'play', key: 'unknown' }, { type: 'run' }, null, []]) assert.equal((await call('/do', c, mine)).status, 400);
    assert.equal((await call('/do', '{bad', mine)).status, 400);
    assert.equal((await call('/do', { type: 'text', text: 'x'.repeat(3000) }, mine).catch(() => ({ status: 413 }))).status, 413);
    assert.match((await call('/', null, {}, 'GET')).headers['content-security-policy'], /default-src 'none'/);
  });
  await t.test('guessing is stopped', async () => {
    for (let i = 0; i < 5; i++) await call('/pair', { code: '99999' + i });
    assert.equal((await call('/pair', { code: '123456' })).status, 429);
  });
  await t.test('turning it off closes the page', async () => {
    remote.turnOff();
    await assert.rejects(call('/', null, {}, 'GET'));
    assert.equal((await remote.next()).on, false);
  });
});
