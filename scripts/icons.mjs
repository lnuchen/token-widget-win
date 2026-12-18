// Draws the tray and program icons. Run once: node scripts/icons.mjs
import zlib from 'node:zlib';
import fs from 'node:fs';

function png(size, pixel) {
  const S = 4, raw = Buffer.alloc(size * (size * 4 + 1));          // 4x4 samples per pixel for smooth edges
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const c = pixel((x + (i + 0.5) / S) / size, (y + (j + 0.5) / S) / size);
      r += c[0] * c[3]; g += c[1] * c[3]; b += c[2] * c[3]; a += c[3];
    }
    const o = y * (size * 4 + 1) + 1 + x * 4;
    if (a > 0) { raw[o] = Math.round(r / a); raw[o + 1] = Math.round(g / a); raw[o + 2] = Math.round(b / a); }
    raw[o + 3] = Math.round((a / (S * S)) * 255);
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(zlib.crc32(body) >>> 0, body.length + 4); return out;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const LAVENDER = [157, 140, 240], CORAL = [232, 112, 122], WHITE = [255, 255, 255], BLACK = [0, 0, 0], NONE = [0, 0, 0, 0];
/** A ring three quarters full, starting at the top, with a dot in the middle. */
const ring = (x, y, radius, width, color) => {
  const dx = x - 0.5, dy = y - 0.5, d = Math.hypot(dx, dy), turn = (Math.atan2(dx, -dy) / (2 * Math.PI) + 1) % 1;
  if (d < width * 0.62) return [...WHITE, 1];
  if (Math.abs(d - radius) > width / 2) return null;
  return turn < 0.72 ? [...color, 1] : [255, 255, 255, 0.28];
};
const tray = (x, y) => ring(x, y, 0.36, 0.15, LAVENDER) ?? NONE;
const program = (x, y) => {
  const r = 0.22, qx = Math.max(Math.abs(x - 0.5) - (0.5 - r), 0), qy = Math.max(Math.abs(y - 0.5) - (0.5 - r), 0);
  if (Math.hypot(qx, qy) > r) return NONE;                          // rounded square
  return ring(x, y, 0.27, 0.085, CORAL) ?? [...BLACK, 1];
};

fs.mkdirSync('assets', { recursive: true });
fs.writeFileSync('assets/tray.png', png(32, tray));
fs.writeFileSync('assets/tray@2x.png', png(64, tray));
// An .ico is a small directory followed by the images; Windows accepts PNG inside it.
const sizes = [16, 24, 32, 48, 64, 256], images = sizes.map((s) => png(s, program));
const dir = Buffer.alloc(6 + 16 * sizes.length); dir.writeUInt16LE(1, 2); dir.writeUInt16LE(sizes.length, 4);
let offset = dir.length;
sizes.forEach((s, i) => {
  const e = 6 + 16 * i; dir[e] = s % 256; dir[e + 1] = s % 256; dir.writeUInt16LE(1, e + 4); dir.writeUInt16LE(32, e + 6);
  dir.writeUInt32LE(images[i].length, e + 8); dir.writeUInt32LE(offset, e + 12); offset += images[i].length;
});
fs.writeFileSync('assets/icon.ico', Buffer.concat([dir, ...images]));
fs.writeFileSync('assets/icon.png', png(256, program));
console.log('icons written');
