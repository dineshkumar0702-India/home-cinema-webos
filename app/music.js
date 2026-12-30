'use strict';
// ---------- Music library ----------
let music = null, musicText = '', musicView = 'albums', musicError = '', musicBusy = false, album = null, albumFrom = 'music', nowFrom = 'music';
// Names given on the TV replace the ones in the files. The files are not changed.
function nameAlbums() {
  const names = store.get('albumNames', {});
  for (const a of music ? music.albums : []) { a.fileName = a.fileName || a.title; a.title = names[a.key] || a.fileName; }
}
function setMusic(list) { musicText = JSON.stringify(list); music = list; nameAlbums(); }
setMusic(store.get('music', null));
async function loadMusic() {
  if (musicBusy) return;
  musicBusy = true;
  try {
    const r = await callService('music', { location: store.get('location', undefined) });
    if (demo) { musicBusy = false; return; }
    if (!r.returnValue) throw new Error(r.errorText);
    const next = { albums: r.albums, recordings: r.recordings };
    musicError = '';
    if ((next.albums.length || !music) && JSON.stringify(next) !== musicText) {
      store.set('music', next);
      setMusic(next);
      if (screen === 'music') openMusic(focused && focused.dataset.key);
    }
  } catch (e) { musicError = e.message; if (screen === 'music' && !music) openMusic(); }
  musicBusy = false;
}

// Covers sit inside the song files. Small copies are kept on the TV.
const covers = new Map();
const coverDb = new Promise((ok) => {
  try {
    const q = indexedDB.open('covers', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('covers');
    q.onsuccess = () => ok(q.result);
    q.onerror = () => ok(null);
  } catch (e) { ok(null); }
});
const dbDo = async (mode, action) => {
  const db = await coverDb;
  return db ? new Promise((ok) => { const q = action(db.transaction('covers', mode).objectStore('covers')); q.onsuccess = () => ok(q.result); q.onerror = () => ok(undefined); }) : undefined;
};
async function shrink(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas'), side = Math.min(img.naturalWidth, img.naturalHeight);
  c.width = c.height = 480;
  c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 480, 480);
  return c.toDataURL('image/jpeg', 0.82);
}
let coverSlots = 2;
const coverQueue = [];
function coverOf(a) { // resolves to an image address, or '' when the album has none
  if (a.list) return a.tracks.length ? coverOf(a.tracks[0].album) : Promise.resolve('');
  if (a.demo) return Promise.resolve('');
  if (!covers.has(a.key)) {
    covers.set(a.key, (async () => {
      const saved = await dbDo('readonly', (s) => s.get(a.key));
      if (saved !== undefined) return saved;
      if (!coverSlots) await new Promise((ok) => coverQueue.push(ok)); else coverSlots--;
      try {
        const r = await callService('cover', { urls: a.tracks.slice(0, 3).map((t) => t.url) });
        if (!r.returnValue) throw new Error(r.errorText);
        const small = r.data ? await shrink(`data:${r.mime};base64,${r.data}`).catch(() => '') : '';
        dbDo('readwrite', (s) => s.put(small, a.key));
        return small;
      } catch (e) { covers.delete(a.key); return ''; } finally { if (coverQueue.length) coverQueue.shift()(); else coverSlots++; }
    })());
  }
  return covers.get(a.key);
}
async function paintCover(node, a) {
  node.style.background = artOf(a);
  const src = await coverOf(a);
  if (src) { node.style.background = `url("${src}") center / cover`; node.classList.add('has'); }
}
const coverWatcher = new IntersectionObserver((seen) => {
  for (const s of seen) if (s.isIntersecting) { coverWatcher.unobserve(s.target); paintCover(s.target, s.target._album); }
}, { rootMargin: '500px' });

function tile(a, caption, action) {
  const c = el('tile'), pic = el('cover');
  pic._album = a;
  pic.style.background = artOf(a);
  pic.append(el('', _title(a), 'b'));
  coverWatcher.observe(pic);
  c.append(pic, el('cap', _title(a)), el('sub', _(caption)));
  c.dataset.key = a.key;
  return focusable(c, action);
}
const _title = (a) => (a.list && !a.playlist && a.list !== 'singer' ? _(a.title) : a.title); // Favourites and Recently Played
const albumCaption = (a) => [a.artist, a.year].filter(Boolean).join(' · ') || songs(a.tracks.length);
const songs = (n) => `${n} ${n === 1 ? 'song' : 'songs'}`;

