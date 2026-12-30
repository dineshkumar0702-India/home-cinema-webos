'use strict';
// ---------- About a title: cast and collection ----------
function aboutRows(v) {
  const info = artFor(v), rows = [];
  const group = info.collection && collections().find((c) => c.key === 'c:' + info.collection.id);
  const others = group ? group.movies.filter((m) => m !== v) : [];
  if (others.length) rows.push(row('More in this collection', others.map((m) => card(m, captionOf(m), () => openDetail(m), others.some((x) => artFor(x).poster)))));
  const like = alike(v);
  if (like.length) rows.push(row('You may also like', like.map((m) => card(m, m.kind === 'show' ? `${m.episodes.length} episodes` : captionOf(m), () => openDetail(m), like.some((x) => artFor(x).poster)))));
  if (info.people && info.people.length) {
    const r = row('Cast', info.people.map((p) => {
      const c = el('tile person'), pic = el('cover');
      pic.style.background = p.photo ? `url("${encodeURI(p.photo)}") center 20% / cover, #23262f` : artOf({ title: p.name });
      if (!p.photo) pic.append(el('', p.name, 'b'));
      c.append(pic, el('cap', p.name), el('sub', _(p.role)));
      return focusable(c, () => { query = p.name.toLowerCase().slice(0, 40); openSearch(); });
    }));
    rows.push(r);
  }
  return rows;
}
// Titles on this NAS that share something with this one, best match first. Worked out here; nothing is sent out.
const genresOf = (info) => new Set((info.genres || []).flatMap((g) => g.replace('Sci-Fi', 'Science Fiction').split(' & '))); // shows have joined names
function alike(v) {
  const all = [...lib.movies, ...lib.shows], info = artFor(v), mine = genresOf(info), names = new Set((info.people || []).map((p) => p.name)), counts = new Map();
  if (!mine.size && !names.size) return [];
  const facts = all.map((m) => { const a = artFor(m), g = genresOf(a); for (const k of [...g, 'l:' + a.language]) counts.set(k, (counts.get(k) || 0) + 1); return [m, a, g]; });
  const rare = (k) => Math.log(1 + all.length / (counts.get(k) || 1)); // what few titles have says more
  const year = (m) => m.year || +(/\((\d{4})\)$/.exec(artFor(m).match || '') || [])[1] || 0;
  const series = (a) => a.collection && a.collection.id, sum = (list) => list.reduce((n, k) => n + rare(k), 0);
  const found = [];
  for (const [m, a, g] of facts) {
    if (m === v || m.key === v.key || m.incomplete || (series(a) && series(a) === series(info))) continue; // its own series has a row already
    const shared = [...g].filter((k) => mine.has(k)), people = (a.people || []).filter((p) => names.has(p.name)).length;
    const tongue = a.language && a.language === info.language ? rare('l:' + a.language) : 0;
    if (!shared.length && !people && tongue < rare('') / 3) continue; // a language that few titles have is enough
    let score = 4 * sum(shared) / (sum([...new Set([...g, ...mine])]) || 1) + 1.5 * Math.min(3, people);
    score += tongue;
    if (year(m) && year(v)) score += Math.max(0, 0.5 - Math.abs(year(m) - year(v)) / 40);
    score += (Number(a.rating) || 0) / 20 - (isWatched(m) ? 1 : 0);
    found.push([score, m, series(a)]);
  }
  const taken = new Map();
  return found.sort((x, y) => y[0] - x[0]).filter(([, , s]) => { if (!s) return true; taken.set(s, (taken.get(s) || 0) + 1); return taken.get(s) <= 2; }).slice(0, 10).map((x) => x[1]);
}
// Films of one series, oldest first. One film alone is not a collection.
function collections() {
  const all = new Map();
  for (const m of lib.movies) {
    const c = artFor(m).collection;
    if (!c) continue;
    if (!all.has(c.id)) all.set(c.id, { kind: 'collection', key: 'c:' + c.id, title: c.name, art: { poster: c.poster, backdrop: c.backdrop }, movies: [] });
    all.get(c.id).movies.push(m);
  }
  const list = [...all.values()].filter((c) => c.movies.length > 1);
  for (const c of list) c.movies.sort((a, b) => (a.year || 0) - (b.year || 0));
  return list.sort((a, b) => a.title.localeCompare(b.title));
}

