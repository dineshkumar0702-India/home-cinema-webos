// Minimal stand-in for TMDB, for tests without a key.
const http = require('http');
const f = (id, name, date, runtime, x = {}) => ({ id, title: name, name, release_date: date, runtime, poster_path: `/${id}.svg`, backdrop_path: `/${id}.svg`, overview: `Test description for ${name}. It is long enough to wrap over more than one line on the television, so the layout can be checked properly.`, ...x });
const movies = [f('iron', 'Iron Man', '2008-04-30', 126), f('diehard1', 'Die Hard', '1988-07-15', 132), f('diehard4', 'Live Free or Die Hard', '2007-06-20', 128), f('fallout', 'Mission Impossible Fallout', '2018-07-13', 148)];
const shows = [f('mi1988', 'Mission Impossible', '', 0, { number_of_seasons: 2 }), f('mi1966', 'Mission Impossible', '', 0, { number_of_seasons: 7 })];
function startMock(port) {
  let dropped = false;
  const server = http.createServer((q, r) => {
    if (!dropped && q.url.includes('search')) { dropped = true; return q.socket.destroy(); } // like a flaky connection
    const u = new URL(q.url, 'http://x'), p = u.pathname, s = (u.searchParams.get('query') || '').toLowerCase();
    if (p.startsWith('/img/')) { const h = [...p].reduce((a, c) => a + c.charCodeAt(0) * 7, 0) % 360; r.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return r.end(`<svg xmlns="http://www.w3.org/2000/svg" width="500" height="750"><rect width="500" height="750" fill="hsl(${h},50%,40%)"/><circle cx="250" cy="300" r="150" fill="hsl(${h},60%,65%)"/><text x="250" y="640" font-size="60" text-anchor="middle" fill="#fff">POSTER</text></svg>`); }
    const send = (c, o) => { r.writeHead(c, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)); };
    if (u.searchParams.get('api_key') !== 'good') return send(401, {});
    if (p === '/3/search/movie') return send(200, { results: movies.filter((m) => m.title.toLowerCase().includes(s) && (!u.searchParams.get('year') || m.release_date.startsWith(u.searchParams.get('year')))) });
    if (p === '/3/search/tv') return send(200, { results: shows });
    if (/\/season\//.test(p)) return send(200, { episodes: Array.from({ length: 28 }, (_, i) => ({ episode_number: i + 1, still_path: '/still.svg' })) });
    const hit = [...movies, ...shows].find((m) => p.endsWith('/' + m.id));
    const more = { vote_average: 7.94, vote_count: 900, original_language: 'en', genres: [{ name: 'Action' }, { name: 'Drama' }], belongs_to_collection: hit && /^diehard|fallout/.test(hit.id) ? { id: 5, name: 'Test Collection', poster_path: '/c.svg', backdrop_path: '/c.svg' } : null,
      credits: { crew: [{ job: 'Director', name: 'Ann Director', profile_path: '/a.svg' }], cast: [{ name: 'Bob Actor', character: 'Hero', profile_path: '/b.svg' }, { name: 'Cy Nophoto', character: 'Villain', profile_path: null }] } };
    send(hit ? 200 : 404, hit ? { ...more, ...hit } : {});
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } })));
}
module.exports = { startMock };
if (require.main === module) startMock(+process.argv[2]);