// ---------- Music screens ----------
function openMusic(key, go) {
  if (screen === 'home') musicView = 'albums';
  const m = $('music');
  m.replaceChildren();
  paintBackdrop('');
  showScreen('music');
  const total = music ? music.albums.reduce((n, a) => n + a.tracks.length, 0) : 0;
  const head = el('musichead');
  head.append(el('', _(musicView === 'singers' ? 'Singers' : 'Music'), 'h1'), el('meta', _(music ? `${music.albums.length} albums · ${songs(total)}` : musicError ? `Can't load your music: ${musicError}` : 'Loading your music…')));
  const b = el('buttons');
  b.dataset.row = 'musictop';
  if (total) b.append(button('Shuffle all', () => { playMusic(music.albums.flatMap((a) => a.tracks.map((t) => ({ ...t, album: a }))), 0, true); openNow(); }));
  if (total) b.append(button(musicView === 'singers' ? 'Albums' : 'Singers', () => { musicView = musicView === 'singers' ? 'albums' : 'singers'; openMusic(null, 'view'); }, 'view'));
  if (queue.length) b.append(button('Now playing', () => openNow()));
  if (!music) b.append(button(musicError ? 'Try again' : 'Back', () => { if (musicError) { musicError = ''; loadMusic(); openMusic(); } else back(); }));
  head.append(b);
  m.append(head);
  if (music) {
    const block = (title, list) => {
      m.append(el('grouphead', _(title), 'h2'));
      for (let i = 0; i < list.length; i += 7) {
        const r = el('tiles');
        r.dataset.row = 'tiles';
        r.append(...list.slice(i, i + 7).map((a) => tile(a, albumCaption(a), () => openAlbum(a))));
        m.append(r);
      }
    };
    if (musicView === 'singers') {
      const all = singers(), top = all.filter((s) => s.tracks.length > 2).sort((x, y) => y.tracks.length - x.tracks.length).slice(0, 14);
      if (top.length) block('Most Songs', top);
      block('A to Z', all);
    } else {
    const mine = myLists();
    if (mine.length) block('Your Music', mine);
    const count = (l) => music.albums.filter((a) => a.language === l).length;
    const groups = [...new Set(music.albums.map((a) => a.language))].sort((x, y) => (x === 'More Music') - (y === 'More Music') || count(y) - count(x));
    for (const g of groups) block(g, music.albums.filter((a) => a.language === g));
    }
  }
  glide(m, 'scrollTop', 0, true);
  focused = null;
  focus([...m.querySelectorAll('.tile')].find((c) => key && c.dataset.key === key) || m.querySelector(go ? `[data-go=${go}]` : '.f') || m.querySelector('.f'));
}
function openAlbum(a, track) {
  if (screen !== 'album' && screen !== 'now') albumFrom = screen;
  if (a.list) a = myLists().find((x) => x.key === a.key) || a; // songs may have been added since
  album = a;
  const d = $('album'), head = el('albumhead'), pic = el('cover big'), info = el('info'), b = el('buttons');
  paintCover(pic, a);
  pic.append(el('', _title(a), 'b'));
  b.dataset.row = 'albumtop';
  const list = a.tracks.map((t) => ({ ...t, album: t.album || a }));
  if (list.length) b.append(button('▶  Play', () => { playMusic(list, 0); openNow(); }), button('Shuffle', () => { playMusic(list, 0, true); openNow(); }));
  if (a.playlist) b.append(button('Rename', () => renamePlaylist(a)), button('Delete', () => deletePlaylist(a)));
  else if (!a.list && !a.demo) b.append(button('Rename', () => renameAlbum(a)));
  if (!list.length) a = { ...a, artist: _('Add songs from the Now playing screen') };
  info.append(el('', _title(a), 'h1'), el('meta', [a.artist, a.year, _(songs(a.tracks.length)), mins(a.tracks.reduce((n, t) => n + (t.duration || 0), 0))].filter(Boolean).join(' · ')), b);
  head.append(pic, info);
  d.replaceChildren(head, ...list.map((t, i) => {
    const r = el('trackrow'), line = el('song');
    r.dataset.row = 'song';
    line.append(el('no', i + 1), el('name', t.title), el('who', t.artist), el('time', t.duration ? clock(t.duration) : ''));
    line._url = t.url;
    r.append(focusable(line, () => { playMusic(list, i); openNow(); }));
    return r;
  }));
  paintBackdrop('');
  showScreen('album');
  glide(d, 'scrollTop', 0, true);
  markSong();
  focused = null;
  focus([...d.querySelectorAll('.song')].find((x) => track && x._url === track) || d.querySelector('.f'));
}
function markSong() { for (const s of document.querySelectorAll('.song')) s.classList.toggle('playing', !!queue[at] && s._url === queue[at].url); }

