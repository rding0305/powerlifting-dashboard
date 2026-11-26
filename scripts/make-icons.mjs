// Draws the app icons (no dependency): a barbell seen end-on, two plate-red plates on a chalk bar,
// on iron. Writes public/icon-192.png, icon-512.png, icon-maskable-512.png (content inside the
// 80% safe zone) and apple-touch-icon.png (180). Run: node scripts/make-icons.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';

const IRON = [0x23, 0x26, 0x2a, 255];
const CHALK = [0xf1, 0xf2, 0xef, 255];
const RED = [0xc6, 0x20, 0x35, 255];

function png(size, draw) {
  const px = Buffer.alloc(size * size * 4);
  const set = (x, y, c) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    px.set(c, (y * size + x) * 4);
  };
  draw(set, size);
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function roundRect(set, x0, y0, w, h, r, c) {
  for (let y = Math.round(y0); y < Math.round(y0 + h); y++) {
    for (let x = Math.round(x0); x < Math.round(x0 + w); x++) {
      const dx = Math.max(x0 + r - x - 0.5, 0, x + 0.5 - (x0 + w - r));
      const dy = Math.max(y0 + r - y - 0.5, 0, y + 0.5 - (y0 + h - r));
      if (dx * dx + dy * dy <= r * r) set(x, y, c);
    }
  }
}

/** `scale`: share of the canvas the barbell spans (smaller for the maskable safe zone). */
function barbell(scale) {
  return (set, s) => {
    roundRect(set, 0, 0, s, s, 0, IRON);
    const span = s * scale;
    const left = (s - span) / 2;
    const unit = span / 20;
    roundRect(set, left, s / 2 - unit * 0.7, span, unit * 1.4, unit * 0.7, CHALK); // bar
    roundRect(set, left + unit * 3, s / 2 - unit * 6, unit * 3, unit * 12, unit * 0.8, RED);
    roundRect(set, left + span - unit * 6, s / 2 - unit * 6, unit * 3, unit * 12, unit * 0.8, RED);
    roundRect(set, left + unit * 6.6, s / 2 - unit * 3, unit * 1.2, unit * 6, unit * 0.5, CHALK); // collars
    roundRect(
      set,
      left + span - unit * 7.8,
      s / 2 - unit * 3,
      unit * 1.2,
      unit * 6,
      unit * 0.5,
      CHALK,
    );
  };
}

writeFileSync('public/icon-192.png', png(192, barbell(0.8)));
writeFileSync('public/icon-512.png', png(512, barbell(0.8)));
writeFileSync('public/icon-maskable-512.png', png(512, barbell(0.6)));
writeFileSync('public/apple-touch-icon.png', png(180, barbell(0.74)));
process.stdout.write('icons written\n');
