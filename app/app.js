'use strict';
const $ = (id) => document.getElementById(id);
const el = (cls, text, tag = 'div') => { const e = document.createElement(tag); e.className = cls; if (text != null) e.textContent = text; return e; };
// These belong to one person. The first profile uses the plain names, as before there were profiles.
const PERSONAL = ['progress', 'audio', 'audioFor', 'subtitles', 'subtitlesFor', 'subStyle', 'repeat', 'favourites', 'playlists', 'recentSongs', 'dismissed', 'subShifts', 'watchLater', 'browseSort'];
let profileId = '';
try { profileId = JSON.parse(localStorage.getItem('profile')) || ''; } catch (e) { /* first profile */ }
const placeOf = (k) => (profileId && PERSONAL.includes(k) ? `p${profileId}:${k}` : k);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(placeOf(k))) || d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(placeOf(k), JSON.stringify(v)); } catch (e) { /* storage full */ } },
};
const KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 461, ESC: 27, PLAY: 415, PAUSE: 19, STOP: 413, REW: 412, FF: 417 };
let demo = false; // showing the sample films of window.DEMO (store version only)
let lib = null, allLib = null, screen = 'home', focused = null, returnFocus = null, openItem = null;

// ---------- Data ----------
const onTv = !!window.PalmServiceBridge;
document.documentElement.classList.toggle('tv', onTv);
function callService(method, payload) {
  if (!onTv) return fetch('/api/' + method, { method: 'POST', body: JSON.stringify(payload) }).then((r) => r.json());
  return new Promise((resolve, reject) => {
    const bridge = new PalmServiceBridge();
    const timer = setTimeout(() => reject(new Error('The TV service did not answer in time')), 60000);
    bridge.onservicecallback = (m) => { clearTimeout(timer); try { resolve(JSON.parse(m)); } catch (e) { reject(e); } };
    bridge.call(method.startsWith('luna:') ? method : 'luna://com.homecinema.nas.service/' + method, JSON.stringify(payload));
  });
}

// Artwork is remembered; titles TMDB did not know are tried again after a week.
let art = store.get('art', {}), artError = '';
const showOf = (v) => (v.kind === 'episode' ? lib.shows.find((s) => s.episodes.includes(v)) : v);
const artFor = (v) => v.art || (art[(showOf(v) || v).key] || {}).data || {};
const artItem = (v) => ({ key: v.key, kind: v.kind, title: v.title, year: v.year, duration: v.duration, tmdb: store.get('matches', {})[v.key], episodes: v.episodes && v.episodes.map((e) => ({ season: e.season })) });
async function loadArt(tries = 3) {
  // Entries without an id come from versions before cast and ratings.
  const items = [...allLib.movies, ...allLib.shows].filter((v) => { const a = art[v.key]; return !a || (a.data ? !a.data.id : Date.now() - a.at > 6048e5); }).map(artItem);
  if (!items.length) return;
  try {
    const r = await callService('artwork', { items });
    artError = r.error || r.errorText || '';
    for (const k of Object.keys(r.art || {})) art[k] = { data: r.art[k], at: Date.now() };
    store.set('art', art);
  } catch (e) { artError = e.message; }
  // A dropped connection can leave some titles out. Ask for those again, unless the key is the problem.
  if (tries > 1 && artError && !/key/i.test(artError)) setTimeout(() => loadArt(tries - 1), 10000);
  while (glides.size) await new Promise((ok) => setTimeout(ok, 200)); // do not redraw in the middle of a movement
  if (screen === 'home') goHome(focused && focused.dataset.key, focusedRow());
}
const progress = () => store.get('progress', {});
const resumeAt = (v) => { const p = progress()[v.key]; return p && !p.done ? p.t : 0; };
function saveProgress(v, t, d) {
  if (v.incomplete || !(d > 0) || t < 15) return;
  const all = progress();
  all[v.key] = { t, d, at: Date.now(), done: t / d > 0.95 };
  store.set('progress', all);
}
function nextEpisode(ep) {
  const show = lib.shows.find((s) => s.episodes.includes(ep));
  return show ? show.episodes.slice(show.episodes.indexOf(ep) + 1).find((e) => !e.incomplete) : null;
}
// Where to pick a show back up: the last watched episode, or the one after it.
function upNext(show) {
  const p = progress();
  const last = show.episodes.filter((e) => p[e.key]).sort((a, b) => p[b.key].at - p[a.key].at)[0];
  if (last) return p[last.key].done ? nextEpisode(last) || last : last;
  return show.episodes.find((e) => !e.incomplete) || show.episodes[0];
}
function continueWatching() {
  const p = progress();
  const at = (v) => p[v.key].at;
  const out = [...lib.movies, ...lib.clips].filter((v) => p[v.key] && !p[v.key].done).map((v) => ({ v, at: at(v) }));
  for (const s of lib.shows) {
    const seen = s.episodes.filter((e) => p[e.key]);
    const v = upNext(s);
    if (seen.length && !(p[v.key] && p[v.key].done)) out.push({ v, at: Math.max(...seen.map(at)) });
  }
  const gone = store.get('dismissed', {}); // removed by hand, until it is watched again
  return out.filter((x) => !(gone[showOf(x.v).key] >= x.at)).sort((a, b) => b.at - a.at).map((x) => x.v);
}
// Kept with the time it was added: watching it to the end after that takes it off the list, but a film seen before can be added again.
function watchLater() {
  const p = progress(), added = store.get('watchLater', {});
  const finished = (v) => { const parts = v.episodes || [v]; return isWatched(v) && Math.max(...parts.map((e) => p[e.key].at)) > added[v.key]; };
  return [...lib.movies, ...lib.shows].filter((v) => added[v.key] && !finished(v)).sort((a, b) => added[b.key] - added[a.key]);
}
function toggleWatchLater(v) {
  const on = !watchLater().includes(v), { [v.key]: old, ...rest } = store.get('watchLater', {});
  store.set('watchLater', on ? { ...rest, [v.key]: Date.now() } : rest);
  toast(on ? 'Added to Watch Later' : 'Removed from Watch Later');
}

// ---------- Drawing ----------
const hue = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 360;
const artOf = (v) => { const h = hue(v.show || v.title); return `radial-gradient(circle at 78% 18%, hsl(${(h + 45) % 360} 45% 38%), transparent 58%), linear-gradient(135deg, hsl(${h} 38% 25%), hsl(${(h + 25) % 360} 45% 10%))`; };
const layered = (url, v) => (url ? `url("${encodeURI(url)}") center / cover, ` : '') + artOf(v);
let backdropTimer = 0, backdropKey = '';
// Fades from one background to the next, once the new picture is ready to be drawn.
function paintBackdrop(css, url, soft) {
  clearTimeout(backdropTimer);
  const key = css + (soft ? ' soft' : '');
  if (key === backdropKey) return;
  backdropKey = key;
  let done = false;
  const show = () => {
    if (done || key !== backdropKey) return;
    done = true;
    const box = $('backdrop'), old = [...box.children], next = el('bg' + (soft ? ' soft' : ''));
    next.style.background = css || '#08090c';
    box.append(next);
    next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 800, easing: 'ease-in-out' }).onfinish = () => old.forEach((o) => o.remove());
  };
  if (!url) return show();
  const img = new Image();
  img.src = url;
  img.decode().then(show, show);
  setTimeout(show, 2500); // a slow picture should not keep the old one up
}
function setBackdrop(v) { // wait until the focus settles, so fast scrolling does not load every image
  clearTimeout(backdropTimer);
  backdropTimer = setTimeout(() => { const url = artFor(v).backdrop; paintBackdrop(layered(url, v), url && encodeURI(url)); }, 420);
}
const mins = (s) => { const m = Math.round(s / 60); return _(m >= 60 ? `${Math.floor(m / 60)} hr ${m % 60} min` : `${m} min`); };
const clock = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const epCode = (v) => `S${v.season} E${v.episode}`;
const seasonsOf = (s) => [...new Set(s.episodes.map((e) => e.season))];

