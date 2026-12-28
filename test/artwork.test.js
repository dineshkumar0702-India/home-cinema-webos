const test = require('node:test'), assert = require('node:assert');
const { startMock } = require('./tmdb-mock');
test('artwork lookups', async (t) => {
  const mock = await startMock(0);
  process.env.TMDB_BASE = mock.url + '/3'; process.env.TMDB_IMG = mock.url + '/img';
  const { loadArtwork, searchArtwork } = require('../service/artwork');
  t.after(() => mock.close());
  const movie = (title, year, duration = 7200) => ({ key: title, kind: 'movie', title, year, duration });
  await t.test('matches by year, running time and season count, despite a dropped connection', async () => {
    const { art, error } = await loadArtwork([movie('Iron Man', 2008), movie('Die Hard 4', null, 7725), movie('Unknown Film', 2026),
      { key: 's', kind: 'show', title: 'Mission Impossible', episodes: [{ season: 1 }, { season: 7 }] }], 'good');
    assert.equal(error, undefined);
    assert.match(art['Iron Man'].poster, /iron\.svg$/);
    assert.match(art['Die Hard 4'].poster, /diehard4\.svg$/);
    assert.equal(art['Unknown Film'], null);
    assert.match(art.s.poster, /mi1966\.svg$/);
    assert.match(art.s.stills['7x5'], /still\.svg$/);
  });
  await t.test('adds cast, rating, genres and collection', async () => {
    const d = (await loadArtwork([movie('Die Hard 4', null, 7725)], 'good')).art['Die Hard 4'];
    assert.equal(d.id, 'diehard4'); assert.equal(d.rating, 7.9); assert.deepEqual(d.genres, ['Action', 'Drama']);
    assert.deepEqual(d.people.map((p) => [p.name, p.role]), [['Ann Director', 'Director'], ['Bob Actor', 'Hero'], ['Cy Nophoto', 'Villain']]);
    assert.equal(d.collection.name, 'Test Collection');
  });
  await t.test('uses the match chosen by hand, or none', async () => {
    const { art } = await loadArtwork([{ ...movie('Iron Man', 2008), tmdb: 'diehard1' }, { ...movie('Die Hard', 1988), tmdb: 0 }], 'good');
    assert.match(art['Iron Man'].match, /Die Hard/);
    assert.equal(art['Die Hard'], null);
    assert.ok((await searchArtwork('die hard', 'movie', 'good')).length >= 2);
  });
  await t.test('reports a bad or missing key', async () => {
    assert.match((await loadArtwork([movie('Iron Man', 2008)], 'bad')).error, /rejected/);
    assert.match((await loadArtwork([movie('Iron Man', 2008)], '')).error, /No TMDB key/);
  });
});