// ---------- Browse ----------
let browseFilter = 'all';
const isWatched = (v) => { const p = progress(); return v.kind === 'show' ? v.episodes.every((e) => p[e.key] && p[e.key].done) : !!(p[v.key] && p[v.key].done); };
function filters() {
  const all = [...lib.movies, ...lib.shows], groups = collections();
  const kinds = (of, label) => {
    const n = new Map();
    for (const v of all) for (const k of of(artFor(v))) n.set(k, (n.get(k) || 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]).map(([k]) => [k, label(k)]);
  };
  return [{ id: 'all', label: _('All'), list: all }, { id: 'new', label: _('Not watched'), list: all.filter((v) => !isWatched(v)) },
    ...groups.map((c) => ({ id: c.key, label: c.title, list: c.movies })),
    ...kinds((a) => (a.language ? [a.language] : []), (k) => languageName(k, menuLanguage)).map(([k, label]) => ({ id: 'l:' + k, label, list: all.filter((v) => artFor(v).language === k) })),
    ...kinds((a) => a.genres || [], genreName).map(([k, label]) => ({ id: 'g:' + k, label, list: all.filter((v) => (artFor(v).genres || []).includes(k)) }))];
}
const SORTS = { year: 'Year', name: 'Name', rating: 'Rating', added: 'Newest on the NAS' };
const browseSort = () => { const s = store.get('browseSort', 'year'); return SORTS[s] ? s : 'year'; };
function sorted(list) {
  const by = browseSort(), added = (v) => (v.episodes ? Math.max(...v.episodes.map((e) => e.added || 0)) : v.added || 0);
  if (by === 'year') return list; // the lists come this way
  if (by === 'name') return [...list].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
  const value = by === 'rating' ? (v) => Number(artFor(v).rating) || 0 : added;
  return [...list].sort((a, b) => value(b) - value(a));
}
function openSort() {
  openMenu('Sort by', Object.keys(SORTS).map((id) => [SORTS[id], () => { store.set('browseSort', id); openBrowse(browseFilter); focus($('browse').querySelector('[data-go=sort]')); }, id === browseSort()]));
}
function openBrowse(filter = 'all', key) {
  const b = $('browse'), head = el('musichead'), strip = el('strip chips'), holder = el(''), all = filters(), sortRow = el('buttons');
  sortRow.dataset.row = 'musictop';
  sortRow.append(button(`Sort: ${SORTS[browseSort()]}`, () => openSort(), 'sort'));
  head.append(el('', _('Browse'), 'h1'), sortRow);
  strip.dataset.row = 'filters';
  const select = (f) => {
    browseFilter = f.id;
    for (const c of strip.children) c.classList.toggle('sel', c._filter === f);
    const list = sorted(f.list), posters = list.some((v) => artFor(v).poster), wide = posters ? 6 : 4;
    holder.replaceChildren();
    for (let i = 0; i < list.length; i += wide) {
      const r = el('tiles');
      r.dataset.row = 'tiles';
      r.append(...list.slice(i, i + wide).map((v) => card(v, v.kind === 'show' ? `${v.episodes.length} episodes` : captionOf(v), () => openDetail(v), posters)));
      holder.append(r);
    }
    if (!list.length) holder.append(el('credit', _('Nothing here')));
  };
  for (const f of all) {
    const c = focusable(el('season', f.label), () => select(f));
    c._filter = f; c._onfocus = () => { if (browseFilter !== f.id) select(f); };
    strip.append(c);
  }
  b.replaceChildren(head, strip, holder);
  const chosen = all.find((f) => f.id === filter) || all[0];
  select(chosen);
  paintBackdrop('');
  showScreen('browse');
  glide(b, 'scrollTop', 0, true);
  focused = null;
  const chip = [...strip.children].find((c) => c._filter === chosen);
  strip._last = chip;
  focus([...b.querySelectorAll('.card')].find((c) => key && c.dataset.key === key) || chip);
}

// ---------- The "More" menu of a title ----------
function redrawDetail() {
  if (screen !== 'detail' || !openItem) return;
  const tab = $('detail').querySelector('.season.sel');
  drawDetail(openItem, tab && tab._season);
  setBackdrop(openItem);
  focused = null;
  focus($('detail').querySelector('[data-go=more]') || $('detail').querySelector('.f'));
}
function markWatched(list, done) {
  const all = progress(), now = Date.now();
  list.forEach((v, i) => { if (done) all[v.key] = { t: v.duration || 1, d: v.duration || 1, at: now + i, done: true }; else delete all[v.key]; });
  store.set('progress', all);
}
function openMore(v) {
  const rows = [], mark = (label, list, done) => rows.push([label, () => { markWatched(list, done); redrawDetail(); toast(done ? 'Marked as watched' : 'Marked as not watched'); }]);
  if (v.kind === 'show') {
    const tab = $('detail').querySelector('.season.sel'), season = tab && tab._season, part = v.episodes.filter((e) => e.season === season);
    const all = part.every(isWatched);
    mark(all ? `Mark season ${season} as not watched` : `Mark season ${season} as watched`, part, !all);
    rows.push(['Choose watched episodes', () => openChecklist(`Season ${season}`, 'A tick means watched.', part.map((e) => ({ label: `${e.episode}. ${e.title}`, on: isWatched(e), change: (on) => markWatched([e], on) })), redrawDetail)]);
    if (seasonsOf(v).length > 1) { const whole = isWatched(v); mark(whole ? 'Mark the whole show as not watched' : 'Mark the whole show as watched', v.episodes, !whole); }
  } else mark(isWatched(v) ? 'Mark as not watched' : 'Mark as watched', [v], !isWatched(v));
  if (continueWatching().some((x) => showOf(x) === v)) rows.push(['Remove from Continue Watching', () => { store.set('dismissed', { ...store.get('dismissed', {}), [v.key]: Date.now() }); toast('Removed. Your place is kept.'); }]);
  rows.push(['Change the poster', () => openMatches(v)]);
  openMenu(v.title, rows);
}
// Rows that can be ticked one after another.
function openChecklist(title, note, items, done) {
  const close = el('');
  close.dataset.row = 'opt';
  close.append(focusable(el('opt', _('Done')), closeMenu));
  menuType = null;
  showPanel([el('', _(title), 'h2'), el('note', _(note), 'p'), close, ...items.map((i) => {
    const r = el(''), o = el('opt' + (i.on ? ' sel' : ''), i.label);
    r.dataset.row = 'opt';
    r.append(focusable(o, () => { i.on = !i.on; o.classList.toggle('sel', i.on); i.change(i.on); }));
    return r;
  })]);
  menuDone = done || null;
}
async function openMatches(v, name = v.title) {
  toast('Searching…');
  let r;
  try { r = await callService('artworkSearch', { title: name, kind: v.kind }); } catch (e) { r = { errorText: e.message }; }
  $('toast').hidden = true;
  if (screen !== 'detail' || openItem !== v || menuOpen()) return;
  if (!r.returnValue) return toast(`Can't search now: ${r.errorText}`);
  const picked = store.get('matches', {})[v.key], now = artFor(v).id;
  openMenu(r.found.length ? 'Which one is it?' : 'Nothing found', [...r.found.map((f) => [f.title + (f.year ? ` (${f.year})` : ''), () => chooseMatch(v, f.id), f.id === now, f.poster]),
    ['Search with another name', () => askText('Name of the movie or show', name, (n) => openMatches(v, n))],
    ['Use no poster', () => chooseMatch(v, 0), picked === 0],
    ...(picked !== undefined ? [['Find it automatically', () => chooseMatch(v)]] : [])]);
}
async function chooseMatch(v, id) {
  const { [v.key]: old, ...rest } = store.get('matches', {});
  store.set('matches', id === undefined ? rest : { ...rest, [v.key]: id });
  try {
    const r = await callService('artwork', { items: [artItem(v)] });
    if (!r.returnValue || !(v.key in r.art)) throw new Error(r.error || r.errorText || 'No answer');
    art[v.key] = { data: r.art[v.key], at: Date.now() };
    store.set('art', art);
    if (openItem === v) redrawDetail();
    toast('Poster changed');
  } catch (e) {
    store.set('matches', old === undefined ? rest : { ...rest, [v.key]: old });
    toast(`Can't change it now: ${e.message}`);
  }
}

