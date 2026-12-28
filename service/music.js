// Reads the music list from the NAS and tidies the names. Nothing here goes online.
const { readRange } = require('./mkv');
const SITE = /[([]?\s*(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+\.(?:com|in|info|net|dev|org|cc|co)\b\s*[)\]]?/gi;
const RECORDINGS = /^(sound|voice|call|phone)?[ _-]*record(s|er|ing|ings|ed)?$/i;

function tidy(s) {
  return String(s || '').replace(SITE, ' ').replace(/_/g, ' ').replace(/\s+/g, ' ')
    .replace(/\(\s*\)|\[\s*\]/g, '').replace(/^[\s\-–/,&|:.]+|[\s\-–/,&|:([]+$/g, '').trim();
}
const known = (s) => (/^(unknown|various|various artists|unknown artist|unknown album)?$/i.test(s) ? '' : s);
function language(genre) {
  if (/kannada/i.test(genre)) return 'Kannada';
  if (/tamil/i.test(genre) || /starmusiq/i.test(genre)) return 'Tamil';
  if (/telugu/i.test(genre)) return 'Telugu';
  if (/hindi|bollywood/i.test(genre)) return 'Hindi';
  if (/latin/i.test(genre)) return 'Latin';
  return '';
}
function foldersOf(path) { // "/shares/Music/Music/Artist/Album/x.mp3" -> ["Artist", "Album"]
  const f = path.split('/').filter(Boolean).slice(0, -1);
  if (f[0] === 'shares') f.shift();
  while (f.length && /^music$/i.test(f[0])) f.shift();
  return f;
}

function buildMusic(items) {
  const albums = new Map();
  let recordings = 0;
  for (const it of items) {
    if (!/^audio\//.test(it.mime || '')) continue;
    const folders = foldersOf(it.path || '');
    let album = known(tidy(it.album)), artist = known(tidy(it.artist));
    // Voice and call recordings are private, so they never reach the app.
    if (folders.some((f) => RECORDINGS.test(f)) || (/adts/.test(it.mime) && !album && !artist)) { recordings++; continue; }
    let year = null;
    const y = album.match(/^(.+?)[\s-]*[([]?((?:19|20)\d{2})[)\]]?$/);
    if (y) { album = tidy(y[1]); year = +y[2]; }
    if (!album) album = folders.map(tidy).filter(Boolean).slice(-2).join(' · ') || 'Other Songs';
    const raw = tidy(it.title), title = raw.replace(/^\d{1,3}\s*[-.]\s*(?=\D)|^0\d{1,2}\s+(?=\D)/, '') || raw || 'Untitled';
    if (artist === raw || /\d{7}/.test(artist)) artist = ''; // some uploaders put a phone number here
    const id = album.toLowerCase();
    if (!albums.has(id)) albums.set(id, { kind: 'album', key: `album|${id}`, title: album, year, genres: {}, tracks: [] });
    const a = albums.get(id);
    a.year = a.year || year;
    const lang = language(it.genre || '');
    if (lang) a.genres[lang] = (a.genres[lang] || 0) + 1;
    if (!a.tracks.some((t) => t.title === title && t.duration === it.duration)) a.tracks.push({ title, artist, number: it.number || 0, duration: it.duration, url: it.url });
  }
  const list = [...albums.values()].map(({ genres, ...a }) => {
    a.tracks.sort((p, q) => (p.number || 999) - (q.number || 999) || p.title.localeCompare(q.title));
    const names = [...new Set(a.tracks.map((t) => t.artist).filter(Boolean))];
    const lead = [...new Set(names.map((n) => n.split(/\s*(?:[/,&]|\bfeat\b|\bft\b)/i)[0]))];
    const top = Object.entries(genres).sort((p, q) => q[1] - p[1])[0];
    return { ...a, artist: names.length === 1 ? names[0] : lead.length === 1 ? lead[0] : names.length ? 'Various artists' : '', language: top ? top[0] : 'More Music' };
  }).sort((p, q) => p.title.localeCompare(q.title));
  return { albums: list, recordings };
}

// Finds the cover picture in an MP3's ID3 tag.
function coverFromTag(tag) {
  const version = tag[3], end = tag.length;
  let b = tag;
  if (tag[5] & 0x80 && version < 4) { // undo "unsynchronisation"
    const out = Buffer.alloc(end); let n = 0;
    for (let i = 0; i < end; i++) { out[n++] = tag[i]; if (i >= 10 && tag[i] === 0xff && tag[i + 1] === 0) i++; }
    b = out.subarray(0, n);
  }
  const small = version === 2, head = small ? 6 : 10;
  const synch = (p) => (b[p] & 127) * 2097152 + (b[p + 1] & 127) * 16384 + (b[p + 2] & 127) * 128 + (b[p + 3] & 127);
  let p = 10;
  if (tag[5] & 0x40 && !small) p += version === 4 ? synch(10) : b.readUInt32BE(10) + 4;
  while (p + head < b.length && b[p]) {
    const id = b.toString('latin1', p, p + (small ? 3 : 4));
    const size = small ? b.readUIntBE(p + 3, 3) : version === 4 ? synch(p + 4) : b.readUInt32BE(p + 4);
    if (!size || size > b.length) return null;
    if (id === 'APIC' || id === 'PIC') {
      const body = b.subarray(p + head, p + head + size);
      // Skip the variable text fields by looking for the picture itself.
      const jpg = body.indexOf(Buffer.from([0xff, 0xd8, 0xff])), png = body.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      const at = jpg >= 0 && (png < 0 || jpg < png) ? jpg : png;
      return at < 0 ? null : { mime: at === jpg ? 'image/jpeg' : 'image/png', data: body.subarray(at) };
    }
    p += head + size;
  }
  return null;
}
async function readCover(urls) {
  for (const url of (urls || []).slice(0, 3)) {
    const head = await readRange(url, 0, 65535);
    if (head.toString('latin1', 0, 3) !== 'ID3') continue;
    const size = 10 + (head[6] & 127) * 2097152 + (head[7] & 127) * 16384 + (head[8] & 127) * 128 + (head[9] & 127);
    if (size > 6e6) continue;
    const cover = coverFromTag(size <= head.length ? head.subarray(0, size) : await readRange(url, 0, size - 1));
    if (cover) return { mime: cover.mime, data: cover.data.toString('base64') };
  }
  return {};
}
module.exports = { buildMusic, readCover, coverFromTag, tidy };
