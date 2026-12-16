import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const output = fileURLToPath(new URL('../public/icons/', import.meta.url));
const glyphs = {
  t: ['00100', '00100', '11111', '00100', '00100', '00101', '00010'],
  v: ['10001', '10001', '10001', '10001', '01010', '01010', '00100'],
  '|': ['00100', '00100', '00100', '00100', '00100', '00100', '00100'],
  b: ['10000', '10000', '11110', '10001', '10001', '10001', '11110'],
  o: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  x: ['10001', '10001', '01010', '00100', '00100', '01010', '10001'],
};

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
}
function makeIcon(size, maskable = false) {
  const pixels = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i += 1) {
    pixels[i * 4] = 5;
    pixels[i * 4 + 1] = 5;
    pixels[i * 4 + 2] = 7;
    pixels[i * 4 + 3] = 255;
  }
  const text = 'tv|box';
  const units = text.length * 6 - 1;
  const scale = Math.max(1, Math.floor(size * (maskable ? 0.64 : 0.78) / units));
  const width = units * scale;
  const height = 7 * scale;
  const startX = Math.floor((size - width) / 2);
  const startY = Math.floor((size - height) / 2);
  [...text].forEach((letter, letterIndex) => {
    const color = letterIndex < 2 ? [245, 245, 247] : letter === '|' ? [119, 119, 127] : [176, 176, 184];
    glyphs[letter].forEach((row, y) => [...row].forEach((bit, x) => {
      if (bit !== '1') return;
      for (let dy = 0; dy < scale; dy += 1) for (let dx = 0; dx < scale; dx += 1) {
        const px = startX + (letterIndex * 6 + x) * scale + dx;
        const py = startY + y * scale + dy;
        const offset = (py * size + px) * 4;
        pixels[offset] = color[0];
        pixels[offset + 1] = color[1];
        pixels[offset + 2] = color[2];
      }
    }));
  });
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) pixels.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.mkdirSync(output, { recursive: true });
for (const size of [192, 512]) {
  fs.writeFileSync(path.join(output, `icon-${size}.png`), makeIcon(size));
  fs.writeFileSync(path.join(output, `icon-maskable-${size}.png`), makeIcon(size, true));
}
fs.writeFileSync(path.join(output, 'apple-touch-icon.png'), makeIcon(180));
