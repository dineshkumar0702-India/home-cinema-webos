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
