/** Minimal PNG encoder/decoder (no external deps) using node:zlib. */
import { deflateSync, inflateSync } from 'node:zlib';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}
export const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
export const pngChunk = chunk;

/** rgb: Uint8Array of length width*height*3. */
export function encodePng(rgb, width, height) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgb.buffer, rgb.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decode an 8-bit non-interlaced PNG (color types 0/2/6) into RGB.
 * Deterministic and dependency-free; used to re-encode captured or
 * previously rendered frame sequences into MP4/GIF/APNG.
 * @returns {{ rgb: Uint8Array, width: number, height: number }}
 */
export function decodePng(buffer) {
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('decodePng: not a PNG file');
  let i = 8;
  let width = 0, height = 0, colorType = 0, bitDepth = 0, interlace = 0;
  const idat = [];
  while (i + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(i);
    const type = buffer.toString('ascii', i + 4, i + 8);
    const data = buffer.subarray(i + 8, i + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9]; interlace = data[12];
      if (bitDepth !== 8) throw new Error(`decodePng: unsupported bit depth ${bitDepth}`);
      if (interlace !== 0) throw new Error('decodePng: interlaced PNGs are not supported');
      if (![0, 2, 6].includes(colorType)) throw new Error(`decodePng: unsupported color type ${colorType}`);
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    i += 12 + length;
  }
  const channels = colorType === 0 ? 1 : colorType === 2 ? 3 : 4;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idat));
  if (raw.length < (stride + 1) * height) throw new Error('decodePng: truncated pixel data');
  const out = new Uint8Array(width * height * 3);
  const prevRow = Buffer.alloc(stride);
  const curRow = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    raw.copy(curRow, 0, y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? curRow[x - channels] : 0;
      const b = prevRow[x];
      const c = x >= channels ? prevRow[x - channels] : 0;
      switch (filter) {
        case 0: break;
        case 1: curRow[x] = (curRow[x] + a) & 0xff; break;
        case 2: curRow[x] = (curRow[x] + b) & 0xff; break;
        case 3: curRow[x] = (curRow[x] + ((a + b) >> 1)) & 0xff; break;
        case 4: curRow[x] = (curRow[x] + paeth(a, b, c)) & 0xff; break;
        default: throw new Error(`decodePng: unknown filter ${filter}`);
      }
    }
    for (let x = 0; x < width; x++) {
      const so = x * channels;
      const to = (y * width + x) * 3;
      if (colorType === 0) {
        const g = curRow[so];
        out[to] = g; out[to + 1] = g; out[to + 2] = g;
      } else {
        out[to] = curRow[so];
        out[to + 1] = curRow[so + 1];
        out[to + 2] = curRow[so + 2];
      }
    }
    prevRow.set(curRow);
  }
  return { rgb: out, width, height };
}