function focusable(node, action) { node.classList.add('f'); node._go = action; return node; }
function card(v, caption, action, portrait) {
  const c = el('card' + (portrait ? ' portrait' : '')), a = el('art'), info = artFor(v);
  const picture = portrait ? info.poster : (v.kind === 'episode' && info.stills && info.stills[`${v.season}x${v.episode}`]) || info.backdrop;
  a.style.background = (picture && !portrait ? 'linear-gradient(transparent 35%, #000c), ' : '') + layered(picture, v);
  caption = portrait && picture ? v.title : _(caption); // the poster already shows the title
  if (!(portrait && picture)) a.append(el('', v.title, 'b'));
  if (v.quality && v.quality !== 'SD' && !(portrait && picture && v.quality !== '4K')) a.append(el('tag', v.quality + (v.hdr ? ' HDR' : '')));
  const p = progress()[v.key];
  if (p) { const b = el('bar'), i = el('', null, 'i'); i.style.width = (p.done ? 100 : (p.t / p.d) * 100) + '%'; b.append(i); a.append(b); }
  c.append(a, el('cap' + (v.incomplete ? ' warn' : ''), v.incomplete ? _('⚠ Incomplete file') : caption));
  c.dataset.key = v.key;
  c._item = v;
  return focusable(c, action);
}
function row(title, cards) {
  const r = el('row'), s = el('strip');
  if (title) r.append(el('', _(title), 'h2'));
  s.dataset.row = title || 'episodes';
  s.append(...cards);
  r.append(s);
  // Arrows for the pointer; the remote's arrow keys do not need them.
  const nudges = [-1, 1].map((dir) => { const n = el('nudge ' + (dir < 0 ? 'before' : 'after'), dir < 0 ? '‹' : '›'); n._nudge = () => glide(s, 'scrollLeft', s.scrollLeft + dir * 1300); return n; });
  const update = () => { nudges[0].hidden = s.scrollLeft < 5; nudges[1].hidden = s.scrollLeft + s.clientWidth > s.scrollWidth - 5; };
  s.addEventListener('scroll', update);
  r.addEventListener('mouseenter', update);
  nudges.forEach((n) => { n.hidden = true; });
  r.append(...nudges);
  return r;
}
function metaLine(v) {
  const m = el('meta');
  if (v.kind === 'show') m.append(el('', _(`${seasonsOf(v).length} seasons`), 'span'), el('', _(`${v.episodes.length} episodes`), 'span'));
  else {
    if (v.year) m.append(el('', v.year, 'span'));
    if (v.duration) m.append(el('', mins(v.duration), 'span'));
    if (v.quality) m.append(el('tag', v.quality, 'span'));
    if (v.hdr) m.append(el('tag', 'HDR', 'span'));
    if (v.incomplete) m.append(el('warn', _('⚠ This file is incomplete on the NAS'), 'span'));
  }
  const info = artFor(v);
  if (info.rating) m.append(el('', `★ ${info.rating}`, 'span'));
  if (info.genres && info.genres.length) m.append(el('', info.genres.slice(0, 3).map(genreName).join(', '), 'span'));
  return m;
}
function hero(v, buttons) {
  const h = el('hero'), b = el('buttons');
  b.dataset.row = 'hero';
  b.append(...buttons);
  h.append(el('', v.title, 'h1'), metaLine(v));
  if (artFor(v).overview) h.append(el('overview', artFor(v).overview, 'p'));
  h.append(b);
  return h;
}
const button = (label, action, id) => { const b = focusable(el('btn', _(label)), action); if (id) b.dataset.go = id; return b; };