// ---------- Surprise me ----------
let surprise = null, surprised = []; // what was offered since the app was opened, so nothing comes twice in a row
function surpriseMe() {
  const p = progress(), good = lib.movies.filter((v) => !v.incomplete), fresh = good.filter((v) => !p[v.key]);
  const pool = fresh.length ? fresh : good.length ? good : lib.movies;
  let left = pool.filter((v) => !surprised.includes(v.key));
  if (!left.length) { surprised = surprise ? [surprise.key] : []; left = pool.filter((v) => !surprised.includes(v.key)); }
  const v = left[Math.floor(Math.random() * left.length)] || pool[0];
  if (!fresh.length) toast('You have started every movie. Here is one to watch again.');
  surprised.push(v.key);
  surprise = v; detailTrail = []; detailFrom = 'surprise';
  const again = screen === 'detail';
  showDetail(v);
  if (again) focus($('detail').querySelector('[data-go=another]'));
}

// ---------- Playback speed ----------
// Kept for the other episodes of a show. Anything else starts at normal speed.
// The TV can stop loading a film when its speed changes, or when it is opened at another speed. A jump to the same place
// starts it again, but only while it plays. So a new or paused video changes its speed once it plays.
let speed = 1, speedOf = '', speedWaiting = false;
function applySpeed() {
  speedWaiting = false;
  if (!playing || video.playbackRate === speed) return;
  if (video.paused) { speedWaiting = true; return; }
  video.playbackRate = speed;
  if (seekTarget === null) video.currentTime = video.currentTime; // otherwise a jump is on its way already
}
function openSpeed() {
  openMenu('Playback speed', [0.5, 0.75, 1, 1.25, 1.5, 2].map((x) => [x === 1 ? 'Normal' : `${x}×`, () => { speed = x; applySpeed(); drawTime(); }, x === speed]),
    'The other episodes of a show keep this speed.');
}

// ---------- Skip intro ----------
// Marked once by hand for a season. Seasons without a mark use the nearest marked one.
let intro = null, introStart = null, introSkipped = false;
function introOf(v) {
  if (!v || v.kind !== 'episode') return null;
  const marks = store.get('intros', {})[showOf(v).key] || {};
  const near = Object.keys(marks).sort((a, b) => Math.abs(a - v.season) - Math.abs(b - v.season))[0];
  return near === undefined ? null : marks[near];
}
const introShown = () => !$('skipIntro').hidden;
function drawIntro() {
  const t = video.currentTime, on = !!(playing && intro && !introSkipped && !video.paused && !nextUpOpen() && $('playError').hidden && t >= intro.from && t < intro.to - 1);
  if (on) $('skipIntro').textContent = _('Skip intro');
  $('skipIntro').hidden = !on;
}
function jumpTo(t) {
  clearTimeout(seekTimer); seekTarget = null;
  video.currentTime = Math.min(t, (video.duration || t + 2) - 2);
  $('skipIntro').hidden = true;
}
// The TV can only land on certain points of a file, often some seconds early. So the button stays away after a skip
// until the user goes back, and the jump aims a second past the end to catch a point just after it.
function skipIntro() { if (!intro) return; introSkipped = true; jumpTo(intro.to + 1); }
function saveIntro(mark) {
  const all = store.get('intros', {}), key = showOf(playing).key, { [playing.season]: old, ...rest } = all[key] || {};
  store.set('intros', { ...all, [key]: mark ? { ...rest, [playing.season]: mark } : {} });
  introStart = null; intro = introOf(playing);
  drawIntro();
}
function openIntro() {
  const now = video.currentTime, start = (t) => () => { introStart = t; toast('Now choose Intro again when it ends'); };
  const rows = [];
  if (introStart !== null) rows.push([`The intro ends here (${clock(now)})`, () => {
    if (now - introStart < 5 || now - introStart > 300) return toast('An intro is 5 seconds to 5 minutes long. Try again.');
    saveIntro({ from: introStart, to: now });
    toast('Saved. The other episodes now offer Skip intro.');
  }, true]);
  else if (intro) rows.push([`Skip ${Math.round(intro.to - intro.from)} s now`, () => jumpTo(now + intro.to - intro.from), true]);
  rows.push([`The intro starts here (${clock(now)})`, start(now)], ['The intro starts at the beginning', start(0)]);
  if (intro) rows.push(['Remove the intro of this show', () => { saveIntro(null); toast('Removed'); }]);
  rows.push(['Cancel', () => {}]);
  openMenu('Intro', rows, introStart !== null ? `The start is ${clock(introStart)}. Choose the end when the intro is over.`
    : intro ? `Marked from ${clock(intro.from)} to ${clock(intro.to)}.` : 'Mark the intro once, and the other episodes offer to skip it.');
}

