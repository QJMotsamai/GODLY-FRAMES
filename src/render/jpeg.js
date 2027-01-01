/**
 * Dependency-free baseline JPEG encoder.
 *
 * Standard sequential DCT (SOF0), 4:2:0 subsampling, Annex K Huffman and
 * quantization tables scaled by quality — no external encoder, no
 * timestamps, no platform variance, so identical pixels produce
 * byte-identical JPEGs everywhere. Powers the native MP4 muxer.
 */

// ISO/IEC 10918-1 Annex K standard quantization tables (zigzagged later).
const STD_LUMA_QUANT = [
  16, 11, 10, 16, 24, 40, 51, 61,
  12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77,
  24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99,
];
const STD_CHROMA_QUANT = [
  17, 18, 24, 47, 99, 99, 99, 99,
  18, 21, 26, 66, 99, 99, 99, 99,
  24, 26, 56, 99, 99, 99, 99, 99,
  47, 66, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
];

// Annex K standard Huffman table specifications (BITS, HUFFVAL).
const DC_LUMA_BITS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const DC_LUMA_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const DC_CHROMA_BITS = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const DC_CHROMA_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const AC_LUMA_BITS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const AC_LUMA_VALUES = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12,
  0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
  0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08,
  0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
  0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16,
  0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
  0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39,
  0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
  0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59,
  0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
  0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79,
  0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
  0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98,
  0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
  0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6,
  0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
  0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4,
  0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
  0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea,
  0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];
const AC_CHROMA_BITS = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
const AC_CHROMA_VALUES = [
  0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21,
  0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
  0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91,
  0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
  0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34,
  0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
  0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38,
  0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
  0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58,
  0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
  0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78,
  0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
  0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96,
  0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5,
  0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4,
  0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
  0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2,
  0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
  0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9,
  0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10,
  17, 24, 32, 25, 18, 11, 4, 5,
  12, 19, 26, 33, 40, 48, 41, 34,
  27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36,
  29, 22, 15, 23, 30, 37, 44, 51,
  58, 59, 52, 45, 38, 31, 39, 46,
  53, 60, 61, 54, 47, 55, 62, 63,
];

// Precomputed cosine basis: c[u][x] = cos((2x+1) * u * PI / 16)
const COS = (() => {
  const t = [];
  for (let u = 0; u < 8; u++) {
    t.push([]);
    for (let x = 0; x < 8; x++) t[u].push(Math.cos(((2 * x + 1) * u * Math.PI) / 16));
  }
  return t;
})();
const NORM = u => (u === 0 ? 1 / Math.SQRT2 : 1);

/** Build Huffman code/length pairs from BITS/HUFFVAL (ITU T.81 Annex C). */
function buildHuffman(bits, values) {
  const codes = new Map();
  let code = 0;
  let k = 0;
  for (let length = 1; length <= 16; length++) {
    for (let i = 0; i < bits[length - 1]; i++) {
      codes.set(values[k], { code, length });
      code += 1;
      k += 1;
    }
    code <<= 1;
  }
  return codes;
}

const HUFF_DC_LUMA = buildHuffman(DC_LUMA_BITS, DC_LUMA_VALUES);
const HUFF_DC_CHROMA = buildHuffman(DC_CHROMA_BITS, DC_CHROMA_VALUES);
const HUFF_AC_LUMA = buildHuffman(AC_LUMA_BITS, AC_LUMA_VALUES);
const HUFF_AC_CHROMA = buildHuffman(AC_CHROMA_BITS, AC_CHROMA_VALUES);

function scaleQuantTable(std, quality) {
  const scale = quality < 50 ? 5000 / quality : 200 - 2 * quality;
  return std.map(v => Math.max(1, Math.min(255, Math.floor((v * scale + 50) / 100))));
}

class BitWriter {
  constructor() {
    this.chunks = [];
    this.current = Buffer.alloc(4096);
    this.length = 0;
    this.buffer = 0;
    this.count = 0;
  }
  /** Emit `n` low bits of `value`, MSB first, with 0xFF byte stuffing. */
  write(value, n) {
    this.buffer = (this.buffer << n) | (value & ((1 << n) - 1));
    this.count += n;
    while (this.count >= 8) {
      const byte = (this.buffer >>> (this.count - 8)) & 0xff;
      this.push(byte);
      if (byte === 0xff) this.push(0);
      this.count -= 8;
    }
    this.buffer &= (1 << this.count) - 1;
  }
  flush() {
    if (this.count > 0) {
      const byte = (this.buffer << (8 - this.count)) & 0xff;
      this.push(byte);
      if (byte === 0xff) this.push(0);
      this.count = 0;
      this.buffer = 0;
    }
    return Buffer.concat([...this.chunks, this.current.subarray(0, this.length)]);
  }
  push(byte) {
    if (this.length >= this.current.length) {
      this.chunks.push(this.current);
      this.current = Buffer.alloc(4096);
      this.length = 0;
    }
    this.current[this.length++] = byte;
  }
}

