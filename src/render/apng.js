/**
 * APNG (animated PNG) encoder — lossless deterministic animation without
 * FFmpeg. Reuses the PNG chunk/CRC primitives from png.js; frames are
 * stored as fdAT entries with running sequence numbers.
 */

import { deflateSync } from 'node:zlib';
import { pngChunk, PNG_SIGNATURE } from './png.js';

function filteredRows(rgb, width, height) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter type 0 (none)
    Buffer.from(rgb.buffer, rgb.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  return raw;
}

function ihdr(width, height) {
  const b = Buffer.alloc(13);
  b.writeUInt32BE(width, 0);
  b.writeUInt32BE(height, 4);
  b[8] = 8;  // bit depth
  b[9] = 2;  // color type: truecolor RGB
  b[10] = 0; // compression
  b[11] = 0; // filter
  b[12] = 0; // interlace
  return b;
}

function fctl(seq, width, height, delayNum, delayDen) {
  const b = Buffer.alloc(26);
  b.writeUInt32BE(seq, 0);
  b.writeUInt32BE(width, 4);
  b.writeUInt32BE(height, 8);
  b.writeUInt32BE(0, 12); // x offset
  b.writeUInt32BE(0, 16); // y offset
  b.writeUInt16BE(delayNum, 20);
  b.writeUInt16BE(delayDen, 22);
  b[24] = 0; // dispose_op: none
  b[25] = 0; // blend_op: source
  return b;
}

/**
 * Encode an animation as APNG.
 * @param {Uint8Array[]} frames RGB frames (width*height*3 each)
 * @param {object} options { width, height, fps, loop (0 = infinite) }
 */
export function encodeApng(frames, width, height, { fps = 30, loop = 0 } = {}) {
  if (!Array.isArray(frames) || frames.length === 0) throw new Error('encodeApng: supply at least one RGB frame');
  const delayNum = 100;
  const delayDen = Math.round(100 * fps); // delay = 100/(100*fps) seconds = 1/fps
  let seq = 0;
  const parts = [PNG_SIGNATURE, pngChunk('IHDR', ihdr(width, height))];

  const actl = Buffer.alloc(8);
  actl.writeUInt32BE(frames.length, 0);
  actl.writeUInt32BE(loop, 4);
  parts.push(pngChunk('acTL', actl));

  for (let i = 0; i < frames.length; i++) {
    const data = deflateSync(filteredRows(frames[i], width, height), { level: 6 });
    if (i === 0) {
      parts.push(pngChunk('fcTL', fctl(seq++, width, height, delayNum, delayDen)));
      parts.push(pngChunk('IDAT', data));
    } else {
      const fdat = Buffer.alloc(4 + data.length);
      fdat.writeUInt32BE(seq++, 0);
      data.copy(fdat, 4);
      parts.push(pngChunk('fcTL', fctl(seq++, width, height, delayNum, delayDen)));
      parts.push(pngChunk('fdAT', fdat));
    }
  }
  parts.push(pngChunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}
