// Looks for lyrics on lrclib.net. Only a song's title, singer and album are sent, and only when this is turned on.
// The length is compared here, on the TV.
const http = require('http'), https = require('https');
const { tidy, linesFromText } = require('./music');
const BASE = process.env.LYRICS_BASE || 'https://lrclib.net/api';
const SCRIPTS = { Hindi: /[\u0900-\u097f]/g, Tamil: /[\u0b80-\u0bff]/g, Telugu: /[\u0c00-\u0c7f]/g, Kannada: /[\u0c80-\u0cff]/g, Malayalam: /[\u0d00-\u0d7f]/g, Bengali: /[\u0980-\u09ff]/g, Gujarati: /[\u0a80-\u0aff]/g, Punjabi: /[\u0a00-\u0a7f]/g };

function ask(params) {
  const url = new URL(BASE + '/search');
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'http:' ? http : https).get(url, { headers: { Accept: 'application/json', 'User-Agent': 'lyrics-client/1.0' } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('error', reject);
      res.on('end', () => {
        clearTimeout(timer);
        if (res.statusCode !== 200) return reject(new Error(`The lyrics service answered HTTP ${res.statusCode}`));
        try { const list = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(Array.isArray(list) ? list : []); } catch (e) { reject(e); }
      });
    });
    const timer = setTimeout(() => req.destroy(new Error('The lyrics service did not answer in time')), 15000);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

