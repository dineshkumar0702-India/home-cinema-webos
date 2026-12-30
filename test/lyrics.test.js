const test = require('node:test'), assert = require('node:assert');
const { findLyrics, fold, scriptOf, cleanTitle } = require('../service/lyrics');
const words = 'ಮೊದಲ ಸಾಲು ಇಲ್ಲಿದೆ\nಎರಡನೇ ಸಾಲು ಇಲ್ಲಿದೆ\nಮೂರನೇ ಸಾಲು ಇಲ್ಲಿದೆ\nನಾಲ್ಕನೇ ಸಾಲು ಇಲ್ಲಿದೆ', latin = 'first line of the song\nsecond line of the song\nthird line of the song';
const timed = (t) => t.split('\n').map((l, i) => `[00:0${i + 1}.50] ${l}`).join('\n');
const hit = (id, x) => ({ id, trackName: 'Hosa Haadu', artistName: 'Singer One', albumName: 'Hosa Chitra', duration: 200, plainLyrics: latin, syncedLyrics: timed(latin), ...x });
const song = { title: 'Hosa Hadu', artist: 'Singer One', album: 'Hosa Chitra', language: 'Kannada', duration: 200 };
const find = (hits, x = {}) => findLyrics({ ...song, ...x }, async () => hits);
test('spellings of Indian names and scripts', () => {
  assert.equal(fold('Haadondu Haadabeku'), fold('Hadondu Hadabeku'));
  assert.equal(scriptOf(words), 'Kannada');
  assert.equal(scriptOf(latin), '');
  assert.equal(cleanTitle('Some Song (From "A Film") [Site].mp3'), 'Some Song');
});
test('the song\'s own script comes first, then timing', async () => {
  const own = { plainLyrics: words, syncedLyrics: timed(words) };
  assert.equal((await find([hit(1), hit(2, own), hit(3, { ...own, syncedLyrics: null })])).id, 2);
  assert.deepEqual((await find([hit(1)])).lines[0], { at: 1.5, text: 'first line of the song' });
  assert.equal((await find([hit(1, own)], { language: 'Telugu' })).id, undefined); // the same film in another language
});
test('timing is used only when the length agrees', async () => {
  assert.equal((await find([hit(1, { duration: 212 })])).lines[0].at, undefined);
  assert.equal((await find([hit(1, { duration: 300 })])).id, undefined);
});
test('says nothing when it is not sure', async () => {
  for (const x of [{ trackName: 'Another Song' }, { artistName: 'Someone Else', albumName: 'Other', duration: 190 }, { instrumental: true }, { plainLyrics: 'x', syncedLyrics: null }]) assert.deepEqual((await find([hit(1, x)])).lines, []);
  // "Singer - Song": another song of that singer with the same length
  assert.deepEqual((await find([hit(1, { trackName: 'SINGERX - Lit' })], { title: 'SINGERX - Destiny', artist: 'SINGERX' })).lines, []);
});
test('wrong lyrics are not offered again, and a failure is not "not found"', async () => {
  assert.equal((await find([hit(1), hit(2)], { not: [1] })).id, 2);
  await assert.rejects(findLyrics(song, async () => { throw new Error('offline'); }));
});