// ---------- Up next ----------
let nextTimer = 0, nextEpisodeWaiting = null;
function nextUpOpen() { return !$('nextUp').hidden; }
function closeNextUp() { clearInterval(nextTimer); nextEpisodeWaiting = null; $('nextUp').hidden = true; }
function playNext() { const n = nextEpisodeWaiting; closeNextUp(); if (n) play(n); }
function offerNext(n) {
  let left = 10;
  const box = $('nextUp'), count = el('note', '', 'p'), b = el('buttons');
  const say = () => { count.textContent = _(`Starts in ${left} s`); };
  nextEpisodeWaiting = n;
  b.dataset.row = 'next';
  b.append(button('▶  Play now', playNext), button('Stop', () => stopPlayer()));
  box.replaceChildren(el('', _('Up next'), 'h3'), el('', `${epCode(n)} · ${n.title}`, 'h2'), count, b);
  say();
  $('tracks').hidden = true; stylesOpen = false;
  clearTimeout(osdTimer); $('osd').classList.add('off');
  box.hidden = false;
  if (!menuOpen()) { focused = null; focus(b.firstChild, true); }
  clearInterval(nextTimer);
  nextTimer = setInterval(() => { if (document.hidden) return; if (--left <= 0) playNext(); else say(); }, 1000);
}

