import { deflateSync } from 'zlib';

/**
 * PWA icons generated in code (Batch A, 29 Dec 2026).
 *
 * Why not PNG files in the repo? The GitHub snapshot push only carries
 * UTF-8 text — a binary PNG would reject the whole snapshot. Drawing the
 * icon here (cream #FAF5EC + black, matching the brand mark) means the
 * 192/512 PNGs are always served correctly wherever the app is deployed,
 * with no binary asset to keep in sync. An SVG twin lives at
 * public/img/icon.svg for browsers that prefer vector icons.
 */

type Rgb = [number, number, number];
const CREAM: Rgb = [0xfa, 0xf5, 0xec];
const BLACK: Rgb = [0x17, 0x13, 0x10];
const ORANGE: Rgb = [0xe8, 0x6b, 0x2e];

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/**
 * One pixel of the icon. Coordinates normalised to 0..1.
 * Design: black rounded square on cream (full-bleed black when maskable,
 * so platform masks never clip the plate), cream plate ring, orange
 * centre dot — reads as a thali/plate at any size.
 */
function pixelAt(u: number, v: number, maskable: boolean): Rgb {
  const dx = u - 0.5;
  const dy = v - 0.5;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const plateR = maskable ? 0.3 : 0.34;

  let bg: Rgb = BLACK;
  if (!maskable) {
    // Rounded-square tile inset from the cream canvas.
    const inset = 0.06;
    const radius = 0.2;
    const qx = Math.max(Math.abs(dx) - (0.5 - inset - radius), 0);
    const qy = Math.max(Math.abs(dy) - (0.5 - inset - radius), 0);
    bg = Math.sqrt(qx * qx + qy * qy) <= radius ? BLACK : CREAM;
  }
  if (bg === CREAM) return CREAM;
  if (dist <= plateR * 0.32) return ORANGE; // centre of the thali
  if (dist <= plateR * 0.62) return CREAM; // inner plate
  if (dist <= plateR * 0.78) return BLACK; // ring groove
  if (dist <= plateR) return CREAM; // plate rim
  return BLACK;
}

const cache = new Map<string, Buffer>();

/** PNG buffer for the icon at `size` px (192 / 512 used by the manifest). */
export function iconPng(size: number, maskable = false): Buffer {
  const key = `${size}:${maskable ? 'm' : 'a'}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const raw = Buffer.alloc(size * (1 + size * 3));
  let offset = 0;
  for (let y = 0; y < size; y += 1) {
    raw[offset] = 0; // filter: none
    offset += 1;
    for (let x = 0; x < size; x += 1) {
      const [r, g, b] = pixelAt((x + 0.5) / size, (y + 0.5) / size, maskable);
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      offset += 3;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  cache.set(key, png);
  return png;
}
