// Looks up posters on TMDB. Only titles, years and season numbers are sent.
const http = require('http'), https = require('https'), fs = require('fs'), path = require('path');
const BASE = process.env.TMDB_BASE || 'https://api.themoviedb.org/3';
const IMG = process.env.TMDB_IMG || 'https://image.tmdb.org/t/p';

function readKey() {
  if (process.env.TMDB_KEY) return process.env.TMDB_KEY;
  try { return fs.readFileSync(path.join(__dirname, 'tmdb-key.txt'), 'utf8').trim(); } catch (e) { return ''; }
}

// Connections to TMDB are sometimes dropped, so try again before giving up.
async function api(key, route, params) {
  for (let tries = 1; ; tries++) {
    try { return await apiOnce(key, route, params); } catch (e) {
      if (e.final || tries === 4) throw e;
      await new Promise((r) => setTimeout(r, 400 * tries));
    }
  }
}

function apiOnce(key, route, params = {}) {
  const url = new URL(BASE + route);
  for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
  const headers = { Accept: 'application/json' };
  if (key.length > 40) headers.Authorization = `Bearer ${key}`; // long "read access token"
  else url.searchParams.set('api_key', key); // short v3 key
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'http:' ? http : https).get(url, { headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('error', reject);
      res.on('end', () => {
        clearTimeout(timer);
        if (res.statusCode === 401) return reject(Object.assign(new Error('TMDB rejected the key'), { auth: true, final: true }));
        if (res.statusCode !== 200) return reject(Object.assign(new Error(`TMDB answered HTTP ${res.statusCode}`), { final: res.statusCode < 500 && res.statusCode !== 429 }));
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(e); }
      });
    });
    const timer = setTimeout(() => req.destroy(new Error('TMDB did not answer in time')), 8000);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

const image = (p, size) => (p ? `${IMG}/${size}${p}` : null);
const toArt = (r) => ({ id: r.id, ...detailsOf(r), match: `${r.title || r.name} (${(r.release_date || r.first_air_date || '').slice(0, 4)})`, poster: image(r.poster_path, 'w500'), backdrop: image(r.backdrop_path, 'w1280'), overview: r.overview || '' });
function detailsOf(r) {
  const c = r.credits || {}, group = r.belongs_to_collection;
  const lead = (c.crew || []).filter((p) => p.job === 'Director').slice(0, 1).concat((r.created_by || []).slice(0, 1)).map((p) => ({ name: p.name, role: r.title ? 'Director' : 'Creator', photo: image(p.profile_path, 'w185') }));
  return {
    rating: r.vote_count >= 5 ? Math.round(r.vote_average * 10) / 10 : 0,
    genres: (r.genres || []).map((g) => g.name),
    language: r.original_language || '',
    people: [...lead.slice(0, 1), ...(c.cast || []).slice(0, 10).map((p) => ({ name: p.name, role: p.character || '', photo: image(p.profile_path, 'w185') }))],
    collection: group ? { id: group.id, name: group.name, poster: image(group.poster_path, 'w500'), backdrop: image(group.backdrop_path, 'w1280') } : null,
  };
}
const yearOf = (r) => +(r.release_date || '').slice(0, 4);

async function findMovie(key, m) {
  const search = async (query, year) => (await api(key, '/search/movie', { query, year })).results || [];
  if (m.year) {
    const exact = await search(m.title, m.year);
    return exact[0] || (await search(m.title)).find((r) => Math.abs(yearOf(r) - m.year) <= 1) || null;
  }
  // No year in the file name: compare running times, also trying "Die Hard" for "Die Hard 4".
  const base = m.title.replace(/\s+\d$/, '');
  const found = [...(await search(m.title)).slice(0, 5), ...(base !== m.title ? (await search(base)).slice(0, 10) : [])];
  let best = null, bestGap = 3.01;
  for (const id of new Set(found.map((r) => r.id))) {
    const d = await api(key, `/movie/${id}`);
    const gap = d.runtime ? Math.abs(d.runtime - m.duration / 60) : Infinity;
    if (gap < bestGap) { best = d; bestGap = gap; }
  }
  return best;
}

async function findShow(key, s) {
  const top = Math.max(...s.episodes.map((e) => e.season));
  const results = ((await api(key, '/search/tv', { query: s.title })).results || []).slice(0, 5);
  // Remakes share a name; take the first with enough seasons.
  for (const r of results) {
    const d = await api(key, `/tv/${r.id}`);
    if (d.number_of_seasons >= top) return d;
  }
  return null;
}

// Returns { art: { itemKey: {...} | null } }. null means TMDB has no match; failed lookups are left out.
async function loadArtwork(items, key = readKey()) {
  if (!key) return { art: {}, error: 'No TMDB key is set up' };
  const art = {}, queue = [...items];
  let error;
  const work = async () => {
    for (let it; (it = queue.shift());) {
      try {
        if (it.tmdb === 0) { art[it.key] = null; continue; } // the user wants no poster
        const found = it.tmdb ? { id: it.tmdb } : await (it.kind === 'show' ? findShow(key, it) : findMovie(key, it));
        const r = found && await api(key, `/${it.kind === 'show' ? 'tv' : 'movie'}/${found.id}`, { append_to_response: 'credits' });
        if (it.kind === 'show' && r) {
          const stills = {};
          for (const season of new Set(it.episodes.map((e) => e.season))) {
            const data = await api(key, `/tv/${r.id}/season/${season}`).catch((e) => { if (e.auth) throw e; return {}; });
            for (const e of data.episodes || []) if (e.still_path) stills[`${season}x${e.episode_number}`] = image(e.still_path, 'w500');
          }
          art[it.key] = { ...toArt(r), stills };
        } else art[it.key] = r ? toArt(r) : null;
      } catch (e) { error = e.message; if (e.auth) queue.length = 0; }
    }
  };
  await Promise.all([1, 2, 3].map(work));
  return { art, error };
}
// Possible matches for a title, for choosing by hand.
async function searchArtwork(title, kind, key = readKey()) {
  if (!key) throw new Error('No TMDB key is set up');
  const found = (await api(key, kind === 'show' ? '/search/tv' : '/search/movie', { query: title })).results || [];
  return found.slice(0, 7).map((r) => ({ id: r.id, title: r.title || r.name, year: (r.release_date || r.first_air_date || '').slice(0, 4), poster: image(r.poster_path, 'w154') }));
}
module.exports = { loadArtwork, searchArtwork };