// ---------- Singers, album names and lyrics ----------
function singers() {
  const all = new Map();
  for (const a of music.albums) for (const t of a.tracks) for (const raw of t.artist.split(/\s*(?:[/,&;|]|\bfeat\b\.?|\bft\b\.?|\band\b)\s*/i)) {
    // "A. R. Rahman", "A.R. Rahman" and "A.R.Rahman" are the same person.
    const name = raw.trim(), id = plain(name).replace(/ /g, '');
    if (id.length < 3 || /\d{4}/.test(name)) continue;
    if (!all.has(id)) all.set(id, { kind: 'album', key: 'singer|' + id, list: 'singer', names: {}, artist: '', year: null, tracks: [] });
    const s = all.get(id);
    s.names[name] = (s.names[name] || 0) + 1;
    if (!s.tracks.some((x) => x.url === t.url)) s.tracks.push({ ...t, album: a });
  }
  return [...all.values()].map((s) => ({ ...s, title: Object.entries(s.names).sort((a, b) => b[1] - a[1])[0][0] })).sort((a, b) => a.title.localeCompare(b.title));
}
function renameAlbum(a) {
  const save = (name) => {
    const { [a.key]: old, ...rest } = store.get('albumNames', {});
    store.set('albumNames', name && name !== a.fileName ? { ...rest, [a.key]: name } : rest);
    nameAlbums();
    openAlbum(a);
  };
  const ask = () => askText('New name', a.title, save);
  if (a.title === a.fileName) return ask();
  openMenu(a.title, [['Change the name', ask], [`Use the name in the files: ${a.fileName}`, () => save('')]]);
}
// Lyrics in the song file come first. Others are looked up on lrclib.net, only after someone has said yes to that.
let lyricsShown = false, lyrics = [], lyricsOf = '', lyricsId = 0;
const onlineLyrics = () => store.get('onlineLyrics', 'ask');
const lyricsKey = (t) => `lyrics|${t.album.key}|${t.title}|${Math.round(t.duration || 0)}`;
async function loadLyrics(t, asked) {
  if (lyricsOf === t.url) return drawLyrics();
  lyricsOf = t.url; lyrics = []; lyricsId = 0;
  drawLyrics();
  if (t.album.demo) return;
  const here = () => lyricsOf === t.url;
  try {
    const r = await callService('lyrics', { url: t.url });
    if (!here()) return;
    lyrics = r.lines || [];
  } catch (e) { /* the song still plays */ }
  if (here() && !lyrics.length && onlineLyrics() === 'on') {
    if (!asked) await new Promise((ok) => setTimeout(ok, 1200)); // songs that are skipped are not looked up
    if (here()) await findOnline(t, here, asked);
  }
  if (here()) drawLyrics();
}
async function findOnline(t, here, asked) {
  const key = lyricsKey(t);
  let saved = await dbDo('readonly', (s) => s.get(key)), problem = '';
  if (!saved || (!saved.lines.length && (asked || Date.now() - saved.at > 2592e6))) { // songs not found are tried again after a month
    const not = (saved && saved.not) || [];
    try {
      const r = await callService('lyricsOnline', { title: t.title, artist: t.artist, album: t.album.fileName || t.album.title, language: t.album.language, duration: t.duration, not });
      if (!r.returnValue) throw new Error(r.errorText);
      saved = { lines: r.lines, id: r.id, not, at: Date.now() };
      dbDo('readwrite', (s) => s.put(saved, key));
    } catch (e) { problem = e.message; }
  }
  if (!here() || onlineLyrics() !== 'on') return;
  lyrics = (saved && saved.lines) || [];
  lyricsId = lyrics.length ? saved.id : 0;
  if (asked && lyrics.length) $('toast').hidden = true;
  else if (asked) toast(problem ? 'The lyrics service did not answer. Try again later.' : asked === 'other' ? 'No other lyrics found' : 'No lyrics found for this song');
}
async function wrongLyrics() { // forget these and look for others
  const t = queue[at], id = lyricsId;
  if (!t || !id) return;
  const saved = await dbDo('readonly', (s) => s.get(lyricsKey(t)));
  await dbDo('readwrite', (s) => s.put({ lines: [], not: [...((saved && saved.not) || []), id], at: Date.now() }, lyricsKey(t)));
  toast('Looking for other lyrics…');
  lyricsOf = '';
  if (queue[at] === t) loadLyrics(t, 'other');
}
const LYRICS_NOTE = 'The title, singer and album of the song you play are sent to lrclib.net. Your recordings are never sent.';
function setOnlineLyrics(choice, asked) {
  store.set('onlineLyrics', choice);
  lyricsOf = '';
  if (asked && choice === 'on') { lyricsShown = true; toast('Looking for lyrics…'); }
  if (queue[at]) loadLyrics(queue[at], asked && choice === 'on' ? 'first' : '');
}
function openOnlineLyrics() {
  const now = onlineLyrics();
  openMenu('Online lyrics', [['On', () => setOnlineLyrics('on'), now === 'on'], ['Off', () => setOnlineLyrics('off'), now !== 'on']], LYRICS_NOTE);
}
function pressLyrics() {
  if (!lyrics.length) return openMenu('Find lyrics online?', [['Yes, find lyrics', () => setOnlineLyrics('on', true)], ['No', () => setOnlineLyrics('off')]], LYRICS_NOTE);
  lyricsShown = !lyricsShown;
  drawLyrics();
}
// The TV's own letters for Kannada and Telugu are small and sit high, so these parts of a line get a size of their own.
function lyricsLine(text) {
  const line = el(''), words = el('', null, 'span');
  words.append(...(text || ' ').split(/([\u0c00-\u0cff][\u0c00-\u0cff\u200c\u200d ]*)/).filter(Boolean).map((part) => (/^[\u0c00-\u0cff]/.test(part) ? el('small-letters', part, 'span') : part)));
  line.append(words);
  return line;
}
// Lyrics look like the subtitles: one style for both.
function openLyricsStyle() {
  const list = (title, field, names) => [`${_(title)}: ${_(names[subStyle[field]])}`, () => openMenu(title, Object.keys(names).map((id) => [names[id], () => {
    subStyle = { ...subStyle, [field]: id };
    store.set('subStyle', subStyle);
    applyStyle();
    drawSongTime();
  }, subStyle[field] === id]))];
  openMenu('Lyrics style', [list('Colour', 'look', SUB_STYLES), list('Size', 'size', SUB_SIZES)], 'Subtitles in movies use the same style.');
}
function drawLyrics() {
  const box = $('nowPlaying').querySelector('.words');
  if (screen !== 'now' || !box) return;
  const reading = lyricsShown && lyrics.length > 0;
  $('mLyrics').hidden = !lyrics.length && (onlineLyrics() !== 'ask' || !!(queue[at] && queue[at].album.demo));
  $('mAlbum').hidden = reading;
  $('mWrong').hidden = !reading || !lyricsId;
  $('mStyle').hidden = !reading;
  if (focused && focused.hidden && $('nowPlaying').contains(focused)) focus($(focused === $('mLyrics') || $('mLyrics').hidden ? 'mAlbum' : 'mLyrics'));
  $('mLyrics').textContent = _(reading ? 'Hide lyrics' : 'Lyrics');
  $('nowPlaying').classList.toggle('reading', reading);
  const shown = lyricsOf + lyrics.length + '|' + lyricsId;
  if (box._of === shown) return;
  box._of = shown;
  box._line = null;
  box.replaceChildren(...lyrics.map((l) => lyricsLine(l.text)));
  glide(box, 'scrollTop', 0, true);
}
function followLyrics(duration) {
  const box = $('nowPlaying').querySelector('.words');
  if (!box || !lyricsShown || !lyrics.length || !box.children.length) return;
  if (lyrics[0].at === undefined) return glide(box, 'scrollTop', duration ? (audio.currentTime / duration) * (box.scrollHeight - box.clientHeight) : 0);
  let i = lyrics.length - 1;
  while (i > 0 && lyrics[i].at > audio.currentTime + 0.2) i--;
  if (box._line && box._line !== box.children[i]) box._line.classList.remove('now');
  box._line = box.children[i];
  box._line.classList.add('now');
  glide(box, 'scrollTop', box._line.offsetTop - box.clientHeight / 2 + box._line.offsetHeight / 2);
}

