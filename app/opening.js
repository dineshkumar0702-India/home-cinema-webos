'use strict';
// The opening: a champagne bottle pops, the ದಿ shield bursts out, the two-headed Gandaberunda opens its wings and leads into the home screen.
const OPENINGS = { both: 'Logo and sound', logo: 'Logo only', off: 'Off' };
const openingChoice = () => { const c = store.get('opening', 'both'); return OPENINGS[c] ? c : 'both'; };
let opening = false, openingTimers = [], startSound = null;

function stopStartSound() {
  if (!startSound) return;
  const s = startSound;
  startSound = null;
  s.pause(); s.removeAttribute('src'); s.load(); // the TV has one player; leave it free for films and music
}
function endOpening() {
  if (!opening) return;
  opening = false;
  openingTimers.forEach(clearTimeout);
  const o = $('opening');
  o.classList.add('out');
  setTimeout(() => { if (!opening) { o.hidden = true; o.className = ''; o.querySelector('.bubbles').replaceChildren(); } }, 300);
}
// The picture must be ready before the pop, but is never waited for longer than a second.
const openingPicture = () => Promise.race([Promise.all([...$('opening').querySelectorAll('img')].map((i) => i.decode())), new Promise((r) => setTimeout(r, 1000))]).catch(() => {});
function skipOpening() { stopStartSound(); endOpening(); }

function playOpening() {
  const o = $('opening'), choice = openingChoice();
  stopStartSound();
  openingTimers.forEach(clearTimeout);
  if (choice === 'off') { opening = false; o.hidden = true; return; }
  opening = true;
  o.className = '';
  o.hidden = false;
  o.querySelector('.bubbles').replaceChildren(...Array.from({ length: 46 }, () => {
    const b = el(''), size = 8 + 26 * Math.random() ** 2;
    b.style.cssText = `left:${8 + 84 * Math.random()}%;width:${size}px;height:${size}px;--drift:${Math.round(120 * Math.random() - 60)}px;--rise:${Math.round(-600 - 700 * Math.random())}px;animation-delay:${(0.15 + 1.3 * Math.random()).toFixed(2)}s;animation-duration:${(1.2 + 1.1 * Math.random()).toFixed(2)}s`;
    return b;
  }));
  let going = false;
  const go = () => {
    if (going || !opening) return;
    going = true;
    o.classList.add('go');
    openingTimers.push(setTimeout(endOpening, 3150));
  };
  const ready = openingPicture();
  if (choice === 'logo') return void ready.then(go);
  const s = startSound = new Audio('start.wav');
  const over = () => { if (startSound === s) stopStartSound(); go(); };
  s.onended = over; s.onerror = over;
  s.onplaying = go; // the shield comes with the pop
  ready.then(() => { if (startSound === s) s.play().catch(over); });
  openingTimers = [setTimeout(go, 1800)]; // never wait long for the sound
}
function openOpening() {
  const now = openingChoice();
  openMenu('Opening', Object.keys(OPENINGS).map((c) => [OPENINGS[c], () => { store.set('opening', c); playOpening(); }, c === now]), 'What you see and hear when Home Cinema opens.');
}

// Any button, a click, a film or a song ends it.
window.addEventListener('keydown', (e) => { if (opening) { e.preventDefault(); e.stopImmediatePropagation(); skipOpening(); } }, true);
$('opening').addEventListener('click', skipOpening);
[video, audio].forEach((m) => m.addEventListener('loadstart', skipOpening));
document.addEventListener('visibilitychange', () => { if (document.hidden) skipOpening(); });
// The TV opens an app hidden and shows it about half a second later.
if (!document.hidden) playOpening();
else document.addEventListener('visibilitychange', playOpening, { once: true });
