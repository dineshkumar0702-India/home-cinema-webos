// Makes app/start.wav, the sound played when the app opens: a champagne bottle. The cork pops, the gas rushes out, the bubbles settle.
const fs = require('fs'), path = require('path');
const RATE = 44100, SECONDS = 5.2, N = Math.round(RATE * SECONDS), TAU = Math.PI * 2, POP = 0.12;
const dry = [new Float64Array(N), new Float64Array(N)];
let seed = 20261230; // the same "random" numbers every time, so the file can be made again
const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const add = (i, v, pan) => { dry[0][i] += v * Math.cos((pan * Math.PI) / 2) * Math.SQRT2; dry[1][i] += v * Math.sin((pan * Math.PI) / 2) * Math.SQRT2; };

// A tone that slides from one pitch to another and dies away
function tone(at, from, to, slide, level, fade, pan, attack = 0.0005) {
  let phase = 0;
  const start = Math.round(at * RATE), end = Math.min(N, start + Math.round(fade * 8 * RATE));
  for (let i = start; i < end; i++) {
    const t = (i - start) / RATE;
    phase += (TAU * (to + (from - to) * Math.exp(-t / slide))) / RATE;
    add(i, level * Math.min(1, t / attack) * Math.exp(-t / fade) * Math.sin(phase), pan);
  }
}
// Noise between two pitches, with its loudness given over time (each side has its own noise)
function noise(at, low, high, loud) {
  const a = Math.exp((-TAU * high) / RATE), b = Math.exp((-TAU * low) / RATE);
  for (const c of [0, 1]) {
    let l1 = 0, l2 = 0, h1 = 0, h2 = 0;
    for (let i = Math.round(at * RATE); i < N; i++) {
      const v = random() * 2 - 1;
      l1 += (v - l1) * (1 - a); l2 += (l1 - l2) * (1 - a);
      h1 += (l2 - h1) * (1 - b); h2 += (l2 - h1 - h2) * (1 - b);
      dry[c][i] += (l2 - h1 - h2) * loud(i / RATE - at);
    }
  }
}

// The cork: a hollow "pock" from the neck, the weight of the bottle, and the snap of the air
tone(POP, 430, 780, 0.012, 1.0, 0.026, 0.5);
tone(POP, 900, 1500, 0.01, 0.35, 0.014, 0.5);
tone(POP, 210, 135, 0.03, 0.75, 0.05, 0.5, 0.002);
noise(POP, 700, 9000, (t) => 1.6 * Math.exp(-t / 0.004));
// The gas: a rush that falls away
noise(POP + 0.012, 1400, 8000, (t) => 0.42 * Math.min(1, t / 0.02) * Math.exp(-t / 0.16));
// The foam: a soft hiss that swells and settles
noise(POP + 0.1, 3500, 13000, (t) => 0.26 * (1 - Math.exp(-t / 0.15)) * Math.exp(-t / 1.3));
// The bubbles: hundreds of tiny ticks, fewer and fewer
for (let t = POP + 0.12; t < SECONDS - 0.15;) {
  const age = t - POP, pitch = 1800 * 4 ** random();
  tone(t, pitch, pitch * 1.25, 0.004, (0.05 + 0.18 * random() ** 3) * Math.exp(-age / 2.8), 0.002 + 0.004 * random(), 0.1 + 0.8 * random(), 0.0003);
  t += -Math.log(1 - random()) / (30 + 330 * Math.exp(-age / 1.2));
}

// A small room
function room(input, shift) {
  const out = new Float64Array(N);
  for (const ms of [19.7, 23.9, 29.3, 34.1]) {
    const d = Math.round(((ms + shift) * RATE) / 1000), line = new Float64Array(N);
    let soft = 0;
    for (let i = 0; i < N; i++) {
      const back = i >= d ? line[i - d] : 0;
      soft += (back - soft) * 0.4; // walls swallow the high notes
      line[i] = input[i] + soft * 0.62;
      out[i] += back / 4;
    }
  }
  return out;
}
const wet = [room(dry[0], 0), room(dry[1], 1.1)];
const mix = dry.map((d, c) => d.map((v, i) => (v + wet[c][i] * 0.3) * Math.min(1, (N - 1 - i) / (1.8 * RATE)) ** 1.5));
// The pop is far louder than the fizz; rounding off its tip lets both be heard at the same volume setting.
const round = mix.map((m) => m.map((v) => Math.tanh(v * 1.5)));
const peak = round.reduce((a, m) => m.reduce((b, v) => Math.max(b, Math.abs(v)), a), 0);
const gain = 0.5 / peak; // -6 dB, so it never startles
const wav = Buffer.alloc(44 + N * 4);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + N * 4, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(RATE, 24); wav.writeUInt32LE(RATE * 4, 28);
wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) for (const c of [0, 1]) wav.writeInt16LE(Math.round(round[c][i] * gain * 32767), 44 + i * 4 + c * 2);
fs.writeFileSync(path.join(__dirname, '..', 'app', 'start.wav'), wav);