// ---------- Music player ----------
const audio = new Audio();
let queue = [], at = 0, repeat = store.get('repeat', false), failures = 0, idleTimer = 0, driftTimer = 0;
function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function playMusic(list, index, shuffle) { queue = shuffle ? shuffled(list) : list; failures = 0; startSong(index); }
function startSong(i) {
  at = i;
  audio.src = queue[at].url;
  resumeMusic();
  drawNow();
  markSong();
}
function resumeMusic() {
  if (!audio.getAttribute('src') && queue[at]) audio.src = queue[at].url;
  const p = audio.play();
  if (p) p.catch(() => {});
}
function stopMusic() { // also frees the TV's single media player for a movie
  if (!audio.getAttribute('src')) return;
  audio.pause(); audio.removeAttribute('src'); audio.load();
}
function skip(step) {
  if (!queue.length) return;
  if (step < 0 && audio.currentTime > 5) { audio.currentTime = 0; return; }
  const n = at + step;
  if (n >= 0 && n < queue.length) startSong(n);
  else if (repeat) startSong((n + queue.length) % queue.length);
  else if (step > 0) { stopMusic(); drawNow(); }
}
const toggleMusic = () => { if (audio.paused) resumeMusic(); else audio.pause(); };
// The three main buttons are drawn, so they need no words.
const ICONS = { Previous: 'M6 5h3v14H6zM20 5v14L9.5 12z', Next: 'M15 5h3v14h-3zM4 5v14l10.5-7z', Play: 'M7 4v16l13-8z', Pause: 'M6 4h4.5v16H6zM13.5 4H18v16h-4.5z' };
function setIcon(node, name) {
  if (node._icon !== name) node.innerHTML = `<svg viewBox="0 0 24 24"><path d="${ICONS[name]}"/></svg>`;
  node._icon = name;
  node.setAttribute('aria-label', _(name));
}
// Everything that is not needed for every song.
function openSongMenu() {
  const t = queue[at], reading = $('nowPlaying').classList.contains('reading');
  if (!t) return;
  openMenu(t.title, [
    ...(reading ? [['Lyrics style', () => openLyricsStyle()], ...(lyricsId ? [['Wrong lyrics', () => wrongLyrics()]] : [])] : []),
    [isFavourite(t) ? 'Remove from favourites' : 'Add to favourites', () => toggleFavourite(t)],
    ['Add to playlist', () => openPlaylists(t)],
    [repeat ? 'Repeat on' : 'Repeat off', () => { repeat = !repeat; store.set('repeat', repeat); drawNow(); toast(repeat ? 'Repeat on' : 'Repeat off'); }],
    [sleepLabel(), () => openSleep()],
    ['Album', () => openAlbum(t.album, t.url)],
  ]);
}
// What is switched on stays visible, now that its button is in the menu.
const songState = () => [`Song ${at + 1} of ${queue.length}`, repeat && 'Repeat on', (sleepAt || sleepAtEnd) && sleepLabel()].filter(Boolean).join(' · ');
function openNow() {
  if (screen !== 'now') nowFrom = screen;
  const n = $('nowPlaying'), pic = el('cover huge'), info = el('info'), c = el('controls'), line = el('line');
  c.dataset.row = 'controls';
  const control = (id, label, action) => { const x = focusable(el('btn', _(label)), action); x.id = id; return x; };
  const round = (id, name, action) => { const x = control(id, '', action); x.classList.add('round'); setIcon(x, name); return x; };
  c.append(round('mPrev', 'Previous', () => skip(-1)), round('mPlay', 'Play', toggleMusic), round('mNext', 'Next', () => skip(1)),
    control('mLyrics', 'Lyrics', () => pressLyrics()), control('mMore', 'More', () => openSongMenu()));
  line.append(el(''));
  info.append(el('count'), el('', '', 'h1'), el('meta'), line, el('times'), c);
  const stage = el('stage');
  stage.append(pic, el('words'), info);
  n.replaceChildren(stage);
  showScreen('now');
  drawNow();
  focused = null;
  focus($('mPlay'));
  wake();
}
function drawNow() {
  const n = $('nowPlaying'), t = queue[at];
  if (screen !== 'now' || !t || !n.firstChild) return;
  n.querySelector('.count').textContent = _(songState());
  n.querySelector('h1').textContent = t.title;
  n.querySelector('.meta').textContent = [t.artist, t.album.title].filter(Boolean).join(' · ');
  setIcon($('mPlay'), audio.paused ? 'Play' : 'Pause');
  const pic = n.querySelector('.cover');
  if (pic.dataset.key !== t.album.key) {
    const next = el('cover huge');
    next.dataset.key = t.album.key;
    next.append(el('', t.album.title, 'b'));
    pic.replaceWith(next);
    paintCover(next, t.album);
    coverOf(t.album).then((src) => { if (screen === 'now' && queue[at] && queue[at].album === t.album) paintBackdrop(src ? `url("${src}") center / cover` : artOf(t.album), src, true); });
  }
  loadLyrics(t);
  drawSongTime();
}
function drawSongTime() {
  if (screen !== 'now' || !queue[at] || !$('nowPlaying').firstChild) return;
  const d = isFinite(audio.duration) && audio.duration ? audio.duration : queue[at].duration || 0;
  $('nowPlaying').querySelector('.line div').style.width = d ? Math.min(100, (audio.currentTime / d) * 100) + '%' : 0;
  $('nowPlaying').querySelector('.times').textContent = `${clock(audio.currentTime)}${d ? ' / ' + clock(d) : ''}`;
  followLyrics(d);
}
// A still picture can mark an OLED screen: dim it when untouched, and keep it moving.
function wake() {
  clearTimeout(idleTimer); clearInterval(driftTimer);
  document.body.classList.remove('idle');
  const stage = $('nowPlaying').firstChild;
  if (stage) stage.style.transform = '';
  if (screen !== 'now') return;
  idleTimer = setTimeout(() => {
    document.body.classList.add('idle');
    const drift = () => { const s = $('nowPlaying').firstChild; if (s) s.style.transform = `translate(${Math.round(Math.random() * 160 - 80)}px, ${Math.round(Math.random() * 160 - 80)}px)`; };
    drift();
    driftTimer = setInterval(drift, 45000);
  }, 60000);
}
audio.addEventListener('timeupdate', drawSongTime);
audio.addEventListener('playing', () => { failures = 0; if (queue[at]) rememberSong(queue[at]); });
['play', 'pause', 'loadedmetadata'].forEach((e) => audio.addEventListener(e, drawNow));
audio.addEventListener('ended', () => (sleepAtEnd ? sleepNow() : skip(1)));
audio.addEventListener('error', () => { if (audio.getAttribute('src') && ++failures <= 3) skip(1); else { stopMusic(); drawNow(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) audio.pause(); });
['keydown', 'mousemove', 'click'].forEach((e) => document.addEventListener(e, wake, true));
function musicKey(k) { // media buttons on the remote, anywhere outside the video player
  if (!queue.length || ![KEY.PLAY, KEY.PAUSE, KEY.STOP, KEY.REW, KEY.FF].includes(k)) return false;
  if (k === KEY.PLAY) resumeMusic();
  else if (k === KEY.PAUSE) audio.pause();
  else if (k === KEY.STOP) { stopMusic(); drawNow(); }
  else if (audio.duration) audio.currentTime = Math.max(0, Math.min(audio.duration - 1, audio.currentTime + (k === KEY.FF ? 10 : -10)));
  return true;
}

// ---------- Music in search ----------
function findMusic(text) {
  const words = plain(text).split(' ').filter(Boolean);
  if (!music || !words.length) return { albums: [], songs: [] };
  const all = (s) => words.every((w) => s.includes(w));
  return {
    albums: music.albums.filter((a) => all(plain(`${a.title} ${a.artist} ${a.year || ''}`))).slice(0, 30),
    songs: music.albums.flatMap((a) => a.tracks.filter((t) => { const own = plain(`${t.title} ${t.artist}`); return all(own + ' ' + plain(a.title)) && words.some((w) => own.includes(w)); }).map((t) => ({ t, a }))).slice(0, 30),
  };
}
function musicResults(text) {
  const found = findMusic(text), out = [];
  const line = (title, tiles) => { const r = row(title, tiles); r.querySelector('.strip').classList.add('tilestrip'); return r; };
  if (found.albums.length) out.push(line('Albums', found.albums.map((a) => tile(a, albumCaption(a), () => openAlbum(a)))));
  if (found.songs.length) out.push(line('Songs', found.songs.map(({ t, a }) => {
    const c = tile(a, a.title, () => { const list = a.tracks.map((x) => ({ ...x, album: a })); playMusic(list, a.tracks.indexOf(t)); openNow(); });
    c.querySelector('.cap').textContent = t.title;
    c.dataset.key = 'song|' + t.url;
    return c;
  })));
  return out;
}