function forwardDCT(block, quant) {
  // Separable float DCT-II; IEEE-754 basic ops are exactly specified, so
  // results are bit-reproducible across platforms.
  const freq = new Float64Array(64);
  const tmp = new Float64Array(64);
  for (let y = 0; y < 8; y++) {
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      for (let x = 0; x < 8; x++) sum += block[y * 8 + x] * COS[u][x];
      tmp[y * 8 + u] = sum;
    }
  }
  for (let u = 0; u < 8; u++) {
    for (let v = 0; v < 8; v++) {
      let sum = 0;
      for (let y = 0; y < 8; y++) sum += tmp[y * 8 + u] * COS[v][y];
      const s = 0.25 * NORM(u) * NORM(v) * sum;
      freq[v * 8 + u] = Math.round(s / quant[v * 8 + u]);
    }
  }
  return freq;
}

function bitSize(v) {
  let a = Math.abs(v);
  let n = 0;
  while (a > 0) { n += 1; a >>= 1; }
  return n;
}

/** Encode one 8x8 block (already in zigzag-ready natural order). */
function encodeBlock(writer, block, quant, huffDC, huffAC, pred, huffTables) {
  const freq = forwardDCT(block, quant);
  const zz = new Int16Array(64);
  for (let i = 0; i < 64; i++) zz[i] = freq[ZIGZAG[i]];
  // DC
  const diff = zz[0] - pred.value;
  pred.value = zz[0];
  const dcCategory = bitSize(diff);
  const dc = huffDC.get(dcCategory);
  writer.write(dc.code, dc.length);
  if (dcCategory > 0) writer.write(diff >= 0 ? diff : diff + (1 << dcCategory) - 1, dcCategory);
  // AC
  let run = 0;
  for (let i = 1; i < 64; i++) {
    const v = zz[i];
    if (v === 0) { run += 1; continue; }
    while (run >= 16) {
      const zrl = huffAC.get(0xf0);
      writer.write(zrl.code, zrl.length);
      run -= 16;
    }
    const size = bitSize(v);
    const symbol = (run << 4) | size;
    const ac = huffAC.get(symbol);
    writer.write(ac.code, ac.length);
    writer.write(v >= 0 ? v : v + (1 << size) - 1, size);
    run = 0;
  }
  if (run > 0) {
    const eob = huffAC.get(0x00);
    writer.write(eob.code, eob.length);
  }
}

function segment(marker, payload) {
  // JPEG marker segments carry a 2-byte length that includes itself.
  const len = Buffer.alloc(2);
  len.writeUInt16BE(payload.length + 2);
  return Buffer.concat([Buffer.from([0xff, marker]), len, payload]);
}

function uint16(v) { const b = Buffer.alloc(2); b.writeUInt16BE(v); return b; }

/**
 * Encode an RGB frame to baseline JPEG.
 * @param {Uint8Array} rgb length = width * height * 3
 * @param {number} width
 * @param {number} height
 * @param {object} [options]
 * @param {number} [options.quality=82] 1..100 (libjpeg-style scaling)
 */
