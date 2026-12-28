// A page for phones on the home network: search, start a movie, and work as a remote.
// It is off until it is switched on in the app, and a phone must first type the code shown on the TV.
const http = require('http'), os = require('os'), fs = require('fs'), path = require('path'), crypto = require('crypto'), dgram = require('dgram');
const KEYS = ['up', 'down', 'left', 'right', 'ok', 'back', 'home', 'toggle', 'rewind', 'forward', 'stop'];
let server = null, port = 0, code = '', token = '', commands = [], waiting = null, state = {}, titles = [], phoneAt = 0, appAt = 0, wrong = 0, lockedUntil = 0;
const sockets = new Set();

// The address on the network that leads to the NAS. Nothing is sent; the system only picks the way.
const towards = (location) => new Promise((ok) => {
  const s = dgram.createSocket('udp4');
  const done = (a) => { try { s.close(); } catch (e) { /* closed */ } ok(a && a !== '0.0.0.0' && !a.startsWith('127.') ? a : anyAddress()); };
  s.on('error', () => done());
  try { s.connect(9, new URL(location).hostname, () => done(s.address().address)); } catch (e) { done(); }
});
const anyAddress = () => {
  const all = [].concat(...Object.values(os.networkInterfaces())).filter((n) => n && (n.family === 'IPv4' || n.family === 4) && !n.internal).map((n) => n.address);
  return all.find((a) => /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(a)) || all[0] || '127.0.0.1';
};
const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b)); return y.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y); };

function push(command) {
  if (commands.length < 50) commands.push(command);
  if (waiting) waiting();
}
function valid(c) {
  if (!c || typeof c !== 'object') return null;
  if (c.type === 'key' && KEYS.includes(c.key)) return { type: 'key', key: c.key };
  if ((c.type === 'play' || c.type === 'open') && typeof c.key === 'string' && titles.some((t) => t.key === c.key)) return { type: c.type, key: c.key };
  if (c.type === 'text' && typeof c.text === 'string') return { type: 'text', text: c.text.replace(/[\u0000-\u001f]/g, '').slice(0, 40) };
  return null;
}
async function answer(req, res) {
  const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
  // Only a plain address is accepted, so a web page elsewhere cannot reach this through its own name.
  if (!/^(\d{1,3}(\.\d{1,3}){3}|localhost)(:\d+)?$/.test(req.headers.host || '')) return send(403, {});
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src https://image.tmdb.org" });
    return res.end(fs.readFileSync(path.join(__dirname, 'remote.html')));
  }
  // Browsers do not let other websites send this type without asking first, and that is never allowed here.
  if (req.method !== 'POST' || !/^application\/json/.test(req.headers['content-type'] || '')) return send(404, {});
  let body = '';
  for await (const c of req) { body += c; if (body.length > 2000) { res.setHeader('Connection', 'close'); return send(413, {}); } }
  let data;
  try { data = JSON.parse(body) || {}; } catch (e) { return send(400, {}); }
  if (req.url === '/pair') {
    if (Date.now() < lockedUntil) return send(429, {});
    if (!same(data.code, code)) { if (++wrong >= 5) { wrong = 0; lockedUntil = Date.now() + 60000; } return send(403, {}); }
    wrong = 0; phoneAt = Date.now();
    push({ type: 'paired' });
    return send(200, { token });
  }
  if (!same(req.headers['x-token'], token)) return send(401, {});
  phoneAt = Date.now();
  if (req.url === '/state') return send(200, { ...state, open: Date.now() - appAt < 40000, count: titles.length });
  if (req.url === '/titles') return send(200, { titles });
  if (req.url === '/do') { const c = valid(data); if (c) push(c); return send(c ? 200 : 400, {}); }
  return send(404, {});
}
const listen = (p) => new Promise((ok, no) => {
  const s = http.createServer((q, r) => { answer(q, r).catch(() => { try { r.destroy(); } catch (e) { /* gone */ } }); });
  s.on('connection', (c) => { sockets.add(c); c.on('close', () => sockets.delete(c)); });
  s.once('error', no);
  s.listen(p, process.env.REMOTE_HOST || '0.0.0.0', () => ok(s));
});
async function turnOn(p) {
  if (!/^\d{6}$/.test(p.code) || !/^[0-9a-f]{32,}$/.test(p.token)) throw new Error('The code is not valid');
  code = p.code; token = p.token;
  for (let n = 8420; !server; n++) try { server = await listen(n); port = n; } catch (e) { if (n >= 8424) throw e; }
  return { address: `${await towards(p.location)}:${port}` };
}
function turnOff() {
  if (server) server.close();
  for (const s of sockets) s.destroy();
  server = null; code = ''; token = ''; commands = []; titles = []; state = {};
  if (waiting) waiting();
  return {};
}
// Waits up to 20 seconds for something to do. The open question also keeps this service running.
async function next() {
  appAt = Date.now();
  if (waiting) waiting();
  if (server && !commands.length) await new Promise((ok) => { const done = () => { clearTimeout(timer); if (waiting === done) waiting = null; ok(); }; const timer = setTimeout(done, 20000); waiting = done; });
  appAt = Date.now();
  return { on: !!server, commands: commands.splice(0), phone: Date.now() - phoneAt < 15000 };
}
function tell(p) {
  if (p.state) state = p.state;
  if (p.titles) titles = p.titles;
  return { phone: Date.now() - phoneAt < 15000 };
}
module.exports = { turnOn, turnOff, next, tell };
