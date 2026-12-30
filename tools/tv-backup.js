// Saves watch history, languages, favourites, playlists and settings from the TV, or puts them back.
//   npm run backup -- DEVICE            npm run restore -- DEVICE [file]
//   npm run kids-off -- DEVICE          leaves kids mode and removes a forgotten PIN
const { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const [, , mode, device, given] = process.argv;
const root = path.join(__dirname, '..'), dir = path.join(root, 'backups');
const REBUILT = ['art', 'library', 'music', 'location', 'remote', 'devMode']; // the app makes these again by itself
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (m) => { throw new Error(m); };
if (typeof WebSocket === 'undefined') { console.error('This command needs Node.js 22 or newer.'); process.exit(1); }

function check(data) {
  if (!data || data.app !== 'home-cinema' || !data.values || typeof data.values !== 'object') fail('This is not a Home Cinema backup.');
  for (const v of Object.values(data.values)) { if (typeof v !== 'string') fail('The backup is damaged.'); JSON.parse(v); }
  return data;
}
async function connect() {
  const ins = spawn(process.execPath, [path.join(root, 'node_modules/@webos-tools/cli/bin/ares-inspect.js'), '--device', device, '--app', 'com.homecinema.nas'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', port;
  ins.stdout.on('data', (d) => { out += d; }); ins.stderr.on('data', (d) => { out += d; });
  try {
    for (let i = 0; i < 125 && !port && ins.exitCode === null; i++) { port = (out.match(/localhost:(\d+)/) || [])[1]; await sleep(200); }
    if (!port) fail('Cannot reach the TV. Check that it is on, that Developer Mode is on, and the device name.\n' + out.trim());
    const pages = await (await fetch(`http://localhost:${port}/json`)).json();
    const page = pages.find((p) => /homecinema/.test(p.url)) || fail('Home Cinema is not open on the TV.');
    const ws = new WebSocket(page.webSocketDebuggerUrl.replace(/ws:\/\/[^/]+/, `ws://localhost:${port}`));
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('The TV closed the connection.')); });
    let id = 0; const wait = {};
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (wait[d.id]) wait[d.id](d); };
    const run = async (expression) => {
      const r = await new Promise((ok) => { wait[++id] = ok; ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })); });
      if (!r.result || r.result.exceptionDetails) fail('The TV app reported a problem.');
      return r.result.result.value;
    };
    // The app may only just have opened.
    for (let i = 0; i < 50 && !(await run("document.readyState === 'complete' && typeof playing !== 'undefined' && typeof audio !== 'undefined'")); i++) await sleep(200);
    return { run, close: () => { ws.close(); ins.kill(); } };
  } catch (e) { ins.kill(); throw e; }
}
async function save(tv, label = '') {
  const all = JSON.parse(await tv.run('JSON.stringify({...localStorage})'));
  const values = Object.fromEntries(Object.entries(all).filter(([k]) => !REBUILT.includes(k)));
  const data = check({ app: 'home-cinema', saved: new Date().toISOString(), values });
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `home-cinema-${data.saved.slice(0, 19).replace(/[:T]/g, '-')}${label}.json`);
  fs.writeFileSync(file, JSON.stringify(data, null, 1));
  check(JSON.parse(fs.readFileSync(file, 'utf8')));
  return { file, watched: Object.entries(values).filter(([k]) => /(^|:)progress$/.test(k)).reduce((n, [, v]) => n + Object.keys(JSON.parse(v)).length, 0) };
}
async function main() {
  if (!['backup', 'restore', 'kids-off'].includes(mode) || !device) fail('Use: npm run backup -- DEVICE   or   npm run restore -- DEVICE [file]');
  let data, source;
  if (mode === 'restore') {
    source = given || (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^home-cinema-[\d-]+\.json$/.test(f)).sort().map((f) => path.join(dir, f)).pop() : null) || fail('No backup found in the backups folder.');
    data = check(JSON.parse(fs.readFileSync(source, 'utf8')));
  }
  const tv = await connect();
  try {
    if (mode === 'backup') { const s = await save(tv); console.log(`Saved ${s.watched} watched titles and your settings to\n${s.file}`); return; }
    if (await tv.run('!!playing || !audio.paused')) fail('Something is playing on the TV. Stop it first.');
    if (mode === 'kids-off') {
      await tv.run("(() => { const k = JSON.parse(localStorage.getItem('kids') || '{}'); localStorage.setItem('kids', JSON.stringify({ ...k, on: false, pin: '' })); if (k.on) localStorage.setItem('profile', JSON.stringify(k.from || '')); location.reload(); })()");
      console.log('Kids mode is off and its PIN is removed.');
      return;
    }
    const before = await save(tv, '-before-restore');
    await tv.run(`(() => { const v = ${JSON.stringify(data.values)}, keep = ${JSON.stringify(REBUILT)}; for (const k of Object.keys(localStorage)) if (!keep.includes(k)) localStorage.removeItem(k); for (const k of Object.keys(v)) localStorage.setItem(k, v[k]); location.reload(); })()`);
    console.log(`Restored ${path.basename(source)}. What was on the TV before is in\n${before.file}`);
  } finally { tv.close(); }
}
main().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
