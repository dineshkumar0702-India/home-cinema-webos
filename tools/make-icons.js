// Draws the launcher icons without any image library.
const zlib = require('zlib'), fs = require('fs'), path = require('path');
const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE(crc(b), b.length + 4); return o; };
function png(n) {
  const raw = Buffer.alloc(n * (n * 4 + 1)), S = 4;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let tri = 0;
    for (let i = 0; i < S * S; i++) { const u = (x + (i % S + .5) / S) / n, v = (y + (Math.floor(i / S) + .5) / S) / n; if (u > .37 && u < .73 && Math.abs(v - .5) < (.73 - u) * .62) tri++; }
    const a = tri / (S * S), g = (x + y) / (2 * n), bg = [22 + 20 * g, 52 + 70 * g, 92 + 90 * g], o = y * (n * 4 + 1) + 1 + x * 4;
    for (let c = 0; c < 3; c++) raw[o + c] = Math.round(bg[c] * (1 - a) + 250 * a);
    raw[o + 3] = 255;
  }
  const h = Buffer.alloc(13); h.writeUInt32BE(n); h.writeUInt32BE(n, 4); h[8] = 8; h[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
for (const [f, n] of [['icon.png', 80], ['largeIcon.png', 130]]) fs.writeFileSync(path.join(__dirname, '..', 'app', f), png(n));
