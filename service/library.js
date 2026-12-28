// DLNA client and title parsing. Runs on the TV (Node 16) and in the PC preview.
const http = require('http');
const fs = require('fs');
const path = require('path');
const dgram = require('dgram');
const { buildMusic } = require('./music');

// Optional: the address of the media server's description file, for networks where it is not found by itself.
function givenAddress() {
  try { return [fs.readFileSync(path.join(__dirname, 'nas-address.txt'), 'utf8').trim()].filter(Boolean); } catch (e) { return []; }
}
const CD = 'urn:schemas-upnp-org:service:ContentDirectory:1';

function unescapeXml(s) {
  return String(s || '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}
const escapeXml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pick = (s, re) => (s.match(re) || [])[1];

function request(url, { method = 'GET', headers = {}, body, timeout = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('error', reject);
      res.on('end', () => {
        clearTimeout(timer);
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode === 200) resolve(text);
        else reject(new Error(`NAS answered HTTP ${res.statusCode}`));
      });
    });
    const timer = setTimeout(() => req.destroy(new Error('NAS did not answer in time')), timeout);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    req.end(body);
  });
}

function discover(wait = 3000) {
  return new Promise((resolve) => {
    const found = new Set();
    const sock = dgram.createSocket('udp4');
    let closed = false;
    const finish = () => { if (!closed) { closed = true; sock.close(); resolve([...found]); } };
    sock.on('error', finish);
    sock.on('message', (m) => {
      const text = m.toString();
      const loc = pick(text, /^location:\s*(\S+)/im);
      if (loc && /MediaServer/i.test(text)) found.add(loc);
    });
    const msg = Buffer.from(['M-SEARCH * HTTP/1.1', 'HOST: 239.255.255.250:1900', 'MAN: "ssdp:discover"',
      'MX: 2', 'ST: urn:schemas-upnp-org:device:MediaServer:1', '', ''].join('\r\n'));
    sock.bind(() => {
      for (let i = 0; i < 2; i++) sock.send(msg, 1900, '239.255.255.250', (e) => { if (e) finish(); });
    });
    setTimeout(finish, wait);
  });
}

async function connect(location) {
  const xml = await request(location, { timeout: 4000 });
  const svc = (xml.match(/<service>[\s\S]*?<\/service>/g) || []).find((s) => s.includes('ContentDirectory'));
  if (!svc) throw new Error('No media library on this device');
  return {
    location,
    name: unescapeXml(pick(xml, /<friendlyName>(.*?)<\/friendlyName>/)).replace(/^%|%$/g, ''),
    control: new URL(pick(svc, /<controlURL>\s*(.*?)\s*<\/controlURL>/), location).href,
  };
}