// "Haadondu Haadabeku" and "Hadondu Hadabeku" are the same words: Indian names have many spellings in English letters.
const fold = (s) => tidy(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’`.]/g, '')
  .replace(/ee|ie|ii/g, 'i').replace(/oo|ou|uu/g, 'u').replace(/([a-z])\1+/g, '$1').replace(/([kgcjtdpbs])h/g, '$1').replace(/w/g, 'v').replace(/y/g, 'i').replace(/ck|q/g, 'k').replace(/z/g, 's')
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
function alike(a, b) { // 0 to 1, by the pairs of letters they share
  const pairs = (s) => { const t = s.replace(/ /g, ''), m = new Map(); for (let i = 0; i < t.length - 1; i++) { const p = t.slice(i, i + 2); m.set(p, (m.get(p) || 0) + 1); } return m; };
  const x = pairs(a), y = pairs(b);
  let same = 0, all = 0;
  for (const [p, n] of x) { same += Math.min(n, y.get(p) || 0); all += n; }
  for (const n of y.values()) all += n;
  return all ? (2 * same) / all : 0;
}
const SPLIT = /\s[-–|]\s*|\s*[-–|]\s/; // "Song - Film" or "Singer - Song"
const trim = (s) => tidy(String(s || '').replace(/\.(mp3|m4a|flac|wav)\b/gi, ' ').replace(/\p{Extended_Pictographic}/gu, ' '));
function cleanTitle(s) { // without "(From ...)", "[site]" and "- Bit"
  const t = trim(s).replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\s+(?:feat|ft)\b.*$/i, '');
  return tidy(t.split(SPLIT)[0]) || trim(s);
}
function tailOf(s) { // the film or the song after the dash
  const t = trim(s).replace(/[([][^)\]]*[)\]]/g, ' ').split(SPLIT).slice(1).join(' ');
  return fold(t).length > 3 && !/^\s*(bit|remix|male|female|sad|duet|version|theme)\b/i.test(t) ? tidy(t) : '';
}
const names = (s) => tidy(s).split(/\s*(?:[/,&;|]|\bfeat\b\.?|\bft\b\.?|\band\b)\s*/i).map((n) => fold(n).replace(/ /g, '')).filter((n) => n.length > 3);
const KIND = /\b(remix|karaoke|instrumental|reprise|unplugged|female|male|sad|bit)\b/gi;
const kinds = (s) => [...new Set((String(s).toLowerCase().match(KIND) || []))].sort().join();

function scriptOf(text) { // the script most of the words are in; '' for English letters
  let best = '', most = (text.match(/[a-z]/gi) || []).length;
  for (const [name, re] of Object.entries(SCRIPTS)) { const n = (text.match(re) || []).length; if (n > most) { best = name; most = n; } }
  return best;
}

// How sure it is that an answer is this song, and whether its timing can be used. Null when it is not sure enough.
function judge(song, hit) {
  const text = hit.syncedLyrics || hit.plainLyrics || '';
  if (hit.instrumental || text.length < 60) return null;
  const script = scriptOf(text);
  // Films come out in several languages with the same tunes and names.
  if (script && song.language && song.language !== 'More Music' && song.language !== script) return null;
  const theirs = names(hit.artistName || ''), other = ` ${fold([hit.albumName, hit.trackName].join(' '))} `, tail = tailOf(song.title);
  const off = song.duration && hit.duration ? Math.abs(song.duration - hit.duration) : 99;
  const by = (who) => names(who).some((m) => theirs.some((t) => t === m || alike(t, m) > 0.8));
  const film = [cleanTitle(song.album || ''), tail].map(fold).some((a) => a.length > 2 && (other.includes(` ${a} `) || alike(a, fold(cleanTitle(hit.albumName || ''))) > 0.75));
  const called = [hit.trackName, cleanTitle(hit.trackName || '')].map((h) => fold(h || ''));
  const near = (t) => Math.max(...called.map((h) => alike(fold(t), h)));
  let title = Math.max(near(song.title), near(cleanTitle(song.title))), singer = by(song.artist);
  // "Hosa" is the start of "Hosa Haadu": enough when the film and the length agree too.
  const start = fold(cleanTitle(song.title));
  if (title < 0.9 && start.length > 3 && film && off <= 2 && called.some((h) => h.startsWith(start) || (h.length > 5 && start.startsWith(h)))) title = 0.9;
  const head = cleanTitle(song.title), sameName = fold(head).replace(/ /g, '');
  if (tail && (by(head) || names(song.artist).some((m) => alike(m, sameName) > 0.8))) { title = Math.max(near(song.title), near(tail), alike(fold(tail), fold(tailOf(hit.trackName || '')))); singer = singer || by(head); } // "Singer - Song": the singer's name alone says nothing about the song
  if (title < 0.72) return null;
  const long = fold(cleanTitle(song.title)).replace(/ /g, '').length >= 9;
  const sure = (singer || film) ? off <= 20 || (singer && film && off <= 60) : title > 0.88 && long && off <= 2;
  if (!sure) return null;
  const timed = !!hit.syncedLyrics && off <= 3;
  return { hit, script, timed, score: (script ? 4 : 0) + (timed ? 2 : 0) + title * 2 + (singer ? 1 : 0) + (film ? 1 : 0) - Math.min(off, 20) / 10 - (kinds(song.title) !== kinds(hit.trackName) ? 1 : 0) };
}

async function findLyrics(song, search = ask) {
  const title = cleanTitle(song.title), tail = tailOf(song.title), album = tail || cleanTitle(song.album || ''), singer = tidy(String(song.artist || '').split(/[/,&;|]/)[0]);
  const not = new Set(song.not || []), seen = new Set();
  const questions = [];
  if (singer) questions.push({ track_name: title, artist_name: singer });
  if (album && fold(album) !== fold(title)) questions.push({ q: `${title} ${album}` });
  questions.push({ track_name: title });
  let best = null, error = null, answers = 0;
  for (const question of questions) {
    let hits;
    try { hits = await search(question); answers++; } catch (e) { error = e; continue; }
    for (const hit of hits) {
      if (seen.has(hit.id) || not.has(hit.id)) continue;
      seen.add(hit.id);
      const r = judge(song, hit);
      if (r && (!best || r.score > best.score)) best = r;
    }
    if (best && best.timed && (best.script || song.language === 'Latin')) break; // nothing better to look for
  }
  if (!best) { if (error) throw error; return { lines: [] }; } // "not found" only when every question was answered
  const { hit, timed, script } = best;
  let lines = linesFromText(timed ? hit.syncedLyrics : hit.plainLyrics || hit.syncedLyrics);
  if (!timed) lines = lines.map((l) => ({ text: l.text }));
  return { lines, id: hit.id, script, from: 'lrclib' };
}
module.exports = { findLyrics, judge, fold, alike, cleanTitle, scriptOf };