function playButtons(v) {
  if (v.kind === 'show') { const e = upNext(v); return [button(`▶  ${resumeAt(e) ? 'Resume' : 'Play'} ${epCode(e)}`, () => play(e))]; }
  const t = resumeAt(v);
  return t ? [button(`▶  Resume from ${clock(t)}`, () => play(v)), button('Start over', () => play(v, 0))] : [button('▶  Play', () => play(v))];
}
function drawHome() {
  const home = $('home');
  const cont = continueWatching();
  const featured = lib.movies.find((m) => m.quality === '4K') || lib.movies[0] || lib.shows[0] || lib.clips[0];
  home.replaceChildren();
  if (!featured && kids.on) return showMessage('Nothing here yet', 'None of the allowed movies are on the NAS now.', leaveKids, 'Leave kids mode');
  if (!featured) return showMessage('No videos found', 'The NAS answered, but its video library is empty.', load);
  const top = el('top');
  top.dataset.row = 'top';
  top.append(button('Search', () => openSearch(), 'search'));
  if (!kids.on) top.append(button('Music', () => openMusic(), 'music'));
  top.append(button('Browse', () => openBrowse(), 'browse'));
  if (kids.on) top.append(button('Leave kids mode', leaveKids, 'kids'));
  else top.append(button(profiles().length > 1 ? profileName() : 'Profiles', () => openProfiles(), 'profiles'));
  if (!demo && !kids.on) top.append(button('Settings', () => openSettings(), 'settings'));
  if (demo) top.append(button('Leave demo', leaveDemo));
  home.append(top, hero(featured, [...playButtons(featured), button('Details', () => openDetail(featured)), ...(lib.movies.length > 1 ? [button('Surprise me', () => surpriseMe(), 'surprise')] : [])]));
  const caption = captionOf;
  const posters = [...lib.movies, ...lib.shows].some((v) => artFor(v).poster);
  if (cont.length) home.append(row('Continue Watching', cont.map((v) => card(v, caption(v), () => play(v)))));
  const later = watchLater();
  if (later.length) home.append(row('Watch Later', later.map((v) => card(v, v.kind === 'show' ? `${v.episodes.length} episodes` : caption(v), () => openDetail(v), posters))));
  const fresh = recentlyAdded();
  if (fresh.length) home.append(row('Recently Added', fresh.map((v) => card(v, v.kind === 'show' ? `${v.episodes.length} episodes` : caption(v), () => openDetail(v), posters))));
  if (lib.movies.length) home.append(row('Movies', lib.movies.map((v) => card(v, caption(v), () => openDetail(v), posters))));
  const groups = collections();
  if (groups.length) home.append(row('Collections', groups.map((c) => card(c, `${c.movies.length} movies`, () => openBrowse(c.key), posters))));
  if (lib.shows.length) home.append(row('TV Shows', lib.shows.map((v) => card(v, `${seasonsOf(v).length} seasons · ${v.episodes.length} episodes`, () => openDetail(v), posters))));
  if (lib.clips.length) home.append(row('Other Videos', lib.clips.map((v) => card(v, caption(v), () => play(v)))));
  home.append(el('credit', demo ? window.DEMO.credit : posters ? 'This product uses the TMDB API but is not endorsed or certified by TMDB.' : artError ? `Posters are off: ${artError}.` : ''));
  if (demo) home.append(el('notice', 'Demo with free sample films. Nothing here comes from your NAS.'));
  if (nasProblem) home.append(el('notice', _('Your NAS is busy or off. Showing the saved list.')));
  else if (devModeSoon()) home.append(el('notice', _(devModeOver() ? 'Developer Mode may have run out' : `Developer Mode ends around ${devModeDate()}`)));
  home._featured = featured;
}
// Newest first, by the day the NAS first saw the file, then by the file's own date.
function recentlyAdded() {
  const day = (v) => Math.floor((v.added || 0) / 86400);
  const all = [...lib.movies, ...lib.shows.map((s) => { const e = s.episodes.reduce((a, b) => (day(b) > day(a) ? b : a)); return { s, added: e.added, changed: e.changed }; })].filter((v) => v.added);
  if (all.length < 5) return []; // a short list needs no second copy
  return all.sort((a, b) => day(b) - day(a) || (b.changed || 0) - (a.changed || 0)).slice(0, 6).map((v) => v.s || v);
}
function drawDetail(v, season) {
  const d = $('detail');
  const laterLabel = () => (watchLater().includes(v) ? '✓  Watch Later' : 'Watch Later');
  const later = button(laterLabel(), () => { toggleWatchLater(v); later.textContent = _(laterLabel()); }, 'later');
  d.replaceChildren(hero(v, [...playButtons(v), ...(surprise === v ? [button('Another one', () => surpriseMe(), 'another')] : []), ...(demo ? [] : [later]), ...(demo || kids.on ? [] : [button('More', () => openMore(v), 'more')])]));
  glide(d, 'scrollTop', 0, true);
  if (v.kind !== 'show') return void d.append(...aboutRows(v));
  const tabs = el('seasons'), holder = el('');
  tabs.dataset.row = 'seasons';
  const select = (s) => {
    [...tabs.children].forEach((t) => t.classList.toggle('sel', t._season === s));
    tabs._last = [...tabs.children].find((t) => t._season === s);
    holder.replaceChildren(row('', v.episodes.filter((e) => e.season === s).map((e) => card(e, `Episode ${e.episode} · ${mins(e.duration)}`, () => play(e)))));
  };
  for (const s of seasonsOf(v)) {
    const t = focusable(el('season', _(`Season ${s}`)), () => select(s));
    t._season = s; t._onfocus = () => select(s);
    tabs.append(t);
  }
  d.append(tabs, holder, ...aboutRows(v));
  select(season || upNext(v).season);
}
function captionOf(v) { return v.kind === 'episode' ? `${v.show} · ${epCode(v)}` : [v.year, v.duration ? mins(v.duration) : ''].filter(Boolean).join(' · '); }
function showScreen(name) {
  screen = name;
  $('home').hidden = name !== 'home';
  $('detail').hidden = name !== 'detail';
  $('search').hidden = name !== 'search';
  $('browse').hidden = name !== 'browse';
  $('music').hidden = name !== 'music';
  $('album').hidden = name !== 'album';
  $('nowPlaying').hidden = name !== 'now';
  $('player').hidden = name !== 'player';
}
// Opening one film from another's page remembers the way back.
let detailTrail = [];
function openDetail(v) {
  if (screen === 'detail') detailTrail.push(openItem);
  else { detailTrail = []; surprise = null; returnFocus = focused && focused.dataset.key; detailFrom = screen; }
  showDetail(v);
}
function showDetail(v) {
  openItem = v;
  drawDetail(v);
  showScreen('detail');
  setBackdrop(v);
  focused = null;
  focus($('detail').querySelector('.f'));
}
// ---------- Search ----------
let query = '', detailFrom = 'home';
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function findVideos(text) {
  const q = plain(text), words = q.split(' ').filter(Boolean);
  if (!words.length) return { titles: [], episodes: [] };
  const rank = (v) => { const t = plain(v.title); return t.startsWith(q) ? 0 : (' ' + t).includes(' ' + words[0]) ? 1 : 2; };
  const sorted = (list) => list.map((v) => [rank(v), v]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  // The TMDB name is searched too, so "Live Free" finds "Die Hard 4".
  const titles = [...lib.movies, ...lib.shows, ...lib.clips].filter((v) => { const h = plain([v.title, v.year, artFor(v).match, ...(artFor(v).people || []).map((p) => p.name)].filter(Boolean).join(' ')); return words.every((w) => h.includes(w)); });
  const episodes = lib.shows.flatMap((s) => s.episodes).filter((e) => {
    const own = plain(`${e.title} s${e.season}e${e.episode} s${String(e.season).padStart(2, '0')}e${String(e.episode).padStart(2, '0')}`), all = plain(e.show) + ' ' + own;
    return words.every((w) => all.includes(w)) && words.some((w) => own.includes(w) && !plain(e.show).includes(w));
  });
  return { titles: sorted(titles), episodes: sorted(episodes).slice(0, 40) };
}
function openSearch(key) {
  const s = $('search');
  if (screen === 'home') query = '';
  const line = (name, keys) => {
    const r = el('keys');
    r.dataset.row = name;
    for (const [label, action] of keys) r.append(focusable(el('key' + (label.length > 1 ? ' wide' : ''), _(label)), action));
    return r;
  };
  const letter = (c) => [c, () => type(c)];
  s.replaceChildren(el('query'), line('keys', [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(letter)),
    line('keys', [...[...'0123456789'].map(letter), ['Space', () => type(' ')], ['Delete', () => type(null)], ['Clear', () => { query = ''; drawResults(); }]]), el(''));
  s.lastChild.id = 'results';
  glide(s, 'scrollTop', 0, true);
  paintBackdrop('');
  showScreen('search');
  drawResults();
  focus([...s.querySelectorAll('.card, .tile')].find((c) => key && c.dataset.key === key) || s.querySelector('.f'));
}
function type(c) {
  query = c === null ? query.slice(0, -1) : (query + c.toLowerCase()).replace(/^ +/, '').replace(/ {2,}/g, ' ').slice(0, 40);
  drawResults();
}
function drawResults() {
  const box = $('results'), line = $('search').querySelector('.query'), found = findVideos(query);
  line.textContent = query ? query.toUpperCase() + '|' : _(kids.on ? 'Search movies and shows' : 'Search movies, shows and music');
  line.classList.toggle('empty', !query);
  box.replaceChildren();
  const posters = found.titles.some((v) => artFor(v).poster);
  if (found.titles.length) box.append(row('Movies & Shows', found.titles.map((v) => card(v, v.kind === 'show' ? `${v.episodes.length} episodes` : captionOf(v), () => (v.kind === 'clip' ? play(v) : openDetail(v)), posters))));
  if (found.episodes.length) box.append(row('Episodes', found.episodes.map((v) => card(v, captionOf(v), () => play(v)))));
  if (!kids.on) box.append(...musicResults(query));
  if (plain(query) && !box.children.length) box.append(el('none', _(`Nothing on your NAS matches “${query.trim()}”.`)));
  if (focused && !focused.isConnected) focus($('search').querySelector('.f'));
}
function goHome(key, target = '[data-row="hero"] .f') {
  openItem = null;
  if (freshLib) { setLib(freshLib); freshLib = null; } // swapped only here, never while something is open or playing
  drawHome();
  showScreen('home');
  const same = [...$('home').querySelectorAll('.card')].filter((c) => c.dataset.key === key); // a title can be in several rows
  if (lib) focus(same.find((c) => c.closest('[data-row]').dataset.row === homeRow) || same[0] || $('home').querySelector(target) || $('home').querySelector('.f'));
}
function showMessage(title, detail, retry, label = 'Try again') {
  const m = $('message');
  m.replaceChildren(el('', _(title), 'h1'));
  if (detail) m.append(el('', _(detail), 'p'));
  if (retry) { const b = el('buttons'); b.dataset.row = 'message'; b.append(button(label, retry)); if (window.DEMO) b.append(button('Try the demo', startDemo)); m.append(b); focus(b.firstChild); }
}

// ---------- Smooth scrolling ----------
// The box jumps to its new place, and its visible parts are moved back and glide in like a soft spring.
// That movement runs on the graphics chip; scrolling step by step made the TV drop frames.
// A new key press starts from the current place and speed, so holding an arrow key is one long movement.
const glides = new Map();
const GLIDE_PULL = 10, GLIDE_MS = 900;
function glidePlace(g, s) { // where the spring is after s seconds, as distance from the target, and its speed
  const c = g.speed + GLIDE_PULL * g.off, fade = Math.exp(-GLIDE_PULL * s);
  return { off: (g.off + c * s) * fade, speed: (g.speed - GLIDE_PULL * c * s) * fade };
}
function glide(node, side, to, atOnce) {
  const down = side === 'scrollTop';
  to = Math.round(Math.max(0, Math.min(to, down ? node.scrollHeight - node.clientHeight : node.scrollWidth - node.clientWidth)));
  if (!CSS.supports('translate', '1px')) return node.scrollTo({ [down ? 'top' : 'left']: to, behavior: atOnce ? 'auto' : 'smooth' }); // older TVs
  const old = glides.get(node), from = node[side];
  if (old && !atOnce && old.to === to) return;
  const now = old ? glidePlace(old, (old.moves[0].currentTime || 0) / 1000) : { off: 0, speed: 0 };
  if (old) { glides.delete(node); old.moves.forEach((m) => m.cancel()); }
  node[side] = to;
  const g = { to, off: from + now.off - to, speed: now.speed, moves: [] };
  if (atOnce || Math.abs(g.off) < 1) return;
  const steps = [...Array(46).keys()].map((i) => { const p = i === 45 ? 0 : (-glidePlace(g, (i / 45) * (GLIDE_MS / 1000)).off).toFixed(2); return down ? `0 ${p}px` : `${p}px 0`; });
  const size = down ? 1080 : 1920, low = Math.min(to, to + g.off) - 200, high = Math.max(to, to + g.off) + size + 200;
  for (const c of node.children) {
    const a = down ? c.offsetTop : c.offsetLeft, b = a + (down ? c.offsetHeight : c.offsetWidth);
    if (b > low && a < high) g.moves.push(c.animate({ translate: steps }, { duration: GLIDE_MS }));
  }
  if (!g.moves.length) return;
  g.moves.forEach((m) => { m.startTime = document.timeline.currentTime; }); // no wait before the first frame
  glides.set(node, g);
  g.moves[0].onfinish = () => { if (glides.get(node) === g) glides.delete(node); };
}

// ---------- Focus ----------
let homeRow = '';
function focus(node, fromPointer) {
  if (!node || node === focused) return;
  if (menuOpen() && !$('menu').contains(node)) { menuReturn = node; return; } // the screen behind a menu was redrawn
  const before = focused;
  if (focused) focused.classList.remove('on');
  focused = node;
  node.classList.add('on');
  const strip = node.closest('[data-row]');
  if (strip) strip._last = node;
  if (node._onfocus) node._onfocus();
  if (menuOpen()) return fromPointer ? undefined : node.scrollIntoView({ block: 'nearest' });
  if (screen === 'home' && strip) homeRow = strip.dataset.row;
  if (screen === 'home' && lib) setBackdrop(node._item || $('home')._featured);
  if (screen === 'player') return fromPointer ? undefined : node.scrollIntoView({ block: 'nearest' });
  if (fromPointer) return; // do not move things under the pointer
  const page = node.closest('.screen');
  const atOnce = !before || !before.isConnected || before.closest('.screen') !== page; // a new screen opens in place
  if (strip && strip.classList.contains('strip')) glide(strip, 'scrollLeft', node.offsetLeft - strip.offsetLeft - 96, atOnce);
  if (page && strip) {
    let y = 0; // measured without any movement that is still running
    for (let n = strip; n && n !== page; n = n.offsetParent) y += n.offsetTop;
    glide(page, 'scrollTop', ['hero', 'top', 'keys', 'musictop', 'albumtop', 'filters'].includes(strip.dataset.row) ? 0 : y - (1080 - strip.offsetHeight) / 2, atOnce);
  }
}
function layer() {
  if (menuOpen()) return $('menu');
  if (screen === 'player') return nextUpOpen() ? $('nextUp') : $('tracks');
  return $('message').querySelector('.f') ? $('message') : $(screen === 'now' ? 'nowPlaying' : screen);
}
function move(code) {
  const rows = [...layer().querySelectorAll('[data-row]')];
  if (!focused || !focused.isConnected) return focus(layer().querySelector('.f'));
  const r = focused.closest('[data-row]');
  if (code === KEY.LEFT || code === KEY.RIGHT) {
    const side = code === KEY.LEFT ? 'previousElementSibling' : 'nextElementSibling';
    let next = focused[side];
    while (next && next.hidden) next = next[side];
    return next && next.classList.contains('f') ? focus(next) : undefined;
  }
  const target = rows[rows.indexOf(r) + (code === KEY.DOWN ? 1 : -1)];
  if (target && target.classList.contains('tiles') && r.classList.contains('tiles')) return focus(target.children[Math.min([...r.children].indexOf(focused), target.children.length - 1)]);
  if (target) focus(target._last && target._last.isConnected ? target._last : target.querySelector('.f'));
}

// ---------- Player ----------
const video = $('video');
let playing = null, loadTimer = 0, osdTimer = 0, seekTarget = null, seekTimer = 0, startAt = 0, lastSave = 0, beforePlayer = 'home', playerFocusKey = null;

function play(v, at) {
  if (screen !== 'player') { beforePlayer = screen; playerFocusKey = focused && focused.dataset.key; }
  stopMusic();
  closeNextUp();
  playing = v;
  startAt = at == null ? resumeAt(v) : at;
  lastSave = 0; seekTarget = null; clearTimeout(seekTimer);
  $('tracks').hidden = true; stylesOpen = false; $('playError').hidden = true; $('spinner').hidden = false;
  introStart = null; introSkipped = false; intro = introOf(v); drawIntro();
  $('osdTitle').textContent = v.kind === 'episode' ? `${v.show} · ${epCode(v)} · ${v.title}` : v.title;
  showScreen('player');
  if (!menuOpen()) focused = null;
  audioPending = true;
  if (speedOf !== showOf(v).key) { speed = 1; speedOf = showOf(v).key; }
  speedWaiting = speed !== 1;
  video.src = v.url;
  loadSubtitleTracks(v);
  watchLoading();
  start();
  showOsd();
}
// Missing data past a cut-off point never raises an error, so limit the wait.
function watchLoading() {
  clearTimeout(loadTimer);
  // Once the file has opened its format is fine, so a slow connection gets more time.
  if (playing) loadTimer = setTimeout(playFailed, playing.incomplete ? 8000 : video.readyState ? 90000 : 30000);
}
// play() is rejected when a newer load replaces it; real failures arrive as 'error'.
function start() { const p = video.play(); if (p) p.catch(() => {}); }
function stopPlayer() {
  if (playing) saveProgress(playing, video.currentTime, video.duration);
  playing = null;
  drawIntro();
  closeNextUp();
  setSubtitle(null);
  clearTimeout(seekTimer); clearTimeout(loadTimer);
  video.pause(); video.removeAttribute('src'); video.load();
  if (beforePlayer === 'detail' && openItem) {
    const season = playerFocusKey && openItem.kind === 'show' ? (openItem.episodes.find((e) => e.key === playerFocusKey) || {}).season : undefined;
    drawDetail(openItem, season);
    showScreen('detail');
    focus([...$('detail').querySelectorAll('.card')].find((c) => c.dataset.key === playerFocusKey) || $('detail').querySelector('.f'));
  } else if (beforePlayer === 'search') openSearch(playerFocusKey);
  else goHome(playerFocusKey);
}
// Buttons for the pointer. With the arrow keys, Up reaches them.
const playbar = $('playbar'), onBar = () => screen === 'player' && !!focused && playbar.contains(focused);
for (const [id, label, action] of [['pBack', '−10 s', () => seek(-10)], ['pPlay', '', () => toggle()], ['pForward', '+10 s', () => seek(10)], ['pStart', 'Start over', () => { clearTimeout(seekTimer); seekTarget = null; introSkipped = false; video.currentTime = 0; showOsd(); }], ['pStop', 'Stop', () => stopPlayer()], ['pSleep', 'Sleep timer', () => openSleep()], ['pSpeed', 'Speed', () => openSpeed()], ['pIntro', 'Intro', () => openIntro()], ['pTracks', 'Audio & subtitles', () => openTracks()]]) {
  const b = button(label, action);
  b.id = id;
  b._label = label;
  playbar.append(b);
}
function leaveBar() { if (onBar()) { focused.classList.remove('on'); focused = null; } }
function showOsd() {
  $('osd').classList.remove('off'); $('subs').classList.add('up');
  clearTimeout(osdTimer);
  osdTimer = setTimeout(() => { if (!video.paused) { $('osd').classList.add('off'); $('subs').classList.remove('up'); leaveBar(); } }, 4000);
}
function drawTime() {
  const d = video.duration || (playing && playing.duration) || 0, t = seekTarget == null ? video.currentTime : seekTarget;
  $('fill').style.width = d ? (t / d) * 100 + '%' : 0;
  $('now').textContent = clock(t);
  $('left').textContent = d ? '-' + clock(d - t) : '';
  $('hint').textContent = _(video.paused ? 'Paused' : audioCount() || subs.tracks.length ? '▲ Controls   ▼ Audio & subtitles' : '▲ Controls');
  $('pPlay').textContent = _(video.paused ? '▶  Play' : '❚❚  Pause');
  $('pSleep').textContent = _(sleepLabel());
  $('pSpeed').textContent = _(`Speed ${speed}×`);
  $('pTracks').hidden = !(audioCount() || subs.tracks.length);
  $('pIntro').hidden = !playing || playing.kind !== 'episode';
  drawIntro();
}
// Collect quick presses into one seek, so the NAS is not asked for every step.
function seek(delta) {
  const d = video.duration;
  if (!d) return;
  if (delta < 0) introSkipped = false;
  seekTarget = Math.min(d - 2, Math.max(0, (seekTarget == null ? video.currentTime : seekTarget) + delta));
  clearTimeout(seekTimer);
  seekTimer = setTimeout(() => { video.currentTime = seekTarget; seekTarget = null; }, 450);
  showOsd(); drawTime();
}
function toggle() { if (video.paused) start(); else video.pause(); showOsd(); }
const audioCount = () => (video.audioTracks ? video.audioTracks.length : 0);
function chooseAudio(track) { for (let i = 0; i < audioCount(); i++) video.audioTracks[i].enabled = video.audioTracks[i] === track; }
// Each movie or show keeps its own audio language. Others use the last one picked, if they have it.
function rememberAudio(language) {
  store.set('audio', language);
  store.set('audioFor', { ...store.get('audioFor', {}), [showOf(playing).key]: language });
}
let audioPending = false;
function applyAudioChoice() {
  if (!audioPending || !playing || !audioCount()) return;
  audioPending = false;
  const want = languageName(store.get('audioFor', {})[showOf(playing).key] || store.get('audio', ''));
  const tracks = [...Array(audioCount()).keys()].map((i) => video.audioTracks[i]);
  const match = want && tracks.find((t) => languageName(t.language) === want);
  if (match && !tracks.some((t) => t.enabled && languageName(t.language) === want)) chooseAudio(match);
}
['loadedmetadata', 'canplay', 'playing'].forEach((e) => video.addEventListener(e, applyAudioChoice));
function openTracks() {
  const box = $('tracks'), audio = [...Array(audioCount()).keys()].map((i) => video.audioTracks[i]);
  if (!audio.length && !subs.tracks.length) return showOsd();
  stylesOpen = false;
  box.replaceChildren();
  const add = (label, on, action) => { const r = el(''); r.dataset.row = 'opt'; r.append(focusable(el('opt' + (on ? ' sel' : ''), label), () => { action(); closeTracks(); })); box.append(r); };
  if (audio.length) {
    box.append(el('', _('Audio'), 'h3'));
    audio.forEach((t, i) => add([languageName(t.language, menuLanguage) || t.label || _(`Track ${i + 1}`), fileAudio.length === audio.length ? CODECS[fileAudio[i].codec] : ''].filter(Boolean).join(' · '), t.enabled, () => { rememberAudio(t.language); chooseAudio(t); }));
    if (audio.length === 1) box.append(el('note', _(fileAudio.length > 1 ? 'The other audio tracks in this file are not supported here' : 'This is the only audio track in this file'), 'p'));
  }
  if (subs.tracks.length) {
    box.append(el('', _('Subtitles'), 'h3'));
    const more = (label, action) => { const r = el(''); r.dataset.row = 'opt'; r.append(focusable(el('opt more', label), action)); box.append(r); };
    more(_(`Style: ${SUB_STYLES[subStyle.look]}, ${SUB_SIZES[subStyle.size]}`), () => openStyles());
    if (subs.on) more(_(`Timing: ${shiftLabel()}`), () => openTiming());
    add(_('Off'), !subs.on, () => { rememberSubtitle(null); setSubtitle(null); });
    subs.tracks.forEach((t) => add(subtitleLabel(t), t === subs.on, () => { rememberSubtitle({ language: t.language, name: t.name }); setSubtitle(t); }));
  }
  if (!subs.tracks.length) box.append(el('', _('Subtitles'), 'h3'), el('note', _('No subtitles found in this file'), 'p'));
  box.hidden = false;
  box.scrollTop = 0;
  drawSubtitles();
  focus(box.querySelector('.sel') || box.querySelector('.f'));
}

// ---------- Subtitle style ----------
const SUB_STYLES = { soft: 'Soft grey', dim: 'Dim grey', warm: 'Warm cream', yellow: 'Soft yellow', box: 'Grey on dark box', bright: 'Bright white' };
const SUB_SIZES = { small: 'Small', medium: 'Medium', large: 'Large', xlarge: 'Extra large' };
const SUB_DIM = { on: 'On', off: 'Off' };
const PICTURE_SCALE = { small: 0.75, medium: 1, large: 1.3, xlarge: 1.6 };
let movieHdr = false;
let subStyle = { look: 'soft', size: 'medium', hdrDim: 'on', ...store.get('subStyle', {}) }, stylesOpen = false;
function applyStyle() { for (const id of ['subs', 'nowPlaying']) { $(id).dataset.look = subStyle.look; $(id).dataset.size = subStyle.size; } $('subs').classList.toggle('hdr', movieHdr && subStyle.hdrDim === 'on'); }
applyStyle();
function openStyles(chosen) { // stays open, so each choice can be judged on the movie
  const box = $('tracks');
  stylesOpen = true;
  box.replaceChildren();
  const list = (title, field, names) => {
    box.append(el('', _(title), 'h3'));
    for (const id of Object.keys(names)) {
      const r = el(''), o = el('opt' + (subStyle[field] === id ? ' sel' : ''), _(names[id]));
      r.dataset.row = 'opt';
      o.dataset.id = id;
      r.append(focusable(o, () => { subStyle = { ...subStyle, [field]: id }; store.set('subStyle', subStyle); applyStyle(); drawnSubtitles = ''; openStyles(id); }));
      box.append(r);
    }
  };
  list('Subtitle style', 'look', SUB_STYLES);
  list('Size', 'size', SUB_SIZES);
  list(movieHdr ? 'Extra dimming in HDR (this movie is HDR)' : 'Extra dimming in HDR movies', 'hdrDim', SUB_DIM);
  box.hidden = false;
  drawSubtitles();
  focus(box.querySelector(chosen ? `[data-id="${chosen}"]` : '.sel'));
}

// ---------- Subtitle timing ----------
let subShift = 0; // seconds; above zero shows them later. Each file keeps its own.
const subTime = () => video.currentTime - subShift;
const shiftLabel = () => (subShift ? `${Math.abs(subShift)} s ${subShift > 0 ? 'later' : 'earlier'}` : 'as in the file');
function openTiming(chosen) { // stays open, so it can be matched to the speech
  const box = $('tracks');
  stylesOpen = 'timing';
  box.replaceChildren(el('', _('Subtitle timing'), 'h3'), el('note', _(shiftLabel()), 'p'));
  const change = (id, label, to) => {
    const r = el(''), o = focusable(el('opt', _(label)), () => {
      subShift = Math.max(-120, Math.min(120, to()));
      const { [playing.key]: old, ...rest } = store.get('subShifts', {});
      store.set('subShifts', subShift ? { ...rest, [playing.key]: subShift } : rest);
      openTiming(id);
    });
    r.dataset.row = 'opt'; o.dataset.id = id;
    r.append(o); box.append(r);
  };
  change('earlier', 'Show earlier', () => subShift - 0.25);
  change('later', 'Show later', () => subShift + 0.25);
  change('reset', 'Back to normal', () => 0);
  box.hidden = false;
  drawSubtitles();
  focus(box.querySelector(`[data-id="${chosen || 'later'}"]`));
}

// ---------- Subtitles ----------
const CODES = { ger: 'de', fre: 'fr', dut: 'nl', cze: 'cs', gre: 'el', chi: 'zh', rum: 'ro', slo: 'sk', per: 'fa', may: 'ms', ice: 'is', alb: 'sq', arm: 'hy', baq: 'eu', bur: 'my', geo: 'ka', mac: 'mk', tib: 'bo', wel: 'cy' };
function languageName(code, shown = 'en') {
  if (!code || code === 'und') return '';
  try { return new Intl.DisplayNames([shown], { type: 'language' }).of(CODES[code] || code); } catch (e) { return code; }
}
function subtitleLabel(t) {
  const language = languageName(t.language, menuLanguage), name = t.name.length > 32 ? '' : t.name; // long names are release tags
  if (!language || name.toLowerCase().startsWith(language.toLowerCase())) return name || language || `Track ${t.id}`;
  return name ? `${language} · ${name}` : language;
}
let subs = { tracks: [], on: null, lines: [], from: 0, to: 0, busy: false, retryAt: 0 };
// Like audio: each movie or show keeps its own choice (null is Off), others use the last one.
function rememberSubtitle(choice) {
  store.set('subtitles', choice);
  store.set('subtitlesFor', { ...store.get('subtitlesFor', {}), [showOf(playing).key]: choice });
}
const CODECS = { A_AAC: 'AAC', A_AC3: 'Dolby Digital', A_EAC3: 'Dolby Digital Plus', A_TRUEHD: 'Dolby TrueHD', A_DTS: 'DTS', A_OPUS: 'Opus' };
let fileAudio = [];
async function loadSubtitleTracks(v) {
  fileAudio = [];
  subShift = store.get('subShifts', {})[v.key] || 0;
  subs = { ...subs, tracks: [] };
  movieHdr = !!v.hdr;
  applyStyle();
  setSubtitle(null);
  if (v.demoLines) { subs.tracks = [{ id: 1, language: 'en', name: '' }]; setSubtitle(subs.tracks[0]); return; }
  if (!/matroska/.test(v.mime)) return;
  try {
    const r = await callService('subtitleTracks', { url: v.url });
    if (playing !== v || !r.returnValue) return;
    subs.tracks = r.tracks;
    fileAudio = r.audio;
    movieHdr = movieHdr || !!r.hdr;
    applyStyle();
    const own = store.get('subtitlesFor', {})[showOf(v).key];
    const last = own !== undefined ? own : store.get('subtitles', null);
    if (last) {
      const same = r.tracks.filter((t) => t.language === last.language);
      setSubtitle(same.find((t) => t.name === last.name) || same.find((t) => !t.forced) || null);
    }
    drawTime();
  } catch (e) { /* the movie still plays without subtitles */ }
}
function setSubtitle(t) { // a new object makes answers for the old choice easy to ignore
  subs = { tracks: subs.tracks, on: t, lines: [], from: 0, to: 0, busy: false, retryAt: 0 };
  drawSubtitles();
}
async function fetchSubtitles(from, to) {
  const s = subs;
  s.busy = true;
  try {
    const r = playing.demoLines ? { returnValue: true, lines: playing.demoLines } : await callService('subtitles', { url: playing.url, track: s.on.id, from, to });
    if (s !== subs) return;
    if (!r.returnValue) throw new Error(r.errorText);
    const have = new Set(s.lines.map((l) => l.id));
    s.lines.push(...r.lines.filter((l) => !have.has(l.id)));
    s.to = to;
  } catch (e) { s.retryAt = Date.now() + 5000; }
  s.busy = false;
}
function tickSubtitles() {
  if (!playing || !subs.on) return;
  const t = subTime(), span = subs.on.image ? 60 : 180;
  if (!subs.busy && !video.seeking && Date.now() > subs.retryAt) {
    if (t < subs.from || t > subs.to) { subs.lines = []; subs.from = Math.max(0, t - 5); subs.to = subs.from; fetchSubtitles(subs.from, t + span); }
    else if (t > subs.to - span / 2) { subs.lines = subs.lines.filter((l) => l.end > t - 30); subs.from = Math.max(subs.from, t - 30); fetchSubtitles(subs.to, subs.to + span); }
  }
  drawSubtitles();
}
let drawnSubtitles = '';
function drawSubtitles() {
  const t = subTime(), now = subs.on && playing ? subs.lines.filter((l) => l.start <= t && t < l.end).sort((a, b) => a.id - b.id) : [];
  const key = now.length ? subs.on.id + ':' + now.map((l) => l.id).join() : stylesOpen === true ? 'sample' : '';
  $('subs').classList.toggle('styling', !!stylesOpen);
  if (key === drawnSubtitles) return;
  drawnSubtitles = key;
  $('subs').replaceChildren();
  const words = now.length ? now.filter((l) => l.text).map((l) => l.text).join('\n') : stylesOpen === true ? _('Subtitles will look like this') : '';
  if (words) { const p = el('', null, 'p'); p.append(el('', words, 'span')); $('subs').append(p); }
  for (const l of now) if (l.picture) {
    const k = 1920 / l.picture.w, all = l.picture.images, pic = el('pic');
    // Grow or shrink around the middle of the text, keeping its bottom (or top) edge in place.
    const x1 = Math.min(...all.map((i) => i.x)) * k, x2 = Math.max(...all.map((i) => i.x + i.w)) * k, top = (1080 - l.picture.h * k) / 2;
    const y1 = Math.min(...all.map((i) => i.y)) * k + top, y2 = Math.max(...all.map((i) => i.y + i.h)) * k + top, middle = (x1 + x2) / 2;
    const room = (2 * Math.min(middle, 1920 - middle) - 60) / (x2 - x1), want = PICTURE_SCALE[subStyle.size] || 1;
    pic.style.transformOrigin = `${middle}px ${(y1 + y2) / 2 > 540 ? y2 : y1}px`;
    pic.style.transform = `scale(${want > 1 ? Math.max(1, Math.min(want, room)) : want})`;
    $('subs').append(pic);
    for (const i of all) {
    const img = new Image();
    img.src = 'data:image/png;base64,' + i.png;
    Object.assign(img.style, { left: i.x * k + 'px', top: i.y * k + (1080 - l.picture.h * k) / 2 + 'px', width: i.w * k + 'px', height: i.h * k + 'px' });
    pic.append(img);
    }
  }
}
setInterval(tickSubtitles, 100);
function closeTracks() { $('tracks').hidden = true; stylesOpen = false; drawSubtitles(); showOsd(); }

video.addEventListener('loadedmetadata', () => { if (startAt > 0 && startAt < video.duration - 5) video.currentTime = startAt; drawTime(); });
video.addEventListener('timeupdate', () => {
  drawTime();
  if (playing && Date.now() - lastSave > 5000) { lastSave = Date.now(); saveProgress(playing, video.currentTime, video.duration); }
});
['playing', 'seeked'].forEach((e) => video.addEventListener(e, () => { if (speedWaiting && !video.seeking && !video.paused) applySpeed(); }));
['waiting', 'seeking'].forEach((e) => video.addEventListener(e, () => { $('spinner').hidden = false; watchLoading(); }));
['playing', 'seeked', 'canplay'].forEach((e) => video.addEventListener(e, () => { $('spinner').hidden = true; }));
video.addEventListener('play', showOsd);
video.addEventListener('pause', () => { showOsd(); drawTime(); });
video.addEventListener('ended', () => {
  if (!playing) return;
  if (playing.incomplete) return playFailed(); // the player jumps to the end when the data runs out
  saveProgress(playing, video.duration, video.duration);
  if (sleepAtEnd) return sleepNow();
  const n = playing.kind === 'episode' && nextEpisode(playing);
  if (n) offerNext(n); else stopPlayer();
});
['canplay', 'playing', 'seeked'].forEach((e) => video.addEventListener(e, () => {
  clearTimeout(loadTimer);
  // PC browsers often lack HEVC and then play sound only.
  if (!onTv && playing && !video.videoWidth) { video.pause(); playFailed(); } else $('playError').hidden = true;
}));
video.addEventListener('error', playFailed);
function playFailed() {
  if (!playing) return;
  clearTimeout(loadTimer);
  $('spinner').hidden = true;
  $('playError').replaceChildren(el('', _("This video can't be played"), 'h1'), el('', playing.incomplete ? 'The file on the NAS is incomplete. Copy it to the NAS again.' : onTv ? 'The format may not be supported, or the NAS stopped responding.' : 'This PC browser probably lacks the video format (HEVC). Try this one on the TV.', 'p'), button('Go back', stopPlayer));
  $('playError').hidden = false;
  focus($('playError').querySelector('.f'), true);
}

// ---------- Input ----------
function back() {
  if (menuOpen()) return closeMenu();
  if (onBar() && $('tracks').hidden && $('playError').hidden) return leaveBar();
  if (screen === 'player') return $('tracks').hidden ? stopPlayer() : stylesOpen ? openTracks() : closeTracks();
  if (screen === 'detail') return detailTrail.length ? showDetail(detailTrail.pop()) : detailFrom === 'search' ? openSearch(returnFocus) : detailFrom === 'browse' ? openBrowse(browseFilter, returnFocus) : detailFrom === 'surprise' ? goHome(null, '[data-go=surprise]') : goHome(returnFocus);
  if (screen === 'browse') return goHome(null, '.top [data-go=browse]');
  if (screen === 'search') return goHome(null, '.top .f');
  if (screen === 'music') { if (musicView === 'singers') { musicView = 'albums'; return openMusic(null, 'view'); } return goHome(null, '.top [data-go=music]'); }
  if (screen === 'album') return albumFrom === 'search' ? openSearch(album.key) : openMusic(album.key);
  if (screen === 'now') return nowFrom === 'album' ? openAlbum(album, queue[at] && queue[at].url) : nowFrom === 'search' ? openSearch() : openMusic();
  const system = window.webOSSystem || window.PalmSystem;
  if (system && system.platformBack) system.platformBack();
  else window.close();
}
document.addEventListener('keydown', (e) => {
  document.body.classList.remove('pointer');
  const k = e.keyCode, arrow = k >= 37 && k <= 40;
  if (arrow || k === KEY.OK || k === KEY.BACK) e.preventDefault();
  if (k === KEY.BACK || k === KEY.ESC) return back();
  if (menuOpen()) {
    if (arrow) return move(k);
    if (k === KEY.OK) return !e.repeat && focused && focused.isConnected ? focused._go() : undefined;
    return typeInMenu(k);
  }
  if (screen === 'player' && $('tracks').hidden) {
    if (!$('playError').hidden) return k === KEY.OK ? stopPlayer() : undefined;
    if (nextUpOpen()) return k === KEY.LEFT || k === KEY.RIGHT ? move(k) : k === KEY.OK ? !e.repeat && focused && focused._go() : k === KEY.PLAY ? playNext() : k === KEY.STOP ? stopPlayer() : undefined;
    if (onBar()) {
      if (k === KEY.LEFT || k === KEY.RIGHT) {
        const side = k === KEY.LEFT ? 'previousElementSibling' : 'nextElementSibling';
        let next = focused[side];
        while (next && next.hidden) next = next[side];
        showOsd();
        return next ? focus(next, true) : undefined;
      }
      if (k === KEY.OK) return e.repeat ? undefined : focused._go();
      if (k === KEY.UP || k === KEY.DOWN) return leaveBar();
    }
    if (k === KEY.OK) return introShown() ? (e.repeat ? undefined : skipIntro()) : toggle();
    if (k === KEY.PLAY) return start();
    if (k === KEY.PAUSE) return video.pause();
    if (k === KEY.STOP) return stopPlayer();
    if (k === KEY.LEFT || k === KEY.REW) return seek(k === KEY.LEFT ? -10 : -60);
    if (k === KEY.RIGHT || k === KEY.FF) return seek(k === KEY.RIGHT ? 10 : 60);
    if (k === KEY.DOWN) return openTracks();
    if (k === KEY.UP) { showOsd(); return focus($('pPlay'), true); }
    return;
  }
  if (screen !== 'player' && musicKey(k)) return;
  if (arrow) return move(k);
  if (screen === 'search') { // remote number keys or a real keyboard
    if ((k >= 48 && k <= 57) || (k >= 65 && k <= 90) || k === 32) { e.preventDefault(); return type(String.fromCharCode(k)); }
    if (k === 8) { e.preventDefault(); return type(null); }
  }
  if (k === KEY.OK && !e.repeat && focused && focused.isConnected) focused._go();
});
document.addEventListener('mousemove', (e) => {
  document.body.classList.add('pointer');
  if (screen === 'player' && !nextUpOpen()) showOsd();
  const f = e.target.closest && e.target.closest('.f');
  if (f) focus(f, true); else leaveBar();
});
document.addEventListener('click', (e) => {
  const f = e.target.closest('.f'), n = e.target.closest('.nudge'), t = e.target.closest('#track');
  if (f) { focus(f, true); f._go(); } else if (e.target.closest('#skipIntro')) skipIntro();
  else if (menuOpen()) { if (!e.target.closest('.panel')) closeMenu(); } else if (n) n._nudge();
  else if (screen !== 'player' || !$('playError').hidden || nextUpOpen()) return;
  else if (!$('tracks').hidden) closeTracks();
  else if (t) { const r = t.getBoundingClientRect(); if (video.duration) seek(((e.clientX - r.left) / r.width) * video.duration - (seekTarget == null ? video.currentTime : seekTarget)); }
  else toggle();
});
document.addEventListener('wheel', (e) => { if (screen !== 'player' && !menuOpen()) glide(layer(), 'scrollTop', layer().scrollTop + e.deltaY); });
document.addEventListener('visibilitychange', () => { if (document.hidden && playing) { saveProgress(playing, video.currentTime, video.duration); video.pause(); } });

// ---------- Start ----------
// The last list is kept on the TV, so the home screen opens even when the NAS is busy.
// In kids mode the app sees only the allowed titles; allLib always holds everything.
function setLib(full) {
  allLib = full;
  const ok = (v) => kids.allow.includes(v.key);
  lib = full && kids.on ? { movies: full.movies.filter(ok), shows: full.shows.filter(ok), clips: [] } : full;
}
let freshLib = null, nasProblem = false, refreshing = false, refreshedAt = 0, retryTimer = 0;
function startDemo() {
  demo = true;
  clearTimeout(retryTimer);
  freshLib = null; nasProblem = false;
  setLib(window.DEMO.lib); music = window.DEMO.music;
  $('message').replaceChildren();
  goHome();
}
function leaveDemo() {
  stopMusic();
  demo = false; setLib(null); queue = [];
  setMusic(store.get('music', null));
  $('home').replaceChildren();
  paintBackdrop('');
  load();
}
async function refreshLibrary() {
  if (refreshing || demo) return;
  refreshing = true;
  clearTimeout(retryTimer);
  try {
    const r = await callService('library', { location: store.get('location', undefined) });
    if (!r.returnValue) throw new Error(r.errorText || 'Unknown error');
    if (demo) { refreshing = false; return; }
    const next = { movies: r.movies, shows: r.shows, clips: r.clips };
    // Right after a restart the NAS can report an empty library; do not lose the saved one.
    if (lib && !next.movies.length && !next.shows.length && !next.clips.length) throw new Error('The NAS reports no videos');
    store.set('location', r.location);
    const changed = !lib || JSON.stringify(next) !== JSON.stringify({ movies: allLib.movies, shows: allLib.shows, clips: allLib.clips });
    freshLib = changed ? next : null;
    if (changed) store.set('library', next);
    const redraw = changed || nasProblem;
    nasProblem = false;
    refreshedAt = Date.now();
    if (!lib || (screen === 'home' && redraw)) { $('message').replaceChildren(); goHome(focused && focused.dataset.key, focusedRow()); }
    loadArt();
    loadMusic();
  } catch (e) {
    if (demo) { refreshing = false; return; }
    if (!lib) showMessage("Can't reach your NAS", `${e.message}. Check that it is on and on the same network as the TV.`, load);
    else {
      retryTimer = setTimeout(refreshLibrary, 30000);
      if (!nasProblem) { nasProblem = true; if (screen === 'home') goHome(focused && focused.dataset.key, focusedRow()); }
    }
  }
  refreshing = false;
}
const focusedRow = () => { const r = focused && focused.isConnected && focused.closest('[data-row]'); return r && r.dataset.row === 'top' ? `.top .f:nth-child(${[...r.children].indexOf(focused) + 1})` : undefined; };
function load() {
  const saved = store.get('library', null);
  if (saved && !lib) { setLib(saved); goHome(); } else if (!lib) showMessage('Home Cinema', 'Connecting to your NAS…');
  refreshLibrary();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && lib && Date.now() - refreshedAt > 300000) refreshLibrary(); });
