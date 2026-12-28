const test = require('node:test'), assert = require('node:assert');
const { buildMusic, coverFromTag, tidy } = require('../service/music');
const f = (title, album, artist, x = {}) => ({ title, album, artist, genre: '', number: 0, mime: 'audio/mpeg', duration: 200, url: title, path: '/shares/Music/Music/a.mp3', ...x });
test('tidies download-site names', () => {
  for (const [a, b] of [['First Light - songsite.in', 'First Light'], ['Singer One/Singer Two/songsite.in', 'Singer One/Singer Two'], ['Sunrise (SongSite.Com)', 'Sunrise'], ['My_Album_(2005)-www.songsite.com', 'My Album (2005)'], ['A.B.Singer - SongSite.com', 'A.B.Singer'], ['C.D.Singer', 'C.D.Singer'], ['7 - songsite.in', '7']]) assert.equal(tidy(a), b);
});
test('builds albums and leaves recordings out', () => {
  const r = buildMusic([f('[SongSite.info] 02 - Second', 'Orange - (2010)', 'Singer One', { genre: 'Telugu', number: 2 }), f('[SongSite.info] 01 - First', 'Orange - (2010)', 'Singer One', { genre: 'Telugu', number: 1 }),
    f('001 CHANT', 'Unknown', '001 CHANT', { path: '/shares/Music/Music/Teacher/Morning/001.mp3' }), f('Loose', 'Unknown', 'NAME 5550001234'), f('99 Songs', 'Hits 2008', 'X'), f('2.0 Theme', 'Hits 2008', 'Y'),
    f('person one', 'Unknown', 'Unknown', { mime: 'audio/vnd.dlna.adts', path: '/shares/Music/Music/Record/SoundRecord/p.aac' }), f('person two', 'Unknown', 'Unknown', { mime: 'audio/vnd.dlna.adts' }), f('clip', 'x', 'y', { mime: 'video/mp4' })]);
  assert.equal(r.recordings, 2);
  assert.ok(!JSON.stringify(r).includes('person'));
  const by = Object.fromEntries(r.albums.map((a) => [a.title, a]));
  assert.deepEqual(Object.keys(by).sort(), ['Hits', 'Orange', 'Other Songs', 'Teacher · Morning']);
  assert.equal(by['Other Songs'].tracks[0].artist, '');
  assert.deepEqual([by.Orange.year, by.Orange.language, by.Orange.artist, by.Orange.tracks.map((t) => t.title)], [2010, 'Telugu', 'Singer One', ['First', 'Second']]);
  assert.deepEqual(by.Hits.tracks.map((t) => t.title), ['2.0 Theme', '99 Songs']);
  assert.equal(by['Teacher · Morning'].tracks[0].title, 'CHANT');
});
test('finds covers in ID3 tags', () => {
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const frame = (id, body) => { const h = Buffer.alloc(10); h.write(id); h.writeUInt32BE(body.length, 4); return Buffer.concat([h, body]); };
  const body = Buffer.concat([frame('TIT2', Buffer.from('\0Song')), frame('APIC', Buffer.concat([Buffer.from('\0image/jpeg\0\x03\0', 'latin1'), jpg]))]);
  const tag = Buffer.concat([Buffer.from([73, 68, 51, 3, 0, 0, 0, 0, 0, body.length]), body]);
  assert.deepEqual([...coverFromTag(tag).data], [...jpg]);
  assert.equal(coverFromTag(Buffer.concat([tag.subarray(0, 25)])), null);
});

test('reads lyrics from a song and skips adverts', () => {
  const { lyricsFromTag } = require('../service/music');
  const frame = (id, body) => { const h = Buffer.alloc(10); h.write(id, 0, 'latin1'); h.writeUInt32BE(body.length, 4); return Buffer.concat([h, body]); };
  const tag = (...f) => Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]), ...f, Buffer.alloc(20)]);
  const words = (kind, text) => frame('USLT', Buffer.concat([Buffer.from([kind]), Buffer.from('eng'), kind === 1 ? Buffer.from([0xff, 0xfe, 0, 0]) : Buffer.from([0]), kind === 1 ? Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]) : Buffer.from(text, kind === 3 ? 'utf8' : 'latin1')]));
  const song = ['First line of the song here', 'ಎರಡನೇ ಸಾಲು ಇಲ್ಲಿದೆ', 'The third line is also long', 'Fourth'].join('\n');
  assert.deepEqual(lyricsFromTag(tag(words(3, song))).map((l) => l.text), song.split('\n'));
  assert.deepEqual(lyricsFromTag(tag(words(1, song))).map((l) => l.text), song.split('\n'));
  assert.deepEqual(lyricsFromTag(tag(words(0, '[00:05.50]One long line of words\n[00:01]Zero long line of words\n[01:10.2]Two long line\n[01:20]Three'))).map((l) => l.at), [1, 5.5, 70.2, 80]);
  assert.deepEqual(lyricsFromTag(tag(words(0, 'www.NewKannada.com'))), []);
  assert.deepEqual(lyricsFromTag(tag(words(0, 'Downloaded from our site, please visit again for all of the newest songs and videos'))), []);
  const timed = Buffer.concat([Buffer.from([3]), Buffer.from('eng'), Buffer.from([2, 1, 0]), ...['a', 'b', 'c'].map((c, i) => Buffer.from([c.charCodeAt(0), 0, 0, 0, (i + 1) * 4, 0]))]);
  assert.deepEqual(lyricsFromTag(tag(frame('SYLT', timed))), [{ at: 1.024, text: 'a' }, { at: 2.048, text: 'b' }, { at: 3.072, text: 'c' }]);
});
