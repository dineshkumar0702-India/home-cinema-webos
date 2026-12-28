const test = require('node:test');
const assert = require('node:assert');
const { parseTitle, buildLibrary, parseDidl } = require('../service/library');

test('cleans real movie names', () => {
  const cases = [
    ['big.buck.bunny.2008.2160p.uhd.bluray.x265-group', 'Big Buck Bunny', 2008],
    ['Space.Story.-.The.Long.Way.Part.One.2023.1080p.WEBRip.x264.AAC5.1-[GR.OUP]', 'Space Story The Long Way Part One', 2023],
    ['Tears.of.Steel.2012.1080p.BluRay.DDP5.1.x265.10bit-GroupRG265', 'Tears of Steel', 2012],
    ['Elephants Dream Extended 2006 IMAX 1080p WEB-DL HEVC x265-Group', 'Elephants Dream Extended', 2006],
    ['Sintel 2010.1080p.WEB-DL(Hindi,Telugu) AAC 2.0.TamilDD+5.1).x264-GRP', 'Sintel', 2010],
    ['Cosmos Laundromat (2015) 1080p H265 HDR10 iTA EnG Spa AC3 Sub iTA EnG Spa-Group', 'Cosmos Laundromat', 2015],
    ['Die Hard 4', 'Die Hard 4', null],
    ['Blade Runner 2049 2017 1080p', 'Blade Runner 2049', 2017],
    ['1917 2019 1080p', '1917', 2019],
  ];
  for (const [raw, title, year] of cases) {
    const p = parseTitle(raw);
    assert.deepEqual([p.title, p.year], [title, year], raw);
  }
});

test('parses episodes', () => {
  const p = parseTitle('Space Story S07E05 TOD-5');
  assert.deepEqual([p.show, p.season, p.episode, p.title], ['Space Story', 7, 5, 'TOD-5']);
});

test('groups, orders, flags incomplete files and hides samples', () => {
  const f = (title, size, duration, resolution = '480x360') => ({ title, size, duration, resolution, url: 'x' });
  const lib = buildLibrary([
    f('Show S02E01 B', 1.5e8, 2900), f('Show S01E08 A', 1.3e6, 2900), f('Show S01E10 C', 1.44e7, 2893),
    f('Film 2020 sample', 1e8, 59), f('Film 2020', 4e9, 7000, '3840x1600'), f('12345678_60fps', 1e8, 0),
    f('Film 2020', 4e9, 7000, '3840x1600')]);
  assert.deepEqual(lib.shows[0].episodes.map((e) => [e.season, e.episode, e.incomplete]), [[1, 8, true], [1, 10, true], [2, 1, false]]);
  assert.equal(lib.movies.length, 1);
  assert.equal(lib.movies[0].quality, '4K');
  assert.equal(lib.clips.length, 1);
});

test('reads when a file was added, or uses its date', () => {
  const item = (extra) => parseDidl(`<item id="1"><dc:title>A</dc:title>${extra}<res protocolInfo="http-get:*:video/mp4:*">http://n/a.mp4</res></item>`).items[0].added;
  assert.equal(item('<dc:date>2020-01-01</dc:date><pv:addedTime>1700000000</pv:addedTime>'), 1700000000);
  assert.equal(item('<dc:date>2020-01-01</dc:date>'), 1577836800);
  assert.equal(item(''), 0);
});

test('reads DIDL and ignores thumbnail resources', () => {
  const { items } = parseDidl('<item id="1"><dc:title>A &amp; B</dc:title><res protocolInfo="http-get:*:image/jpeg:*">http://n/a.jpg</res><res duration="1:02:03" size="9" resolution="1920x1080" protocolInfo="http-get:*:video/mp4:*" >http://n/a.mp4</res></item>');
  assert.deepEqual([items[0].title, items[0].url, items[0].mime, items[0].duration], ['A & B', 'http://n/a.mp4', 'video/mp4', 3723]);
});