// ---------- Settings ----------
function openSettings() {
  openMenu('Settings', [['Menu language', openLanguages], ['Kids mode', openKids], ['Opening', () => openOpening()], ...(demo ? [] : [['Online lyrics', () => openOnlineLyrics()]]), ['Phone remote', openRemote], ...(demo ? [] : [['Connection check', () => openConnection()]]), ...(window.DEMO ? [] : [['Developer Mode', () => openDevMode()]])]);
}
function openLanguages() {
  openMenu('Menu language', Object.keys(LANGUAGES).map((id) => [LANGUAGES[id], () => {
    setLanguage(id);
    for (const b of playbar.children) b.textContent = _(b._label);
    goHome(null, '.top [data-go=settings]');
  }, id === menuLanguage]), 'Movie names and descriptions stay as they are.');
}

// ---------- Connection check ----------
const needOf = (v) => (v.size > 0 && v.duration > 0 ? (v.size * 8) / v.duration / 1e6 : 0); // Mbit/s on average
let checkRun = 0;
async function openConnection() {
  const all = [...allLib.movies, ...allLib.shows.flatMap((s) => s.episodes), ...allLib.clips].filter((v) => !v.incomplete && needOf(v));
  if (!all.length) return toast('No videos found');
  const run = ++checkRun, big = all.reduce((a, b) => (b.size > a.size ? b : a)), speeds = [], ROUNDS = 20;
  const shown = el('query', '…'), bars = el('bars'), note = el('note', _('Measuring for 40 seconds. Leave this open.'), 'p');
  const option = (label, action) => { const r = el(''); r.dataset.row = 'opt'; r.append(focusable(el('opt', _(label)), action)); return r; };
  const done = option('Done', closeMenu);
  menuType = null;
  showPanel([el('', _('Connection check'), 'h2'), shown, bars, note, done]);
  const here = () => run === checkRun && menuOpen() && bars.isConnected;
  let bytes = 0, ms = 0, answered = false;
  for (let i = 0; i < ROUNDS && here(); i++) {
    let r;
    try { r = await callService('speed', { url: big.url, size: big.size, ms: 2000 }); } catch (e) { r = {}; }
    if (!here()) return;
    const speed = r.bytes ? (r.bytes * 8) / r.ms / 1000 : 0;
    if (r.bytes) answered = true; else if (!r.returnValue || r.ms < 1900) await new Promise((ok) => setTimeout(ok, 2000));
    speeds.push(speed); bytes += r.bytes || 0; ms += r.ms || 2000;
    shown.textContent = `${Math.round(speed)} Mbit/s`;
    const bar = el('level' + (speed < 25 ? ' low' : ''));
    bar.style.height = Math.max(4, Math.min(100, speed)) + '%';
    bars.append(bar);
  }
  if (!here()) return;
  if (!answered) { shown.textContent = '0 Mbit/s'; note.textContent = _('The NAS did not answer. Check that it is on.'); } else {
    // Busy scenes need about half more than the average.
    const low = Math.min(...speeds), slow = all.filter((v) => needOf(v) * 1.5 > low).length;
    shown.textContent = _(`Average ${Math.round((bytes * 8) / ms / 1000)}, lowest ${Math.round(low)} Mbit/s`);
    note.textContent = _(!slow ? 'Fast enough for all your videos.' : `At the lowest speed, ${slow} of your ${all.length} videos may pause.`);
  }
  done.before(option('Check again', () => openConnection()));
}
// Says why the picture stands still, when data is late for more than 4 seconds.
let stillAt = -1, stillSince = 0, slowShown = false;
setInterval(() => {
  const waiting = playing && !playing.incomplete && !video.paused && !document.hidden && !$('spinner').hidden && $('playError').hidden;
  if (!waiting || video.currentTime !== stillAt) {
    stillAt = video.currentTime; stillSince = Date.now();
    if (slowShown) { slowShown = false; $('toast').hidden = true; }
  } else if (Date.now() - stillSince > 4000) { slowShown = true; toast('Waiting for the NAS. The connection is slow.'); }
}, 500);

