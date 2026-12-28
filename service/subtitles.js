// Fetches single subtitle lines straight out of an MKV file on the NAS.
const zlib = require('zlib');
const { readRange, element, children, uint, readIndex } = require('./mkv');
const { PgsDecoder } = require('./pgs');
const FORMATS = { 'S_TEXT/UTF8': 'text', 'S_TEXT/ASCII': 'text', 'S_TEXT/ASS': 'ass', 'S_TEXT/SSA': 'ass', 'S_HDMV/PGS': 'image' };

const indexes = new Map();
function getIndex(url) {
  if (!indexes.has(url)) {
    if (indexes.size > 3) indexes.delete(indexes.keys().next().value);
    const loading = readIndex(url).then((index) => ({ ...index, heads: new Map() }));
    loading.catch(() => indexes.delete(url));
    indexes.set(url, loading);
  }
  return indexes.get(url);
}
const cuesOf = (index, number) => index.cues.filter((c) => c.track === number && c.offset != null).sort((a, b) => a.time - b.time);

async function listTracks(url) {
  const index = await getIndex(url);
  return index.tracks.filter((t) => t.type === 17 && FORMATS[t.codec] && cuesOf(index, t.number).length)
    .map((t) => ({ id: t.number, language: t.language, name: t.name, forced: t.forced || /forced/i.test(t.name), image: FORMATS[t.codec] === 'image' }));
}

async function listAudio(url) {
  return (await getIndex(url)).tracks.filter((t) => t.type === 2).map((t) => ({ language: t.language, codec: t.codec }));
}

const isHdr = async (url) => (await getIndex(url)).tracks.some((t) => t.type === 1 && t.hdr);

function unwrap(track, data) {
  if (!track.encoding) return data;
  let algorithm = 0, settings = Buffer.alloc(0);
  const walk = (b, s, e) => {
    for (const x of children(b, s, e)) {
      if (x.id === 0x6240 || x.id === 0x5034) walk(b, x.data, x.end);
      else if (x.id === 0x4254) algorithm = uint(b, x);
      else if (x.id === 0x4255) settings = b.subarray(x.data, x.end);
    }
  };
  walk(track.encoding, 0, track.encoding.length);
  if (algorithm === 0) return zlib.inflateSync(data);
  if (algorithm === 3) return Buffer.concat([settings, data]);
  throw new Error('Unsupported subtitle compression');
}

async function readCue(url, index, track, cue) {
  const cluster = index.base + cue.cluster;
  // Offsets count from the end of the cluster's own header, whose length varies.
  if (!index.heads.has(cluster)) index.heads.set(cluster, readRange(url, cluster, cluster + 15).then((b) => element(b, 0)));
  const head = await index.heads.get(cluster).catch((e) => { index.heads.delete(cluster); throw e; });
  if (!head || head.id !== 0x1f43b675) throw new Error('Damaged subtitle index');
  const start = cluster + head.data + cue.offset;
  let b = await readRange(url, start, start + (FORMATS[track.codec] === 'image' ? 24575 : 1023));
  const group = element(b, 0);
  if (!group || !group.size || group.end > 5e6 || (group.id !== 0xa0 && group.id !== 0xa3)) throw new Error('Damaged subtitle index');
  if (group.end > b.length) b = await readRange(url, start, start + group.end - 1);
  const block = group.id === 0xa3 ? group : [...children(b, group.data, group.end)].find((e) => e.id === 0xa1);
  const numberLength = Math.clz32(b[block.data]) - 23;
  const number = numberLength === 1 ? b[block.data] & 0x7f : b.readUInt16BE(block.data) & 0x3fff;
  if (number !== track.number) throw new Error('Damaged subtitle index');
  return unwrap(track, b.subarray(block.data + numberLength + 3, block.end));
}

function cleanText(raw, format) {
  let s = raw.toString('utf8').replace(/\0+$/, '');
  if (format === 'ass') s = s.split(',').slice(8).join(',').replace(/\\[Nn]/g, '\n').replace(/\\h/g, ' ');
  return s.replace(/\{\\[^}]*\}/g, '').replace(/<\/?[a-z][^>]*>/gi, '').replace(/\r/g, '').trim()
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

// Returns the lines on screen between two times (in seconds).
async function readLines(url, id, from, to) {
  const index = await getIndex(url);
  const track = index.tracks.find((t) => t.number === id);
  if (!track || !FORMATS[track.codec]) throw new Error('No such subtitle track');
  const format = FORMATS[track.codec], unit = index.scale / 1e9, cues = cuesOf(index, id);
  const wanted = cues.map((c, i) => {
    const next = cues[i + 1] ? cues[i + 1].time * unit : Infinity, start = c.time * unit;
    return { c, id: i, start, end: format === 'image' ? Math.min(next, start + 30) : c.duration ? start + c.duration * unit : Math.min(next, start + 5) };
  }).filter((w) => w.end > from && w.start < to).slice(0, 400);
  if (format === 'image' && wanted.length && wanted[0].id > 0) wanted.unshift({ c: cues[wanted[0].id - 1], id: wanted[0].id - 1, skip: true });
  const queue = [...wanted];
  await Promise.all([1, 2, 3].map(async () => { for (let w; (w = queue.shift());) w.data = await readCue(url, index, track, w.c); }));
  const decoder = new PgsDecoder(), lines = [];
  for (const w of wanted) {
    const line = { id: w.id, start: w.start, end: w.end };
    if (format === 'image') {
      const picture = decoder.decode(w.data);
      if (!w.skip && picture && picture.images.length) lines.push({ ...line, picture });
    } else {
      const t = cleanText(w.data, format);
      if (t) lines.push({ ...line, text: t });
    }
  }
  return lines;
}
module.exports = { isHdr, listTracks, listAudio, readLines, cleanText };
