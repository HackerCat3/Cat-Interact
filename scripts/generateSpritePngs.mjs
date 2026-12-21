import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Generates modular 64x64 transparent PNG reference layers into src/assets/sprites/
 * (bases/, patterns/, eyes/, accents/) using pure Node + zlib (zero external deps).
 */
const SIZE = 64;
const OUT_ROOT = path.resolve(process.cwd(), 'src', 'assets', 'sprites');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function makeBuf() {
  return Buffer.alloc(SIZE * SIZE * 4);
}

function setPx(buf, x, y, r, g, b, a = 255) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || ix >= SIZE || iy < 0 || iy >= SIZE) return;
  const i = (iy * SIZE + ix) * 4;
  buf[i] = r;
  buf[i + 1] = g;
  buf[i + 2] = b;
  buf[i + 3] = a;
}

function drawEllipse(buf, cx, cy, rx, ry, lum) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const nx = (x - cx) / rx;
      const ny = (y - cy) / ry;
      if (nx * nx + ny * ny <= 1) {
        const shade = -nx * 0.35 - ny * 0.65;
        const v = shade > 0.35 ? 224 : shade < -0.25 ? 102 : lum;
        setPx(buf, x, y, v, v, v, 255);
      }
    }
  }
}

function writeLayer(subdir, filename, rgba) {
  const dir = path.join(OUT_ROOT, subdir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), encodeRgbaPng(SIZE, SIZE, rgba));
}

// 1. Base body grayscale layers
const bases = {
  sleek_shorthair: [11, 9, 9, 8],
  athletic_shorthair: [12, 10, 10, 8],
  stocky_round_shorthair: [15, 12, 11, 9],
  petite_longhair: [11, 9, 9, 8],
  large_fluffy_longhair: [16, 13, 12, 10],
  thin_small: [9, 8, 8, 7],
};
for (const [name, [brx, bry, hrx, hry]] of Object.entries(bases)) {
  const buf = makeBuf();
  drawEllipse(buf, 32, 41, brx, bry + 2, 160);
  drawEllipse(buf, 32, 23, hrx, hry, 160);
  writeLayer('bases', `${name}.png`, buf);
}

// 2. Pattern masks
const patterns = ['solid', 'stripes_tabby', 'spots', 'blotchy_calico', 'tuxedo', 'bicolor'];
for (const pat of patterns) {
  const buf = makeBuf();
  for (let y = 14; y < 54; y++) {
    for (let x = 16; x < 48; x++) {
      if (pat === 'stripes_tabby' && (x + Math.floor(y * 0.45)) % 5 < 2) {
        setPx(buf, x, y, 255, 0, 255, 255);
      } else if (pat === 'spots' && ((x % 6) - 2.5) ** 2 + ((y % 6) - 2.5) ** 2 < 3.2) {
        setPx(buf, x, y, 255, 0, 255, 255);
      } else if (pat === 'tuxedo' && Math.abs(x - 32) <= 5 && y > 26 && y < 46) {
        setPx(buf, x, y, 255, 0, 255, 255);
      } else if (pat === 'bicolor' && Math.abs(x - 32) <= 7 && y > 30) {
        setPx(buf, x, y, 255, 0, 255, 255);
      } else if (pat === 'blotchy_calico' && Math.hypot(x - 27, y - 22) < 6) {
        setPx(buf, x, y, 255, 0, 255, 255);
      }
    }
  }
  writeLayer('patterns', `${pat}.png`, buf);
}

// 3. Facial accent layer
const accentBuf = makeBuf();
setPx(accentBuf, 31, 25, 255, 160, 175, 255);
setPx(accentBuf, 32, 25, 255, 160, 175, 255);
setPx(accentBuf, 33, 25, 255, 160, 175, 255);
setPx(accentBuf, 32, 26, 255, 160, 175, 255);
writeLayer('accents', 'facial_accents.png', accentBuf);

// 4. Eye expression layers
for (const expr of ['normal', 'blink', 'slow_blink', 'wide_scared', 'half_closed_happy']) {
  const buf = makeBuf();
  for (const ex of [28, 36]) {
    if (expr === 'blink' || expr === 'slow_blink') {
      for (let dx = -2; dx <= 2; dx++) setPx(buf, ex + dx, 23, 30, 30, 35, 255);
    } else {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          setPx(buf, ex + dx, 22 + dy, dx === 0 ? 18 : 230, dx === 0 ? 18 : 180, dx === 0 ? 24 : 50, 255);
        }
      }
      setPx(buf, ex - 1, 21, 255, 255, 255, 255);
    }
  }
  writeLayer('eyes', `${expr}.png`, buf);
}

console.log('Generated modular 64x64 sprite PNG layers in src/assets/sprites/');