// ---------- Developer Mode reminder ----------
// The TV removes the app when its Developer Mode session runs out, 1000 hours after it was started or extended.
// The first date comes from the TV. It cannot tell the app about an extension, so the user confirms those.
// Too early a reminder does no harm; one that is too late would.
const DEV_HOURS = 1000, HOUR = 36e5;
let devMode = { until: 0, told: '', ...store.get('devMode', {}) };
const saveDevMode = (change) => { devMode = { ...devMode, ...change }; store.set('devMode', devMode); };
const devModeSoon = () => !window.DEMO && devMode.until > 0 && devMode.until - Date.now() < 10 * 24 * HOUR;
const devModeOver = () => devMode.until <= Date.now();
const devModeDate = () => new Date(devMode.until).toLocaleDateString(menuLanguage === 'en' ? 'en-GB' : menuLanguage, { day: 'numeric', month: 'long' });
function devModeHours(hours) {
  saveDevMode({ until: Date.now() + hours * HOUR, told: '' });
  if (screen === 'home' && lib) goHome(null, '.top [data-go=settings]');
  toast(`Saved. The session ends around ${devModeDate()}`);
}
function openDevMode(reminder) {
  const left = Math.floor((devMode.until - Date.now()) / HOUR);
  openMenu(reminder ? 'Extend Developer Mode' : 'Developer Mode', [[reminder ? 'Remind me tomorrow' : 'OK', () => {}, true],
    ...(onTv ? [['Open the Developer Mode app', openDevApp]] : []),
    ['I have extended it', () => devModeHours(DEV_HOURS)],
    ['Type the hours left', () => askText('Hours left in the Developer Mode app', left > 0 ? String(left) : '', (text) => {
      const hours = Number((/^\d+/.exec(text) || [0])[0]); // "999h39m" is fine too
      if (hours < 1 || hours > DEV_HOURS) return toast('Type a number from 1 to 1000');
      devModeHours(hours);
    }, 'Type the hours')]],
  !devMode.until ? 'The end of your session is not known yet. Type the hours shown in the Developer Mode app.'
    : devModeOver() ? 'Your session may have run out. Extend it now in the Developer Mode app, or the TV removes Home Cinema.'
      : `Your session ends around ${devModeDate()}. Extend it in the Developer Mode app before then, or the TV removes Home Cinema.`);
}
async function openDevApp() {
  openDevMode(); // still here on the way back, to confirm the extension
  let r;
  try { r = await callService('luna://com.webos.applicationManager/launch', { id: 'com.palmdts.devmode' }); } catch (e) { r = {}; }
  if (!r.returnValue) toast("Open the Developer Mode app from the TV's list of apps");
}
// Once a day, and only on a quiet home screen.
function remindDevMode() {
  const today = new Date().toDateString();
  if (!devModeSoon() || devMode.told === today || document.hidden || demo || kids.on || !lib || screen !== 'home' || menuOpen()) return;
  saveDevMode({ told: today });
  openDevMode(true);
}
async function startDevMode() {
  if (window.DEMO) return;
  if (!devMode.until) try {
    const { startedAt } = await callService('devMode', {});
    if (startedAt > 0 && startedAt <= Date.now() && !devMode.until) saveDevMode({ until: startedAt + DEV_HOURS * HOUR });
  } catch (e) { /* the user can type the hours in Settings */ }
  setInterval(remindDevMode, 5000);
}

// ---------- Kids mode ----------
// Only the allowed titles are shown, with their own watch history. Leaving needs the PIN.
let kids = { pin: '', on: false, allow: [], from: '', ...store.get('kids', {}) }, pinMisses = 0, pinWait = 0;
const saveKids = (change) => { kids = { ...kids, ...change }; store.set('kids', kids); };
function askPin(title, done) {
  let pin = '';
  const shown = el('query'), draw = () => { shown.textContent = '●'.repeat(pin.length) + '○'.repeat(4 - pin.length); };
  const add = (c) => { if (!/^\d$/.test(c)) return; pin += c; draw(); if (pin.length === 4) { closeMenu(); done(pin); } };
  const cut = () => { pin = pin.slice(0, -1); draw(); };
  const keys = el('keys');
  keys.dataset.row = 'keys';
  for (const [label, action] of [...[...'1234567890'].map((c) => [c, () => add(c)]), ['Delete', cut], ['Cancel', closeMenu]]) keys.append(focusable(el('key' + (label.length > 1 ? ' wide' : ''), _(label)), action));
  showPanel([el('', _(title), 'h2'), shown, keys]);
  menuType = { add, cut };
  draw();
}
function checkPin(then) {
  if (Date.now() < pinWait) return toast('Too many tries. Wait a minute.');
  askPin('PIN for kids mode', (pin) => {
    if (pin === kids.pin) { pinMisses = 0; return then(); }
    if (++pinMisses >= 5) { pinMisses = 0; pinWait = Date.now() + 60000; }
    toast('That PIN is not right');
  });
}
function newPin(then) {
  askPin('Choose a 4-digit PIN', (first) => askPin('Type it once more', (again) => {
    if (first !== again) return toast('The two PINs are different. Nothing was saved.');
    saveKids({ pin: first });
    toast('PIN saved');
    then();
  }));
}
function openKids() { if (kids.pin) checkPin(kidsMenu); else newPin(kidsMenu); }
function kidsMenu() {
  openMenu('Kids mode', [['Turn on kids mode', enterKids], ['Choose what they can watch', chooseKids], ['Change the PIN', () => newPin(kidsMenu)]],
    kids.allow.length ? `${kids.allow.length} titles allowed. Only these are shown, and leaving needs the PIN.` : 'First choose what they can watch.');
}
function chooseKids() {
  openChecklist('Choose what they can watch', 'A tick means allowed.', [...allLib.movies, ...allLib.shows].map((v) => ({ label: v.title + (v.year ? ` (${v.year})` : ''), on: kids.allow.includes(v.key),
    change: (on) => saveKids({ allow: on ? [...kids.allow, v.key] : kids.allow.filter((k) => k !== v.key) }) })), kidsMenu);
}
function enterKids() {
  if (![...allLib.movies, ...allLib.shows].some((v) => kids.allow.includes(v.key))) return chooseKids();
  saveKids({ on: true, from: profileId });
  setLib(allLib);
  switchProfile('kids');
}
function leaveKids() {
  checkPin(() => {
    saveKids({ on: false });
    setLib(allLib);
    $('message').replaceChildren();
    switchProfile(profiles().some((p) => p.id === kids.from) ? kids.from : '');
  });
}

