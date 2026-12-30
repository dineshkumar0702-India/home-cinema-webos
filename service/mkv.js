// Reads the track list and index of an MKV file over HTTP, without downloading the video.
const http = require('http');
const agent = new http.Agent({ keepAlive: true, maxSockets: 3 });

function readRange(url, start, end) { // end is inclusive
  return new Promise((resolve, reject) => {
    const req = http.get(url, { agent, headers: { Range: `bytes=${start}-${end}` } }, (res) => {
      if (res.statusCode !== 206) { clearTimeout(timer); req.destroy(); return reject(new Error(`NAS answered HTTP ${res.statusCode}`)); }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('error', reject);
      res.on('end', () => { clearTimeout(timer); resolve(Buffer.concat(chunks)); });
    });
    const timer = setTimeout(() => req.destroy(new Error('NAS did not answer in time')), 10000);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

// How much of a file arrives in a given time, from a random place so the NAS cannot answer from memory.
function measure(url, size, ms) {
  return new Promise((resolve) => {
    const from = Math.floor(Math.random() * Math.max(0, (size || 0) - 4e8)), started = Date.now();
    let bytes = 0, over = false;
    const done = () => { if (over) return; over = true; clearTimeout(timer); req.destroy(); resolve({ bytes, ms: Math.max(1, Date.now() - started) }); };
    const timer = setTimeout(done, Math.min(5000, ms || 2000));
    const req = http.get(url, { headers: { Range: `bytes=${from}-${from + 4e8}` } }, (res) => {
      if (res.statusCode !== 206 && res.statusCode !== 200) return done();
      res.on('data', (c) => { bytes += c.length; });
      res.on('end', done); res.on('error', done);
    });
    req.on('error', done);
  });
}

// Reads one element header. size is null for "unknown size"; returns null if the buffer is too short.
function element(b, p) {
  if (p >= b.length || !b[p]) return null;
  const idLen = Math.clz32(b[p]) - 23;
  const q = p + idLen;
  if (idLen > 4 || q >= b.length || !b[q]) return null;
  const sizeLen = Math.clz32(b[q]) - 23;
  if (q + sizeLen > b.length) return null;
  let size = b[q] & (0xff >> sizeLen), unknown = size === (0xff >> sizeLen);
  for (let i = 1; i < sizeLen; i++) { size = size * 256 + b[q + i]; if (b[q + i] !== 255) unknown = false; }
  return { id: b.readUIntBE(p, idLen), data: q + sizeLen, size: unknown ? null : size, end: q + sizeLen + (unknown ? 0 : size) };
}
function* children(b, start = 0, end = b.length) {
  for (let p = start; p < end;) {
    const e = element(b, p);
    if (!e) return;
    yield e;
    if (e.size === null) return;
    p = e.end;
  }
}
const uint = (b, e) => { let n = 0; for (let i = e.data; i < e.end; i++) n = n * 256 + b[i]; return n; };
const text = (b, e) => b.toString('utf8', e.data, e.end).replace(/\0+$/, '');

async function readElement(url, pos, expected) {
  const head = await readRange(url, pos, pos + 65535);
  const e = element(head, 0);
  if (!e || e.id !== expected || !e.size) return null;
  return (e.end <= head.length ? head : await readRange(url, pos, pos + e.end - 1)).subarray(e.data, e.end);
}

// HDR10 and HLG are marked in the file's colour info or, failing that, inside the HEVC setup data.
const isHdrTransfer = (n) => n === 16 || n === 18;
function hevcIsHdr(c) {
  if (!c || c.length < 24) return false;
  for (let p = 23, arrays = c[22]; arrays > 0 && p + 3 <= c.length; arrays--) {
    const type = c[p] & 0x3f, count = c.readUInt16BE(p + 1);
    p += 3;
    for (let i = 0; i < count && p + 2 <= c.length; i++) {
      const size = c.readUInt16BE(p), nal = c.subarray(p + 2, p + 2 + size);
      p += 2 + size;
      if (type !== 39) continue; // "supplemental information"
      for (let q = 2; q + 2 < nal.length;) {
        let kind = 0, len = 0;
        while (nal[q] === 255) { kind += 255; q++; }
        kind += nal[q++];
        while (nal[q] === 255) { len += 255; q++; }
        len += nal[q++];
        if (kind === 137) return true; // HDR mastering display
        const note = kind === 5 && nal.toString('latin1', q, q + len).match(/\btransfer=(\d+)/); // x265 settings
        if (note && isHdrTransfer(+note[1])) return true;
        q += len;
      }
    }
  }
  return false;
}

function parseTracks(b) {
  const tracks = [];
  for (const entry of children(b)) {
    if (entry.id !== 0xae) continue;
    const t = { language: 'eng', name: '', forced: false, isDefault: true };
    for (const e of children(b, entry.data, entry.end)) {
      if (e.id === 0xd7) t.number = uint(b, e);
      else if (e.id === 0x83) t.type = uint(b, e);
      else if (e.id === 0x86) t.codec = text(b, e);
      else if (e.id === 0x536e) t.name = text(b, e);
      else if (e.id === 0x22b59c) t.language = text(b, e);
      else if (e.id === 0x55aa) t.forced = uint(b, e) === 1;
      else if (e.id === 0x88) t.isDefault = uint(b, e) === 1;
      else if (e.id === 0x63a2) t.hdr = t.hdr || hevcIsHdr(b.subarray(e.data, e.end));
      else if (e.id === 0xe0) {
        for (const v of children(b, e.data, e.end)) if (v.id === 0x55b0) for (const x of children(b, v.data, v.end)) if (x.id === 0x55ba && isHdrTransfer(uint(b, x))) t.hdr = true;
      }
      if (e.id === 0x6d80) t.encoding = Buffer.from(b.subarray(e.data, e.end));
    }
    tracks.push(t);
  }
  return tracks;
}

function parseCues(b) {
  const cues = [];
  for (const point of children(b)) {
    if (point.id !== 0xbb) continue;
    let time = 0;
    for (const e of children(b, point.data, point.end)) {
      if (e.id === 0xb3) time = uint(b, e);
      if (e.id !== 0xb7) continue;
      const c = { time };
      for (const f of children(b, e.data, e.end)) {
        if (f.id === 0xf7) c.track = uint(b, f);
        else if (f.id === 0xf1) c.cluster = uint(b, f);
        else if (f.id === 0xf0) c.offset = uint(b, f);
        else if (f.id === 0xb2) c.duration = uint(b, f);
      }
      cues.push(c);
    }
  }
  return cues;
}

async function readIndex(url) {
  const head = await readRange(url, 0, 262143);
  const top = [...children(head)];
  const segment = top.find((e) => e.id === 0x18538067);
  if (!segment) throw new Error('Not an MKV file');
  const at = {};
  let scale = 1e6, tracks = null;
  for (const e of children(head, segment.data)) {
    if (e.id === 0x114d9b74) {
      for (const s of children(head, e.data, e.end)) {
        let id, pos;
        for (const f of children(head, s.data, s.end)) { if (f.id === 0x53ab) id = uint(head, f); if (f.id === 0x53ac) pos = uint(head, f); }
        at[id] = segment.data + pos;
      }
    } else if (e.id === 0x1549a966) {
      for (const f of children(head, e.data, e.end)) if (f.id === 0x2ad7b1) scale = uint(head, f);
    } else if (e.id === 0x1654ae6b && e.end <= head.length) tracks = parseTracks(head.subarray(e.data, e.end));
    if (e.id === 0x1f43b675) break;
  }
  if (!tracks && at[0x1654ae6b]) tracks = parseTracks(await readElement(url, at[0x1654ae6b], 0x1654ae6b));
  const cues = at[0x1c53bb6b] ? await readElement(url, at[0x1c53bb6b], 0x1c53bb6b) : null;
  return { base: segment.data, scale, tracks: tracks || [], cues: cues ? parseCues(cues) : [] };
}
module.exports = { hevcIsHdr, measure, readRange, element, children, uint, text, readIndex };
