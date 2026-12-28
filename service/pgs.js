// Turns Blu-ray picture subtitles (PGS) into PNG images.
const zlib = require('zlib');
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function chunk(type, data) {
  const o = Buffer.alloc(data.length + 12);
  o.writeUInt32BE(data.length); o.write(type, 4, 'latin1'); data.copy(o, 8);
  let c = ~0;
  for (let i = 4; i < data.length + 8; i++) c = CRC[(c ^ o[i]) & 255] ^ (c >>> 8);
  o.writeUInt32BE(~c >>> 0, data.length + 8);
  return o;
}
function toPng(w, h, pixels, palette) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 3; // 8-bit palette image
  const rows = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) pixels.copy(rows, y * (w + 1) + 1, y * w, (y + 1) * w);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', palette.rgb),
    chunk('tRNS', palette.alpha), chunk('IDAT', zlib.deflateSync(rows, { level: 3 })), chunk('IEND', Buffer.alloc(0))]);
}
function unpack(data, w, h) {
  const out = Buffer.alloc(w * h);
  let p = 0, x = 0, y = 0;
  while (p < data.length && y < h) {
    let color = data[p++], run = 1;
    if (!color) {
      const f = data[p++];
      if (!f) { x = 0; y++; continue; }
      run = f & 0x3f;
      if (f & 0x40) run = run * 256 + data[p++];
      color = f & 0x80 ? data[p++] : 0;
    }
    out.fill(color, y * w + x, y * w + Math.min(w, x + run));
    x += run;
  }
  return out;
}
const byte = (n) => Math.max(0, Math.min(255, Math.round(n)));

// Later pictures can reuse parts of earlier ones, so one decoder reads a sequence in order.
class PgsDecoder {
  constructor() { this.objects = new Map(); this.palettes = new Map(); }
  decode(b) {
    let screen = null;
    for (let p = 0; p + 3 <= b.length;) {
      const type = b[p], s = b.subarray(p + 3, p + 3 + b.readUInt16BE(p + 1));
      p += 3 + s.length;
      if (type === 0x16 && s.length >= 11) {
        if (s[7]) { this.objects.clear(); this.palettes.clear(); }
        screen = { w: s.readUInt16BE(0), h: s.readUInt16BE(2), palette: s[9], parts: [] };
        for (let i = 0, q = 11; i < s[10] && q + 8 <= s.length; i++) {
          screen.parts.push({ id: s.readUInt16BE(q), x: s.readUInt16BE(q + 4), y: s.readUInt16BE(q + 6) });
          q += s[q + 3] & 0x80 ? 16 : 8;
        }
      } else if (type === 0x14) {
        const pal = this.palettes.get(s[0]) || { rgb: Buffer.alloc(768), alpha: Buffer.alloc(256) };
        for (let q = 2; q + 5 <= s.length; q += 5) {
          const i = s[q], y = 1.164 * (s[q + 1] - 16), cr = s[q + 2] - 128, cb = s[q + 3] - 128;
          pal.rgb[i * 3] = byte(y + 1.793 * cr);
          pal.rgb[i * 3 + 1] = byte(y - 0.213 * cb - 0.533 * cr);
          pal.rgb[i * 3 + 2] = byte(y + 2.112 * cb);
          pal.alpha[i] = s[q + 4];
        }
        this.palettes.set(s[0], pal);
      } else if (type === 0x15) {
        const id = s.readUInt16BE(0);
        if (s[3] & 0x80) this.objects.set(id, { w: s.readUInt16BE(7), h: s.readUInt16BE(9), data: s.subarray(11) });
        else if (this.objects.has(id)) { const o = this.objects.get(id); o.data = Buffer.concat([o.data, s.subarray(4)]); }
      }
    }
    if (!screen) return null;
    const palette = this.palettes.get(screen.palette), images = [];
    for (const part of screen.parts) {
      const o = this.objects.get(part.id);
      if (!o || !palette || !o.w || !o.h || o.w > 4096 || o.h > 4096) continue;
      images.push({ x: part.x, y: part.y, w: o.w, h: o.h, png: toPng(o.w, o.h, unpack(o.data, o.w, o.h), palette).toString('base64') });
    }
    return { w: screen.w, h: screen.h, images };
  }
}
module.exports = { PgsDecoder, unpack };