// ---------- Phone remote ----------
let remote = { on: false, code: '', token: '', ...store.get('remote', {}) }, remoteAddress = '', remoteLoop = 0;
const PHONE_KEYS = { up: KEY.UP, down: KEY.DOWN, left: KEY.LEFT, right: KEY.RIGHT, ok: KEY.OK, back: KEY.BACK, rewind: KEY.REW, forward: KEY.FF, stop: KEY.STOP };
const secret = (n) => [...crypto.getRandomValues(new Uint8Array(n))];
function openRemote() {
  if (!remote.on) return openMenu('Phone remote', [['Turn on', () => turnRemote(true)], ['Cancel', () => {}]], 'Use a phone on your home Wi-Fi to search, start a movie and control the TV. A phone must first type a code shown here.');
  openMenu('Phone remote', [['OK', () => {}], ['Turn off and forget all phones', () => turnRemote(false)]], remoteAddress ? `On your phone's browser, open  ${remoteAddress}  and type the code  ${remote.code}` : 'Starting…');
}
async function turnRemote(on) {
  remote = on ? { on, code: String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0'), token: secret(24).map((b) => b.toString(16).padStart(2, '0')).join('') } : { on };
  store.set('remote', remote);
  if (!on) { remoteLoop++; remoteAddress = ''; callService('remoteOff', {}).catch(() => {}); return toast('The phone remote is off'); }
  if (await startRemote()) openRemote();
}
async function startRemote() {
  const mine = ++remoteLoop;
  try {
    const r = await callService('remoteOn', { code: remote.code, token: remote.token, location: store.get('location', undefined) });
    if (!r.returnValue) throw new Error(r.errorText);
    remoteAddress = r.address;
  } catch (e) { toast(`The phone remote could not start: ${e.message}`); return false; }
  listenToPhone(mine);
  return true;
}
let toldTitles = '', toldState = '', phoneNear = false;
async function listenToPhone(mine) {
  toldTitles = toldState = '';
  while (mine === remoteLoop) {
    try {
      const r = await callService('remoteNext', {});
      if (mine !== remoteLoop) return;
      if (!r.returnValue) throw new Error(r.errorText);
      if (!r.on) return void startRemote(); // the service was restarted
      phoneNear = r.phone;
      for (const c of r.commands) try { fromPhone(c); } catch (e) { console.error(e); }
    } catch (e) { await new Promise((ok) => setTimeout(ok, 5000)); }
  }
}
function tellPhone() {
  if (!remote.on || !remoteAddress || !lib) return;
  const titles = [...lib.movies, ...lib.shows, ...lib.clips].map((v) => ({ key: v.key, kind: v.kind, title: v.title, sub: v.kind === 'show' ? `${v.episodes.length} episodes` : [v.year, v.duration ? Math.round(v.duration / 60) + ' min' : ''].filter(Boolean).join(' · '), poster: (artFor(v).poster || '').replace('/w500/', '/w154/') }))
    .concat(kids.on || !music ? [] : music.albums.map((a) => ({ key: a.key, kind: 'album', title: a.title, sub: [songs(a.tracks.length), a.artist].filter(Boolean).join(' · ') })));
  const list = JSON.stringify(titles), send = {};
  if (list !== toldTitles) send.titles = titles;
  const song = !playing && audio.getAttribute('src') && queue[at], player = playing ? video : audio;
  const state = playing || song ? { title: playing ? $('osdTitle').textContent : `${song.title} · ${song.album.title}`, paused: player.paused, time: Math.floor(player.currentTime), duration: Math.floor(player.duration || (playing || song).duration || 0) } : { title: '' };
  const text = JSON.stringify(state);
  if (text !== toldState) send.state = state;
  if (!send.titles && !(send.state && (phoneNear || !toldState))) return;
  if (send.titles) toldTitles = list;
  if (send.state) toldState = text;
  callService('remoteTell', send).then((r) => { phoneNear = !!r.phone; }, () => { toldTitles = toldState = ''; });
}
setInterval(tellPhone, 1500);
function fromPhone(c) {
  if (c.type === 'paired') { phoneNear = true; toldState = ''; return toast('A phone is connected'); }
  if (!lib) return;
  wake();
  if (c.type === 'key') {
    if (c.key === 'home') { closeMenu(); if (playing) stopPlayer(); return kids.on && !lib.movies.length && !lib.shows.length ? undefined : goHome(); }
    if (c.key === 'toggle') return playing ? (nextUpOpen() ? playNext() : toggle()) : queue.length ? toggleMusic() : undefined;
    if (playing && !nextUpOpen() && (c.key === 'rewind' || c.key === 'forward')) return seek(c.key === 'rewind' ? -10 : 10);
    return void document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: PHONE_KEYS[c.key], bubbles: true, cancelable: true }));
  }
  if (c.type === 'text') {
    if (menuOpen()) return menuType && menuType.set ? menuType.set(c.text) : undefined;
    if (playing) stopPlayer();
    query = c.text.toLowerCase();
    const wanted = query;
    openSearch();
    query = wanted;
    drawResults();
    return focus($('results').querySelector('.f') || $('search').querySelector('.f'));
  }
  const v = [...lib.movies, ...lib.shows, ...lib.clips].find((x) => x.key === c.key), a = !kids.on && music && music.albums.find((x) => x.key === c.key);
  if (!v && !a) return;
  closeMenu();
  if (playing && (a || c.type === 'open')) stopPlayer();
  if (a) { if (c.type === 'open') return openAlbum(a); playMusic(a.tracks.map((t) => ({ ...t, album: a })), 0); return openNow(); }
  if (c.type === 'open' && v.kind !== 'clip') return openDetail(v);
  play(v.kind === 'show' ? upNext(v) : v);
}

// ---------- Start ----------
load();
if (remote.on) startRemote();
startDevMode();
if (!kids.on && profiles().length > 1) openMenu("Who's watching?", profiles().map((p) => [p.name, () => { if (p.id !== profileId) switchProfile(p.id); }, p.id === profileId]));