function parseDidl(didl) {
  const title = (x) => unescapeXml(pick(x, /<dc:title>([\s\S]*?)<\/dc:title>/));
  const containers = [...didl.matchAll(/<container ([^>]*)>([\s\S]*?)<\/container>/g)]
    .map((m) => ({ id: unescapeXml(pick(m[1], /\bid="([^"]*)"/)), title: title(m[2]) }));
  const items = [...didl.matchAll(/<item [\s\S]*?<\/item>/g)].map(([x]) => {
    const res = [...x.matchAll(/<res ([^>]*)>([^<]*)<\/res>/g)].find((r) => /http-get:[^:]*:video\//.test(r[1]));
    if (!res) return null;
    return {
      title: title(x),
      url: unescapeXml(res[2].trim()),
      mime: pick(res[1], /http-get:[^:]*:([^:"]+)/),
      size: +(pick(res[1], /\bsize="(\d+)"/) || 0),
      duration: seconds(pick(res[1], /\bduration="([^"]*)"/)),
      resolution: pick(res[1], /\bresolution="([^"]*)"/) || '',
      added: +(pick(x, /<pv:addedTime>(\d+)/) || 0) || Math.floor(Date.parse(pick(x, /<dc:date>([^<]+)/)) / 1000) || 0,
      changed: +(pick(x, /<pv:modificationTime>(\d+)/) || 0),
    };
  }).filter(Boolean);
  const songs = [...didl.matchAll(/<item [\s\S]*?<\/item>/g)].map(([x]) => {
    const res = [...x.matchAll(/<res ([^>]*)>([^<]*)<\/res>/g)].find((r) => /http-get:[^:]*:audio\//.test(r[1]));
    if (!res) return null;
    const field = (name) => unescapeXml(pick(x, new RegExp(`<upnp:${name}[^>]*>([\\s\\S]*?)</upnp:${name}>`)));
    // Twonky's bookmark holds the file's path.
    const mark = pick(x, /<pv:bookmark>[^,<]*,-?([^<]*)/);
    return { title: title(x), artist: field('artist'), album: field('album'), genre: field('genre'), number: +(pick(x, /<upnp:originalTrackNumber>(\d+)/) || 0),
      url: unescapeXml(res[2].trim()), mime: pick(res[1], /http-get:[^:]*:([^:"]+)/), duration: seconds(pick(res[1], /\bduration="([^"]*)"/)),
      path: mark ? Buffer.from(mark, 'base64').toString('utf8') : '' };
  }).filter(Boolean);
  return { containers, items, songs };
}

const seconds = (d) => (d ? d.split(':').reduce((a, n) => a * 60 + parseFloat(n), 0) : 0);

async function browse(control, id, start = 0) {
  const body = `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:Browse xmlns:u="${CD}"><ObjectID>${escapeXml(id)}</ObjectID><BrowseFlag>BrowseDirectChildren</BrowseFlag><Filter>*</Filter><StartingIndex>${start}</StartingIndex><RequestedCount>200</RequestedCount><SortCriteria></SortCriteria></u:Browse></s:Body></s:Envelope>`;
  const xml = await request(control, { method: 'POST', body,
    headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPACTION: `"${CD}#Browse"`, 'Content-Length': Buffer.byteLength(body) } });
  return { ...parseDidl(unescapeXml(pick(xml, /<Result[^>]*>([\s\S]*?)<\/Result>/))),
    count: +(pick(xml, /<NumberReturned[^>]*>(\d+)/) || 0),
    total: +(pick(xml, /<TotalMatches[^>]*>(\d+)/) || 0) };
}

async function readAll(control, section) {
  const part = (await browse(control, '0')).containers.find((c) => c.title.toLowerCase().includes(section));
  if (!part) throw new Error(`The NAS has no ${section} section`);
  const all = (await browse(control, part.id)).containers.find((c) => /^all\b/i.test(c.title));
  if (!all) throw new Error(`The NAS has no list of all ${section} files`);
  const items = [];
  for (let start = 0, total = 1; start < total;) {
    const page = await browse(control, all.id, start);
    const n = page.count;
    if (!n) break;
    items.push(...(section === 'music' ? page.songs : page.items)); start += n; total = page.total;
  }
  return items;
}

const JUNK = /\b(2160p|1080p|720p|480p|4k|uhd|imax|blu-?ray|brrip|bdrip|web-?dl|web-?rip|hdtv|x26[45]|h\.?26[45]|hevc|hdr10?|10bit|aac|ac3|ddp?5)\b/i;

function parseTitle(raw) {
  const ep = raw.match(/^(.*?)[\s._-]*\bS(\d{1,2})E(\d{1,3})\b[\s._-]*(.*)$/i);
  const tidy = (s) => s.replace(/[._]/g, ' ').replace(/\s-\s/g, ' ').replace(/[\s([{-]+$/, '').replace(/\s+/g, ' ').trim();
  if (ep) return { kind: 'episode', show: tidy(ep[1]) || 'Unknown show', season: +ep[2], episode: +ep[3], title: tidy(ep[4]) || `Episode ${+ep[3]}` };
  const years = [...raw.matchAll(/(?:^|[\s._([-])((?:19|20)\d{2})(?=$|[\s._)\]-])/g)].filter((m) => m.index > 0);
  const year = years.length ? years[years.length - 1] : null;
  const junk = raw.search(JUNK);
  const cuts = [year ? year.index : -1, junk].filter((i) => i > 0);
  const name = tidy(cuts.length ? raw.slice(0, Math.min(...cuts)) : raw) || raw;
  // Release names are often all lower case.
  return { kind: 'movie', year: year ? +year[1] : null,
    title: name === name.toLowerCase() ? name.replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : name };
}

// Under 60 kbps cannot be a complete video.
const tooSmall = (it) => it.duration > 60 && it.size > 0 && (it.size * 8) / it.duration < 60000;

// Twonky keeps the size it saw while a file was still being copied, so ask for the real one.
function actualSize(url) {
  return new Promise((resolve) => {
    const req = http.get(url, { headers: { Range: 'bytes=0-0' }, timeout: 4000 }, (res) => {
      resolve(+(/\/(\d+)$/.exec(res.headers['content-range'] || '') || [])[1] || 0);
      res.destroy();
    });
    req.on('timeout', () => { req.destroy(); resolve(0); });
    req.on('error', () => resolve(0));
  });
}
async function fixSizes(items) {
  const queue = items.filter(tooSmall);
  await Promise.all([1, 2, 3].map(async () => {
    for (let it; (it = queue.shift());) it.size = await actualSize(it.url) || it.size;
  }));
  return items;
}

function buildLibrary(items) {
  const movies = [], clips = [], shows = new Map(), seen = new Set();
  for (const it of items) {
    const key = `${it.title}|${Math.round(it.duration)}`; // ids and sizes can change after a rescan
    if (seen.has(key)) continue;
    seen.add(key);
    if (/\bsample\b/i.test(it.title)) continue;
    const width = parseInt(it.resolution, 10) || 0;
    const v = { ...it, key, raw: it.title, ...parseTitle(it.title),
      quality: width >= 3800 ? '4K' : width >= 1800 ? '1080p' : width >= 1200 ? '720p' : width ? 'SD' : '',
      hdr: /\b(hdr10?|dolby.?vision)\b/i.test(it.title),
      incomplete: tooSmall(it) };
    if (v.kind === 'episode') {
      const id = v.show.toLowerCase();
      if (!shows.has(id)) shows.set(id, { kind: 'show', key: `show|${id}`, title: v.show, episodes: [] });
      shows.get(id).episodes.push(v);
    } else if (v.year || v.duration > 2400) movies.push(v);
    else clips.push({ ...v, kind: 'clip' });
  }
  for (const s of shows.values()) s.episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
  movies.sort((a, b) => (b.year || 0) - (a.year || 0) || a.title.localeCompare(b.title));
  return { movies, shows: [...shows.values()], clips };
}

// Finds the NAS (trying the last known address first) and runs a job on it.
async function onServer(location, job) {
  let lastError;
  const attempt = async (loc) => {
    try {
      const server = await connect(loc);
      return { location: loc, server: server.name, ...await job(server.control) };
    } catch (e) { lastError = e; return null; }
  };
  if (location) { const r = await attempt(location); if (r) return r; }
  for (const loc of [...await discover(), ...givenAddress()]) {
    const r = await attempt(loc);
    if (r) return r;
  }
  throw lastError || new Error('No NAS found');
}

const loadLibrary = ({ location } = {}) => onServer(location, async (control) => buildLibrary(await fixSizes(await readAll(control, 'video'))));
const loadMusic = ({ location } = {}) => onServer(location, async (control) => buildMusic(await readAll(control, 'music')));

module.exports = { loadLibrary, loadMusic, buildLibrary, parseTitle, parseDidl, unescapeXml };
