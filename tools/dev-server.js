// PC preview: http://localhost:8377 (this computer only)
const http = require('http'), fs = require('fs'), path = require('path');
process.env.REMOTE_HOST = process.env.REMOTE_HOST || '127.0.0.1'; // the phone page also stays on this computer
const methods = require('../service/methods');
const root = path.join(__dirname, '..', 'app');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.wav': 'audio/wav', '.json': 'application/json' };
http.createServer(async (req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  if (p.startsWith('/api/')) {
    const name = p.slice(5);
    // Other web pages must not be able to use this server.
    if (req.method !== 'POST' || !Object.keys(methods).includes(name) || req.headers.origin !== `http://${req.headers.host}`) { res.writeHead(403); return res.end(); }
    let body = '', out;
    try { for await (const c of req) body += c; out = { returnValue: true, ...await methods[name](JSON.parse(body)) }; } catch (e) { out = { returnValue: false, errorText: e.message }; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(out));
  }
  const file = path.join(root, p === '/' ? 'index.html' : p);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}).listen(process.env.PORT || 8377, '127.0.0.1', function () { console.log(`Preview: http://localhost:${this.address().port}`); });
