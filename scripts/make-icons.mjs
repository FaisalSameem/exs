/**
 * Generates the PWA icons as PNGs with zero dependencies: a rounded square with
 * three ascending bars. Reproducible with `npm run icons`.
 */

import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

const BG = [0x0b, 0x0d, 0x12];
const FG = [0x34, 0xd3, 0x99];

/* ── PNG plumbing ─────────────────────────────────────────────────────────── */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // truecolor + alpha
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ── shapes ───────────────────────────────────────────────────────────────── */

function insideRoundedRect(u, v, radius) {
  if (u < 0 || u > 1 || v < 0 || v > 1) return false;
  const cx = Math.min(u, 1 - u);
  const cy = Math.min(v, 1 - v);
  if (cx >= radius || cy >= radius) return true;
  const dx = radius - cx;
  const dy = radius - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function insideBar(u, v, left, right, top, bottom, radius) {
  if (u < left || u > right || v > bottom || v < top) return false;
  if (v >= top + radius) return true;
  const centerY = top + radius;
  if (u < left + radius) return (u - (left + radius)) ** 2 + (v - centerY) ** 2 <= radius * radius;
  if (u > right - radius) return (u - (right - radius)) ** 2 + (v - centerY) ** 2 <= radius * radius;
  return true;
}

const BARS = [
  { left: 0.255, right: 0.385, top: 0.545, bottom: 0.75 },
  { left: 0.435, right: 0.565, top: 0.415, bottom: 0.75 },
  { left: 0.615, right: 0.745, top: 0.285, bottom: 0.75 },
];

function sample(u, v, rounded) {
  if (rounded && !insideRoundedRect(u, v, 0.225)) return null;
  for (const bar of BARS) {
    if (insideBar(u, v, bar.left, bar.right, bar.top, bar.bottom, 0.028)) return FG;
  }
  return BG;
}

/** Draw with 3x3 supersampling so edges are smooth without an image library. */
function render(size, { rounded, scale }) {
  const data = Buffer.alloc(size * size * 4);
  const sub = 3;
  const step = 1 / (size * sub);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let sy = 0; sy < sub; sy++) {
        for (let sx = 0; sx < sub; sx++) {
          const u = (x * sub + sx + 0.5) * step;
          const v = (y * sub + sy + 0.5) * step;
          // Shrink artwork toward the centre for maskable safe zones.
          const uu = 0.5 + (u - 0.5) / scale;
          const vv = 0.5 + (v - 0.5) / scale;
          const color = sample(uu, vv, rounded);
          if (color) {
            r += color[0];
            g += color[1];
            b += color[2];
            a += 255;
          }
        }
      }

      const samples = sub * sub;
      const alpha = a / samples;
      const offset = (y * size + x) * 4;
      if (alpha > 0) {
        const covered = a / 255;
        data[offset] = Math.round(r / covered);
        data[offset + 1] = Math.round(g / covered);
        data[offset + 2] = Math.round(b / covered);
      }
      data[offset + 3] = Math.round(alpha);
    }
  }

  return encodePng(size, size, data);
}

const targets = [
  { file: 'icon-192.png', size: 192, rounded: true, scale: 1 },
  { file: 'icon-512.png', size: 512, rounded: true, scale: 1 },
  { file: 'icon-maskable-512.png', size: 512, rounded: false, scale: 0.78 },
  { file: 'apple-touch-icon.png', size: 180, rounded: false, scale: 0.86 },
];

for (const target of targets) {
  const png = render(target.size, { rounded: target.rounded, scale: target.scale });
  writeFileSync(join(OUT_DIR, target.file), png);
  console.log(`wrote public/${target.file} (${target.size}x${target.size}, ${png.length} bytes)`);
}
