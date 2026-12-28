const test = require('node:test'), assert = require('node:assert'), http = require('http'), zlib = require('zlib');
const { listTracks, readLines, cleanText } = require('../service/subtitles');
const { unpack } = require('../service/pgs');

const num = (n, len) => { const b = Buffer.alloc(len); for (let i = len - 1; i >= 0; i--) { b[i] = n % 256; n = Math.floor(n / 256); } return b; };
const el = (id, ...parts) => { const d = Buffer.concat(parts.map((x) => (Buffer.isBuffer(x) ? x : typeof x === 'string' ? Buffer.from(x) : num(x, 4)))); const size = num(d.length, 4); size[0] |= 0x10; return Buffer.concat([Buffer.from(id, 'hex'), size, d]); };
const seg = (type, ...bytes) => { const d = Buffer.from(bytes.flat()); return Buffer.concat([Buffer.from([type]), num(d.length, 2), d]); };

function sampleMkv() {
  const block = (track, data) => el('a0', el('a1', Buffer.from([0x80 | track, 0, 0, 0]), data));
  const picture = Buffer.concat([
    seg(0x16, 7, 128, 4, 56, 16, 0, 1, 0x80, 0, 0, 1, 0, 5, 0, 0, 0, 100, 3, 132), // 1920x1080, object 5 at 100,900
    seg(0x14, 0, 0, 1, 235, 128, 128, 255),
    seg(0x15, 0, 5, 0, 0xc0, 0, 0, 12, 0, 3, 0, 2, 0, 0x83, 1, 0, 0, 1, 0, 2, 0, 0)]);
  const a = block(2, Buffer.from('<i>Hello</i>\r\nworld')), b = block(2, Buffer.from('Second')), c = block(3, zlib.deflateSync(picture));
  const cluster = el('1f43b675', a, b, c);
  const tracks = el('1654ae6b', el('ae', el('d7', 1), el('83', 1), el('86', 'V_TEST')),
    el('ae', el('d7', 2), el('83', 17), el('86', 'S_TEXT/UTF8'), el('22b59c', 'fre'), el('536e', 'Forced')),
    el('ae', el('d7', 3), el('83', 17), el('86', 'S_HDMV/PGS'), el('6d80', el('6240', el('5034')))));
  const seek = (pos) => el('114d9b74', el('4dbb', el('53ab', Buffer.from('1c53bb6b', 'hex')), el('53ac', pos)));
  const clusterAt = seek(0).length + tracks.length;
  const cue = (time, track, offset, ...rest) => el('bb', el('b3', time), el('b7', el('f7', track), el('f1', clusterAt), el('f0', offset), ...rest));
  const cues = el('1c53bb6b', cue(1000, 2, 0, el('b2', 2000)), cue(60000, 2, a.length, el('b2', 1500)), cue(5000, 3, a.length + b.length));
  return Buffer.concat([el('1a45dfa3', 'x'), el('18538067', seek(clusterAt + cluster.length), tracks, cluster, cues)]);
}

test('reads subtitle lines and pictures from an MKV over HTTP', async (t) => {
  const file = sampleMkv();
  const server = http.createServer((q, r) => { const [, a, b] = q.headers.range.match(/(\d+)-(\d+)/); const part = file.subarray(+a, +b + 1); r.writeHead(206, { 'Content-Length': part.length }); r.end(part); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}/a.mkv`;
  assert.deepEqual((await listTracks(url)).map((x) => [x.id, x.language, x.forced, x.image]), [[2, 'fre', true, false], [3, 'eng', false, true]]);
  assert.deepEqual(await readLines(url, 2, 0, 30), [{ id: 0, start: 1, end: 3, text: 'Hello\nworld' }]);
  assert.deepEqual((await readLines(url, 2, 61, 90)).map((l) => l.text), ['Second']);
  assert.deepEqual(await readLines(url, 2, 10, 30), []);
  const [p] = await readLines(url, 3, 0, 30);
  assert.deepEqual([p.start, p.picture.w, p.picture.images[0].x, p.picture.images[0].y, p.picture.images[0].w, p.picture.images[0].h], [5, 1920, 100, 900, 3, 2]);
  assert.equal(Buffer.from(p.picture.images[0].png, 'base64').toString('latin1', 1, 4), 'PNG');
});
test('unpacks picture runs', () => assert.deepEqual([...unpack(Buffer.from([0, 0x83, 1, 0, 0, 1, 0, 2, 0, 0]), 3, 2)], [1, 1, 1, 1, 0, 0]));
test('cleans styled text', () => {
  assert.equal(cleanText(Buffer.from('0,0,Default,,0,0,0,,{\\an8}Hi, you\\Nthere'), 'ass'), 'Hi, you\nthere');
  assert.equal(cleanText(Buffer.from('2 < 3 <font color="red">ok</font>'), 'text'), '2 < 3 ok');
});
test('recognises HDR from HEVC setup data', () => {
  const { hevcIsHdr } = require('../service/mkv');
  const setup = (sei) => Buffer.concat([Buffer.alloc(22), Buffer.from([1, 39, 0, 1, 0, sei.length]), sei]);
  const note = (s) => Buffer.concat([Buffer.from([0x4e, 1, 5, s.length]), Buffer.from(s)]);
  assert.equal(hevcIsHdr(setup(Buffer.from([0x4e, 1, 137, 2, 0, 0, 0x80]))), true);
  assert.equal(hevcIsHdr(setup(note('x265 colorprim=9 transfer=16 colormatrix=9'))), true);
  assert.equal(hevcIsHdr(setup(note('x265 colorprim=1 transfer=1 colormatrix=1'))), false);
  assert.equal(hevcIsHdr(Buffer.alloc(10)), false);
});