export function encodeJpeg(rgb, width, height, { quality = 82 } = {}) {
  if (rgb.length !== width * height * 3) {
    throw new Error(`encodeJpeg: expected ${width * height * 3} bytes, got ${rgb.length}`);
  }
  const q = Math.max(1, Math.min(100, Math.round(quality)));
  const qLuma = scaleQuantTable(STD_LUMA_QUANT, q);
  const qChroma = scaleQuantTable(STD_CHROMA_QUANT, q);

  // Padded planes for 4:2:0 MCUs (16x16 luma, 8x8 chroma).
  const mcuW = Math.ceil(width / 16) * 16;
  const mcuH = Math.ceil(height / 16) * 16;
  const cW = mcuW / 2;
  const cH = mcuH / 2;
  const Y = new Float32Array(mcuW * mcuH);
  const Cb = new Float32Array(cW * cH);
  const Cr = new Float32Array(cW * cH);
  const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
  for (let y = 0; y < mcuH; y++) {
    const sy = clamp(y, 0, height - 1);
    for (let x = 0; x < mcuW; x++) {
      const sx = clamp(x, 0, width - 1);
      const o = (sy * width + sx) * 3;
      const r = rgb[o], g = rgb[o + 1], b = rgb[o + 2];
      Y[y * mcuW + x] = 0.299 * r + 0.587 * g + 0.114 * b;
      if ((y & 1) === 0 && (x & 1) === 0) {
        let cb = 0, cr = 0;
        for (let dy = 0; dy < 2; dy++) {
          const sy2 = clamp(y + dy, 0, height - 1);
          for (let dx = 0; dx < 2; dx++) {
            const sx2 = clamp(x + dx, 0, width - 1);
            const o2 = (sy2 * width + sx2) * 3;
            const r2 = rgb[o2], g2 = rgb[o2 + 1], b2 = rgb[o2 + 2];
            cb += -0.168736 * r2 - 0.331264 * g2 + 0.5 * b2 + 128;
            cr += 0.5 * r2 - 0.418688 * g2 - 0.081312 * b2 + 128;
          }
        }
        Cb[(y >> 1) * cW + (x >> 1)] = cb / 4;
        Cr[(y >> 1) * cW + (x >> 1)] = cr / 4;
      }
    }
  }

  const blocksOut = new BitWriter();
  const predLuma = { value: 0 };
  const predCb = { value: 0 };
  const predCr = { value: 0 };

  const yBlock = new Float64Array(64);
  const cBlock = new Float64Array(64);
  for (let by = 0; by < mcuH / 16; by++) {
    for (let bx = 0; bx < mcuW / 16; bx++) {
      // 4 luma blocks
      for (const [dy, dx] of [[0, 0], [0, 8], [8, 0], [8, 8]]) {
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            const sample = Y[(by * 16 + dy + y) * mcuW + bx * 16 + dx + x];
            yBlock[y * 8 + x] = sample - 128;
          }
        }
        encodeBlock(blocksOut, yBlock, qLuma, HUFF_DC_LUMA, HUFF_AC_LUMA, predLuma);
      }
      // 1 Cb + 1 Cr block
      for (const [plane, pred, table] of [[Cb, predCb, 'chroma'], [Cr, predCr, 'chroma']]) {
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            cBlock[y * 8 + x] = plane[(by * 8 + y) * cW + bx * 8 + x] - 128;
          }
        }
        encodeBlock(blocksOut, cBlock, qChroma, HUFF_DC_CHROMA, HUFF_AC_CHROMA, pred);
      }
    }
  }

  const dqt = (table, id) => Buffer.concat([Buffer.from([id]), Buffer.from(table)]);
  const dht = (bits, values, classId, id) => Buffer.concat([
    Buffer.from([(classId << 4) | id]), Buffer.from(bits), Buffer.from(values),
  ]);
  const sof0 = Buffer.concat([
    Buffer.from([8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3]), // precision, h, w, components
    Buffer.from([1, 0x22, 0]), // Y: sampling 2x2
    Buffer.from([2, 0x11, 1]), // Cb
    Buffer.from([3, 0x11, 1]), // Cr
  ]);
  const sos = Buffer.concat([
    Buffer.from([3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]),
  ]);

  return Buffer.concat([
    Buffer.from([0xff, 0xd8]), // SOI
    segment(0xdb, Buffer.concat([dqt(qLuma, 0), dqt(qChroma, 1)])), // DQT
    segment(0xc0, sof0), // SOF0 baseline
    segment(0xc4, Buffer.concat([
      dht(DC_LUMA_BITS, DC_LUMA_VALUES, 0, 0),
      dht(AC_LUMA_BITS, AC_LUMA_VALUES, 1, 0),
      dht(DC_CHROMA_BITS, DC_CHROMA_VALUES, 0, 1),
      dht(AC_CHROMA_BITS, AC_CHROMA_VALUES, 1, 1),
    ])), // DHT
    segment(0xda, sos), // SOS
    blocksOut.flush(),
    Buffer.from([0xff, 0xd9]), // EOI
  ]);
}

/** Read width/height back out of a JPEG SOF0/SOF2 marker (used by tests + muxer). */
export function jpegDimensions(jpeg) {
  let i = 2;
  while (i < jpeg.length - 1) {
    if (jpeg[i] !== 0xff) { i += 1; continue; }
    const marker = jpeg[i + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xff) {
      i += 2;
      continue;
    }
    const size = jpeg.readUInt16BE(i + 2);
    if (marker === 0xda) break; // SOS: everything after is entropy-coded data
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const h = jpeg.readUInt16BE(i + 5);
      const w = jpeg.readUInt16BE(i + 7);
      return { width: w, height: h };
    }
    i += 2 + size;
  }
  throw new Error('jpegDimensions: no SOF marker found');
}
