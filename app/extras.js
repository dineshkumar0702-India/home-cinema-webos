'use strict';
// ---------- Menus over any screen ----------
let menuReturn = null, menuType = null, menuDone = null;
function menuOpen() { return !$('menu').hidden; }
function showPanel(children, target) {
  if (!menuOpen()) menuReturn = focused;
  const p = el('panel');
  p.append(...children);
  $('menu').replaceChildren(p);
  $('menu').hidden = false;
  if (focused) focused.classList.remove('on');
  focused = null;
  focus(p.querySelector(target) || p.querySelector('.f'));
}
// rows: [label, action, selected]. The menu closes before the action runs.
function openMenu(title, rows, note) {
  menuType = null;
  showPanel([el('', _(title), 'h2'), ...(note ? [el('note', _(note), 'p')] : []), ...rows.map(([label, action, selected, picture]) => {
    const r = el(''), o = el('opt' + (selected ? ' sel' : '') + (picture !== undefined ? ' pictured' : ''), _(label));
    r.dataset.row = 'opt';
    if (picture !== undefined) { const p = el('thumb'); if (picture) p.style.backgroundImage = `url("${encodeURI(picture)}")`; o.prepend(p); }
    r.append(focusable(o, () => { closeMenu(); action(); }));
    return r;
  })], '.sel');
}
function closeMenu() {
  if (!menuOpen()) return;
  $('menu').hidden = true; // its content stays for the fade out
  menuType = null;
  const to = menuReturn && menuReturn.isConnected ? menuReturn : layer().querySelector('.f');
  menuReturn = null; focused = null;
  const done = menuDone;
  menuDone = null;
  if (screen === 'player') showOsd();
  if (to && (screen !== 'player' || playbar.contains(to))) focus(to, true);
  if (done) done();
}
const askSure = (title, note, yes, action) => openMenu(title, [['Cancel', () => {}, true], [yes, action]], note);
function askText(title, start, done, hint = 'Type a name') {
  let text = start;
  const shown = el('query');
  const draw = () => { shown.textContent = text ? text + '|' : _(hint); shown.classList.toggle('empty', !text); };
  const add = (c) => { text = (text + (!text || text.endsWith(' ') ? c.toUpperCase() : c.toLowerCase())).replace(/^ +/, '').replace(/ {2,}/g, ' ').slice(0, 40); draw(); };
  const cut = () => { text = text.slice(0, -1); draw(); };
  const finish = () => { const t = text.trim(); if (t) { closeMenu(); done(t); } };
  const line = (keys) => { const r = el('keys'); r.dataset.row = 'keys'; for (const [label, action] of keys) r.append(focusable(el('key' + (label.length > 1 ? ' wide' : ''), _(label)), action)); return r; };
  const letter = (c) => [c, () => add(c)];
  showPanel([el('', _(title), 'h2'), shown, line([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(letter)),
    line([...[...'0123456789'].map(letter), ['Space', () => add(' ')], ['Delete', cut], ['Save', finish], ['Cancel', closeMenu]])]);
  menuType = { add, cut, set: (s) => { text = s; draw(); } };
  draw();
}
function typeInMenu(k) { // number keys on the remote, or a keyboard
  if (!menuType) return;
  if ((k >= 48 && k <= 57) || (k >= 65 && k <= 90) || k === 32) menuType.add(String.fromCharCode(k));
  else if (k === 8) menuType.cut();
}
let toastTimer = 0;
function toast(text) {
  $('toast').textContent = _(text);
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}

// ---------- Profiles ----------
function profiles() { return store.get('profiles', [{ id: '', name: 'Main' }]); }
function profileName() { return (profiles().find((p) => p.id === profileId) || profiles()[0]).name; }
function switchProfile(id) {
  stopMusic();
  queue = []; at = 0;
  setSleep(0);
  profileId = id;
  store.set('profile', id);
  subStyle = { look: 'soft', size: 'medium', hdrDim: 'on', ...store.get('subStyle', {}) };
  repeat = store.get('repeat', false);
  applyStyle();
  if (lib) goHome();
}
function addProfile() {
  askText('Name of the new person', '', (name) => {
    const id = Date.now().toString(36);
    store.set('profiles', [...profiles(), { id, name }]);
    switchProfile(id);
    toast(`Welcome, ${name}`);
  });
}
function removeProfile() {
  const id = profileId, name = profileName();
  askSure(`Remove ${name}?`, `This deletes ${name}'s watch history, favourites, playlists and settings. Your files on the NAS are not touched.`, `Remove ${name}`, () => {
    for (const k of PERSONAL) localStorage.removeItem(`p${id}:${k}`);
    store.set('profiles', profiles().filter((p) => p.id !== id));
    switchProfile('');
  });
}
function openProfiles() {
  const list = profiles();
  openMenu('Profiles', [...list.map((p) => [p.name, () => { if (p.id !== profileId) switchProfile(p.id); }, p.id === profileId]),
    ...(list.length < 6 ? [['Add a person', addProfile]] : []),
    [`Rename ${profileName()}`, () => askText('New name', profileName(), (name) => { store.set('profiles', profiles().map((p) => (p.id === profileId ? { ...p, name } : p))); if (screen === 'home' && lib) goHome(null, '.top [data-go=profiles]'); })],
    ...(profileId ? [[`Remove ${profileName()}`, removeProfile]] : [])],
  'Everyone has their own watch history, languages, subtitle style, favourites and playlists.');
}

// ---------- Sleep timer ----------
let sleepAt = 0, sleepAtEnd = false, sleepWarned = false;
function setSleep(minutes, atEnd = false) {
  sleepAt = minutes ? Date.now() + minutes * 60000 : 0;
  sleepAtEnd = atEnd;
  sleepWarned = false;
  if (screen === 'player') drawTime();
  drawNow();
}
function sleepLabel() { return sleepAtEnd ? 'Sleep at the end' : sleepAt ? `Sleep in ${Math.max(1, Math.ceil((sleepAt - Date.now()) / 60000))} min` : 'Sleep timer'; }
function openSleep() {
  const what = playing ? { episode: 'episode', clip: 'video' }[playing.kind] || 'movie' : 'song';
  const choose = (m) => () => { setSleep(m); toast(`Stopping in ${m} minutes`); };
  openMenu('Sleep timer', [['Off', () => setSleep(0), !sleepAt && !sleepAtEnd], ['30 minutes', choose(30)], ['60 minutes', choose(60)], ['90 minutes', choose(90)],
    [`At the end of this ${what}`, () => { setSleep(0, true); toast(`Stopping at the end of this ${what}`); }, sleepAtEnd]], sleepAt ? `${sleepLabel()}.` : '');
}
function sleepNow() {
  sleepAt = 0; sleepAtEnd = false;
  closeMenu();
  const active = playing || audio.getAttribute('src');
  if (playing) stopPlayer(); // also saves the place
  stopMusic();
  drawNow();
  if (active) toast('Stopped by the sleep timer');
}
setInterval(() => {
  if (!sleepAt) return;
  const left = sleepAt - Date.now();
  if (left <= 0) return sleepNow();
  if (left <= 60000 && !sleepWarned) { sleepWarned = true; if (playing || !audio.paused) toast('The sleep timer stops this in 1 minute'); }
  if (screen === 'now' && queue[at]) $('nowPlaying').querySelector('.count').textContent = _(songState());
}, 1000);

// ---------- Favourites, playlists and recently played ----------
// Songs are remembered by name, because their addresses change when the NAS scans again.
const songKey = (t) => `${t.album.key}|${t.title}|${Math.round(t.duration || 0)}`;
let songMap = null, songMapOf = null;
function findSongs(keys) {
  if (songMapOf !== music) {
    songMapOf = music;
    songMap = new Map((music ? music.albums : []).flatMap((a) => a.tracks.map((t) => { const s = { ...t, album: a }; return [songKey(s), s]; })));
  }
  return keys.map((k) => songMap.get(k)).filter(Boolean);
}
function myLists() {
  const list = (id, title, keys, playlist = false) => ({ kind: 'album', key: 'list|' + id, list: id, playlist, title, artist: '', year: null, tracks: findSongs(keys) });
  return [list('favourites', 'Favourites', store.get('favourites', [])), list('recent', 'Recently Played', store.get('recentSongs', []))].filter((l) => l.tracks.length)
    .concat(store.get('playlists', []).map((p) => list(p.id, p.name, p.songs, true)));
}
function isFavourite(t) { return store.get('favourites', []).includes(songKey(t)); }
function toggleFavourite(t) {
  const k = songKey(t), had = isFavourite(t), rest = store.get('favourites', []).filter((x) => x !== k);
  store.set('favourites', had ? rest : [k, ...rest]);
  toast(had ? 'Removed from Favourites' : 'Added to Favourites');
}
function rememberSong(t) {
  const k = songKey(t), old = store.get('recentSongs', []);
  if (old[0] !== k) store.set('recentSongs', [k, ...old.filter((x) => x !== k)].slice(0, 50));
}
function openPlaylists(t) {
  if (!t) return;
  const k = songKey(t);
  openMenu('Add to playlist', [...store.get('playlists', []).map((p) => {
    const has = p.songs.includes(k);
    return [p.name, () => {
      store.set('playlists', store.get('playlists', []).map((x) => (x.id === p.id ? { ...x, songs: has ? x.songs.filter((s) => s !== k) : [...x.songs, k] } : x)));
      toast(has ? `Removed from ${p.name}` : `Added to ${p.name}`);
    }, has];
  }), ['New playlist', () => askText('Name of the new playlist', '', (name) => {
    store.set('playlists', [...store.get('playlists', []), { id: Date.now().toString(36), name, songs: [k] }]);
    toast(`Added to ${name}`);
  })]], `${t.title}. Choose a ticked playlist to remove the song from it.`);
}
function renamePlaylist(a) {
  askText('New name', a.title, (name) => { store.set('playlists', store.get('playlists', []).map((p) => (p.id === a.list ? { ...p, name } : p))); openAlbum(a); });
}
function deletePlaylist(a) {
  askSure(`Delete ${a.title}?`, 'Only the playlist is deleted. The songs stay on your NAS.', 'Delete playlist', () => { store.set('playlists', store.get('playlists', []).filter((p) => p.id !== a.list)); openMusic(); });
}
