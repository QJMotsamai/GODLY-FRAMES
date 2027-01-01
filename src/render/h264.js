/**
 * Native H.264/AVC (MPEG-4 Part 10) encoder — all-intra, baseline profile.
 *
 * Produces a spec-conformant H.264 elementary stream in pure JavaScript:
 * every frame is an independent IDR I-slice (I16x16 DC prediction for luma,
 * DC prediction for chroma, CAVLC entropy coding), so frames never depend
 * on each other and playback starts instantly at any frame. Muxed into MP4
 * with the avc1 sample entry (see mp4.js `muxMp4Avc`) it plays in FFmpeg,
 * VLC, QuickTime and browsers.
 *
 * Determinism: fixed QP, no rate-control feedback, no temporal prediction,
 * integer-only arithmetic — identical inputs give byte-identical streams.
 *
 * The transform/quantization pair mirrors the normative decoder exactly
 * (verified against FFmpeg's h264 decoder): the forward core below is the
 * exact inverse of the integer butterfly IDCT (including its arithmetic
 * shifts), DC coefficients use the decoder's Hadamard dequantization
 * scaling, and the encoder reconstructs every sample with the decoder's
 * own arithmetic so intra prediction references match bit-for-bit.
 */

import {
  COEFF_TOKEN, TOTAL_ZEROS, TOTAL_ZEROS_CHROMA_DC, RUN_BEFORE, NC_MAP, ZEROS_LEFT_MAP,
} from './h264Tables.js';

// ---------- bit writer (RBSP) ----------

class BitWriter {
  constructor() {
    this.bytes = [];
    this.acc = 0;
    this.n = 0;
  }
  write(value, bits) {
    // JS bitwise shifts are modulo 32, so feed large values in chunks.
    while (bits > 0) {
      const chunk = Math.min(bits, 24);
      const shift = bits - chunk;
      const part = shift === 0 ? value : Math.floor(value / (2 ** shift));
      this.acc = (this.acc << chunk) | (part & ((1 << chunk) - 1));
      this.n += chunk;
      while (this.n >= 8) {
        this.n -= 8;
        this.bytes.push((this.acc >>> this.n) & 0xff);
      }
      this.acc &= this.n === 0 ? 0 : (1 << this.n) - 1;
      bits = shift;
    }
  }
  bit(v) { this.write(v ? 1 : 0, 1); }
  /** Unsigned exp-Golomb (ue). */
  ue(v) {
    const code = v + 1;
    const bits = 32 - Math.clz32(code);
    this.write(0, bits - 1);
    this.write(code, bits);
  }
  /** Signed exp-Golomb (se). */
  se(v) {
    this.ue(v > 0 ? 2 * v - 1 : -2 * v);
  }
  /** rbsp_trailing_bits: '1', zeros to byte boundary. */
  trailing() {
    this.write(1, 1);
    while (this.n !== 0) this.write(0, 1);
  }
  buffer() {
    if (this.n > 0) {
      this.bytes.push((this.acc << (8 - this.n)) & 0xff);
      this.acc = 0; this.n = 0;
    }
    return Buffer.from(this.bytes);
  }
}

/** RBSP -> EBSP emulation prevention (spec 6.2): 00 00 0x -> 00 00 03 0x. */
function emulationPrevent(rbsp) {
  const out = [];
  let zeros = 0;
  for (let i = 0; i < rbsp.length; i++) {
    const b = rbsp[i];
    if (zeros === 2 && b <= 3) out.push(3);
    zeros = b === 0 ? zeros + 1 : 0;
    out.push(b);
  }
  return Buffer.from(out);
}

function nal(refIdc, type, rbsp) {
  return Buffer.concat([Buffer.from([(refIdc << 5) | type]), emulationPrevent(rbsp)]);
}

// ---------- small integer helpers ----------

const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
const clipPx = v => v < 0 ? 0 : v > 255 ? 255 : v;
/** Round num/den (den > 0) to nearest, halves away from zero. */
function roundDiv(num, den) {
  return num >= 0
    ? Math.floor((num + den / 2) / den)
    : -Math.floor((-num + den / 2) / den);
}
const transpose = A => A[0].map((_, j) => A.map(r => r[j]));
function matMul(A, B) {
  const n = A.length, m = B[0].length, k = B.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const row = new Array(m);
    for (let j = 0; j < m; j++) {
      let s = 0;
      for (let t = 0; t < k; t++) s += A[i][t] * B[t][j];
      row[j] = s;
    }
    out.push(row);
  }
  return out;
}

// ---------- transform pair (exact decoder mirror) ----------
//
// The normative inverse transform (as implemented by every decoder, e.g.
// FFmpeg ff_h264_idct_add) applies, per column then per row, the butterfly
//     z0=a+c; z1=a-c; z2=(b>>1)-d; z3=b+(d>>1)
//     -> [z0+z3, z1+z2, z1-z2, z0-z3]
// with block[0] += 32 beforehand and a final >>6. Call its (linear) matrix
// M. The forward core F = 8*M^-1 is, times 5, the integer matrix F5 below;
// F5*X*F5^T/25 is the exact transform-domain block U whose IDCT equals X
// (verified exhaustively on random blocks against the butterfly pair).

const F5 = [
  [10, 10, 10, 10],
  [16, 8, -8, -16],
  [10, -10, -10, 10],
  [8, -16, 16, -8],
];

// 4x4 Hadamard in the decoder's ordering (rows of the DC dequantizer).
const HD4 = [
  [1, 1, 1, 1],
  [1, 1, -1, -1],
  [1, -1, -1, 1],
  [1, -1, 1, -1],
];
const H2 = [[1, 1], [1, -1]];

function forwardU(X) {
  const P = matMul(F5, matMul(X, transpose(F5)));
  return P.map(row => row.map(v => Math.round(v / 25)));
}
const hadamard4 = M => matMul(HD4, matMul(M, HD4));
const hadamard2 = M => matMul(H2, matMul(M, H2));

function butterfly(v) {
  const z0 = v[0] + v[2];
  const z1 = v[0] - v[2];
  const z2 = (v[1] >> 1) - v[3];
  const z3 = v[1] + (v[3] >> 1);
  return [z0 + z3, z1 + z2, z1 - z2, z0 - z3];
}

/** Decoder inverse transform: dequantized U (4x4) -> residual (4x4). */
function idctResidual(U) {
  const b = U.map(r => r.slice());
  b[0][0] += 32;
  for (let j = 0; j < 4; j++) {
    const o = butterfly([b[0][j], b[1][j], b[2][j], b[3][j]]);
    b[0][j] = o[0]; b[1][j] = o[1]; b[2][j] = o[2]; b[3][j] = o[3];
  }
  const out = [];
  for (let i = 0; i < 4; i++) out.push(butterfly(b[i]).map(v => Math.floor(v / 64)));
  return out;
}

// ---------- quantization (decoder-matched) ----------
//
// Dequantization (spec 8.5.2 / FFmpeg init_dequant4_coeff_table): the
// multiplier for position (i,j) at QP is
//   DEQ_INIT[qp%6][cls] << (qp/6 + 2),  cls = (i&1) + (j&1),
// and the decoder stores U = (level*mult + 32) >> 6 before the IDCT.
// Inverting that gives the level encoder below.

const DEQ_INIT = [
  [10, 13, 16],
  [11, 14, 18],
  [13, 16, 20],
  [14, 18, 23],
  [16, 20, 25],
  [18, 23, 29],
];
const posClass = (i, j) => (i & 1) + (j & 1);
const qmulAt = (qp, i, j) => DEQ_INIT[qp % 6][posClass(i, j)] << ((qp / 6 | 0) + 2);
const dcQmul = qp => DEQ_INIT[qp % 6][0] << ((qp / 6 | 0) + 2);
// Levels are bounded only by the CAVLC escape coding (the writer throws
// beyond the spec's prefix range); this clamp is a loose safety net, well
// above anything reachable from 8-bit input at QP 0 (DC levels can reach
// ~6500 there, so a 2000 cap visibly clipped flat-field DCs at QP 0).
const MAX_LEVEL = 100000;

function quantizeAC(u, qp, i, j) {
  // Decoder-equivalent dequantization applies a x16 gain over the naive
  // (level*qmul+32)>>6 reading (calibrated against FFmpeg + x264 levels),
  // so the level step here is u*4/qmul with qmul = init << (qp/6 + 2).
  return clamp(roundDiv(u * 4, qmulAt(qp, i, j)), -MAX_LEVEL, MAX_LEVEL);
}
function dequantAC(level, qp, i, j) {
  return Math.floor((level * qmulAt(qp, i, j) + 2) / 4);
}

/** Luma DC: levels L s.t. the decoder's DC dequantizer yields forwardU(X)[0][0].
 *  (Empirically calibrated against FFmpeg + x264: the combined DC
 *  dequant/IDCT path applies a further x16 gain over the naive
 *  (H*L*H^T*qmul)>>8 reading, hence the plain division by qmul.)
 *  Coded scan order is DC_ZIGZAG (below); impulse probing against
 *  FFmpeg showed coded position j lands on Hadamard raster position
 *  DC_ZIGZAG[j] with no further permutation (the decoder's transposed
 *  buffer layout and quadrant-major block numbering cancel out). */
function lumaDcLevels(ut00, qp) {
  const q = dcQmul(qp);
  return hadamard4(ut00).map(row => row.map(v => clamp(roundDiv(v, q), -MAX_LEVEL, MAX_LEVEL)));
}
function lumaDcU(levels, qp) {
  const q = dcQmul(qp);
  // decoder-equivalent gain (see lumaDcLevels): (z*q*16 + 128) >> 8
  return hadamard4(levels).map(row => row.map(v => Math.floor((v * q + 8) / 16)));
}
/** Chroma DC: decoder-equivalent gain includes the same x16 factor as
 *  luma DC (calibrated against FFmpeg/x264), hence /16 vs the naive
 *  (H2*L*H2^T*qmul)>>7 reading. */
function chromaDcLevels(ut00, qp) {
  const q = dcQmul(qp);
  return hadamard2(ut00).map(row => row.map(v => clamp(roundDiv(v * 2, q), -MAX_LEVEL, MAX_LEVEL)));
}
function chromaDcU(levels, qp) {
  const q = dcQmul(qp);
  return hadamard2(levels).map(row => row.map(v => Math.floor(v * q / 8)));
}

// ---------- CAVLC residual writer ----------

// 4x4 zigzag scan: raster index (row*4+col) of the j-th coded coefficient
// for AC blocks. The tail order differs from the DC scan below because the
// decoder stores AC coefficients into its transposed block buffer while
// DC values go through the separate mb_luma_dc buffer + dequantizer
// scatter; both orders were verified empirically against FFmpeg
// (impulse and pattern probes; see DC_ZIGZAG).
const ZIGZAG = [0, 1, 4, 8, 5, 2, 3, 6, 12, 9, 7, 10, 13, 14, 11, 15];
// DC-block scan (normative zigzag): coded position j carries the
// Hadamard-domain coefficient at raster position DC_ZIGZAG[j].
const DC_ZIGZAG = [0, 1, 4, 8, 5, 2, 3, 6, 9, 12, 13, 10, 7, 11, 14, 15];

/**
 * Write one residual_block (spec 7.3.8.8, CAVLC decoding process 9.3).
 * Coefficients are transmitted highest-frequency first: trailing ones are
 * the leading +/-1s in that reversed order, and run_before codes walk from
 * the last nonzero coefficient downwards.
 * @param {BitWriter} w
 * @param {number[]} coeffs scan-order coefficients (index 0 = DC), length maxNum; for AC blocks pass the 15 non-DC coeffs in scan order
 * @param {number} maxNum 16 (full/DC block), 15 (AC block) or 4 (chroma DC)
 * @param {number} nC context (-1 for chroma DC)
 * @param {boolean} isChromaDc
 * @returns {number} totalCoeff (for neighbor nC tracking)
 */
export function writeResidualBlock(w, coeffs, maxNum, nC, isChromaDc = false) {
  // nonzero positions ascending in scan order
  const nzIdx = [];
  for (let i = 0; i < maxNum; i++) if ((coeffs[i] | 0) !== 0) nzIdx.push(i);
  const total = nzIdx.length;
  let t1 = 0;
  while (t1 < total && t1 < 3 && Math.abs(coeffs[nzIdx[total - 1 - t1]]) === 1) t1++;

  const ctxRow = nC === -1 ? 4 : NC_MAP[clamp(nC, 0, 17)];
  const tok = isChromaDc ? COEFF_TOKEN[4][total][t1] : COEFF_TOKEN[ctxRow][total][t1];
  w.write(tok[0], tok[1]);
  if (total === 0) return 0;

  const at = revIdx => coeffs[nzIdx[total - 1 - revIdx]]; // reversed-order level

  // trailing-one sign bits, highest-frequency first (0 = +1, 1 = -1)
  for (let i = 0; i < t1; i++) w.write(at(i) < 0 ? 1 : 0, 1);

  // remaining levels with spec-adaptive suffix length
  let suffixLength = (total > 10 && t1 < 3) ? 1 : 0;
  for (let i = t1; i < total; i++) {
    const v = at(i);
    let levelCode = v > 0 ? (v - 1) * 2 : (-v - 1) * 2 + 1;
    if (i === t1 && t1 < 3) levelCode -= 2;
    let prefix = levelCode >> suffixLength;
    let suffixSize = suffixLength;
    let suffix = levelCode - (prefix << suffixLength);
    if (prefix >= 14 && prefix < 30 && suffixLength === 0 && i === t1) {
      // first-level escape: 14 zeros, a 1, then 4 suffix bits (decoder adds base 14)
      prefix = 14;
      suffix = levelCode - 14;
      suffixSize = 4;
    } else if (prefix >= 15) {
      // Escape: level_prefix >= 15. The decoder computes
      //   code = base + (prefix>=16 ? (1<<(prefix-3))-4096 : 0) + suffix,
      // with suffix read in (prefix-3) bits and base = 15<<suffixLength
      // (30 for a first level with suffixLength 0: the +15 here mirrors
      // the decoder's base 30, its later +2 is handled by levelCode-=2).
      // Pick the smallest prefix whose suffix field holds the remainder.
      const base = (15 << suffixLength) + (i === t1 && t1 < 3 && suffixLength === 0 ? 15 : 0);
      let rem = levelCode - base;
      prefix = 15;
      while (prefix <= 28) {
        suffixSize = prefix - 3;
        suffix = rem - (prefix >= 16 ? (1 << suffixSize) - 4096 : 0);
        if (suffix >= 0 && suffix < (1 << suffixSize)) break;
        prefix++;
      }
      if (prefix > 28) throw new Error(`h264: level overflow (${levelCode}) — content too extreme for this QP`);
    }
    w.write((1 << suffixSize) | suffix, prefix + 1 + suffixSize);
    if (i === t1) {
      // after the first coded level the decoder sets suffixLength by magnitude
      suffixLength = Math.abs(v) > 3 ? 2 : 1;
    } else if (suffixLength === 0) {
      suffixLength = 1;
    } else {
      const threshold = 3 << (suffixLength - 1);
      if (Math.abs(v) > threshold && suffixLength < 6) suffixLength++;
    }
  }

  // total_zeros: zeros before the last nonzero coefficient in scan order
  const totalZeros = nzIdx[total - 1] - (total - 1);
  if (total < maxNum) {
    const tz = isChromaDc ? TOTAL_ZEROS_CHROMA_DC[total] : TOTAL_ZEROS[total];
    const entry = tz[totalZeros];
    w.write(entry[0], entry[1]);
  }

  // run_before: gaps between successive nonzero coefficients, top down
  let zerosLeft = totalZeros;
  for (let i = 0; i + 1 < total && zerosLeft > 0; i++) {
    const r = nzIdx[total - 1 - i] - nzIdx[total - 2 - i] - 1;
    const entry = RUN_BEFORE[ZEROS_LEFT_MAP[zerosLeft]][r];
    w.write(entry[0], entry[1]);
    zerosLeft -= r;
  }
  return total;
}

// ---------- color conversion (BT.601 limited range) ----------

function rgbToYuv(rgb, width, height, mbW, mbH) {
  const W16 = mbW * 16, H16 = mbH * 16;
  const Y = new Int16Array(W16 * H16);
  const U = new Int16Array(mbW * 8 * mbH * 8);
  const V = new Int16Array(mbW * 8 * mbH * 8);
  const at = (x, y) => {
    const xx = x < width ? x : width - 1;
    const yy = y < height ? y : height - 1;
    return (yy * width + xx) * 3;
  };
  for (let y = 0; y < H16; y++) {
    for (let x = 0; x < W16; x++) {
      const o = at(x, y);
      const r = rgb[o], g = rgb[o + 1], b = rgb[o + 2];
      Y[y * W16 + x] = clamp(((66 * r + 129 * g + 25 * b + 128) >> 8) + 16, 16, 235);
      if ((y & 1) === 0 && (x & 1) === 0) {
        let sr = 0, sg = 0, sb = 0;
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const o2 = at(x + dx, y + dy);
            sr += rgb[o2]; sg += rgb[o2 + 1]; sb += rgb[o2 + 2];
          }
        }
        sr >>= 2; sg >>= 2; sb >>= 2;
        const ci = (y >> 1) * (mbW * 8) + (x >> 1);
        U[ci] = clamp((((-38 * sr - 74 * sg + 112 * sb + 128) >> 8) + 128) | 0, 16, 240);
        V[ci] = clamp((((112 * sr - 94 * sg - 18 * sb + 128) >> 8) + 128) | 0, 16, 240);
      }
    }
  }
  return { Y, U, V, W16, H16, CW: mbW * 8, CH: mbH * 8 };
}

// ---------- headers ----------

const CHROMA_QP_TABLE = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
  22, 23, 24, 25, 26, 27, 28, 29, 29, 30, 31, 32, 32, 33, 33, 34, 34, 35, 35,
  36, 36, 36, 37, 37, 37, 38, 38, 38, 39, 39, 39, 39,
];
function chromaQp(qp) { return CHROMA_QP_TABLE[clamp(qp, 0, 51)]; }

function levelIdcFor(mbCount) {
  if (mbCount <= 1620) return 30;
  if (mbCount <= 8704) return 40;
  return 50;
}

function writeSps({ mbW, mbH, fps, width, height }) {
  const w = new BitWriter();
  w.write(66, 8);        // profile_idc: baseline
  w.write(0xc0, 8);      // constraint_set0_flag + constraint_set1_flag
  w.write(levelIdcFor(mbW * mbH), 8);
  w.ue(0);               // seq_parameter_set_id
  w.ue(4);               // log2_max_frame_num_minus4 -> frame_num u(8)
  w.ue(2);               // pic_order_cnt_type = 2 (derived from frame_num)
  w.ue(0);               // max_num_ref_frames (all-intra stream: no references)
  w.bit(0);              // gaps_in_frame_num_value_allowed_flag
  w.ue(mbW - 1);         // pic_width_in_mbs_minus1
  w.ue(mbH - 1);         // pic_height_in_map_units_minus1
  w.bit(1);              // frame_mbs_only_flag
  w.bit(1);              // direct_8x8_inference_flag
  // 4:2:0 frame cropping units are 2 samples (frame_mbs_only_flag = 1)
  const cropRight = (mbW * 16 - width) >> 1;
  const cropBottom = (mbH * 16 - height) >> 1;
  if (cropRight || cropBottom) {
    w.bit(1);            // frame_cropping_flag
    w.ue(0); w.ue(cropRight); w.ue(0); w.ue(cropBottom);
  } else w.bit(0);
  w.bit(1);              // vui_parameters_present_flag
  w.bit(1);              // aspect_ratio_info_present_flag
  w.write(1, 8);         // aspect_ratio_idc = 1 (square pixels)
  w.bit(0);              // overscan_info_present_flag
  w.bit(0);              // video_signal_type_present_flag
  w.bit(0);              // chroma_loc_info_present_flag
  w.bit(1);              // timing_info_present_flag
  w.write(1000, 32);     // num_units_in_tick
  w.write(Math.round(fps * 2000) >>> 0, 32); // time_scale (fps = ts / (2*units))
  w.bit(1);              // fixed_frame_rate_flag
  w.bit(0);              // nal_hrd_parameters_present_flag
  w.bit(0);              // vcl_hrd_parameters_present_flag
  w.bit(0);              // pic_struct_present_flag
  w.bit(0);              // bitstream_restriction_flag
  w.trailing();
  return nal(3, 7, w.buffer());
}

function writePps() {
  const w = new BitWriter();
  w.ue(0);        // pic_parameter_set_id
  w.ue(0);        // seq_parameter_set_id
  w.bit(0);       // entropy_coding_mode_flag = CAVLC
  w.bit(0);       // bottom_field_pic_order_in_frame_present_flag
  w.ue(0);        // num_slice_groups_minus1
  w.ue(0);        // num_ref_idx_l0_default_active_minus1
  w.ue(0);        // num_ref_idx_l1_default_active_minus1
  w.bit(0);       // weighted_pred_flag
  w.write(0, 2);  // weighted_bipred_idc
  w.se(0);        // pic_init_qp_minus26
  w.se(0);        // pic_init_qs_minus26
  w.se(0);        // chroma_qp_index_offset
  w.bit(1);       // deblocking_filter_control_present_flag
  w.bit(0);       // constrained_intra_pred_flag
  w.bit(0);       // redundant_pic_cnt_present_flag
  w.trailing();
  return nal(3, 8, w.buffer());
}

// ---------- frame encoding ----------

function combineNc(nA, nB) {
  if (nA === null && nB === null) return 0;
  if (nB === null) return nA;
  if (nA === null) return nB;
  return (nA + nB + 1) >> 1;
}

// Luma AC coding order: quadrant-major (matches decoder block indexing).
const LUMA_ORDER = [];
for (let qy = 0; qy < 2; qy++) for (let qx = 0; qx < 2; qx++) {
  for (let sy = 0; sy < 2; sy++) for (let sx = 0; sx < 2; sx++) {
    LUMA_ORDER.push([qx * 2 + sx, qy * 2 + sy]);
  }
}

function encodeFrame(yuv, { qp, qpc, frameNum, idrPicId, mbW, mbH }) {
  const w = new BitWriter();
  const { Y: origY, U: origU, V: origV, W16, CW } = yuv;
  const reconY = new Int16Array(origY.length);
  const reconU = new Int16Array(origU.length);
  const reconV = new Int16Array(origV.length);
  const reconC = [reconU, reconV];
  const origC = [origU, origV];
  // totalCoeff (AC blocks) per MB, for nC neighbor contexts
  const lumaAcNz = new Int16Array(mbW * mbH * 16);
  const chromaAcNz = new Int16Array(mbW * mbH * 8); // [mb][comp][4]

  // --- IDR slice header ---
  w.ue(0);                        // first_mb_in_slice
  w.ue(7);                        // slice_type = I (all slices)
  w.ue(0);                        // pic_parameter_set_id
  w.write(frameNum & 0xff, 8);    // frame_num u(8)
  w.ue(idrPicId);                 // idr_pic_id
  w.bit(0);                       // no_output_of_prior_pics_flag
  w.bit(0);                       // long_term_reference_flag
  w.se(qp - 26);                  // slice_qp_delta
  w.ue(1);                        // disable_deblocking_filter_idc = 1 (disabled)

  const empty4 = () => [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];

  for (let mby = 0; mby < mbH; mby++) {
    for (let mbx = 0; mbx < mbW; mbx++) {
      const mbIdx = mby * mbW + mbx;
      const x0 = mbx * 16, y0 = mby * 16;
      const hasL = mbx > 0, hasT = mby > 0;

      // --- luma prediction: Intra16x16 DC from reconstructed neighbors ---
      let predY;
      if (hasL && hasT) {
        let s = 0;
        for (let i = 0; i < 16; i++) s += reconY[(y0 - 1) * W16 + x0 + i] + reconY[(y0 + i) * W16 + x0 - 1];
        predY = (s + 16) >> 5;
      } else if (hasT) {
        let s = 0;
        for (let i = 0; i < 16; i++) s += reconY[(y0 - 1) * W16 + x0 + i];
        predY = (s + 8) >> 4;
      } else if (hasL) {
        let s = 0;
        for (let i = 0; i < 16; i++) s += reconY[(y0 + i) * W16 + x0 - 1];
        predY = (s + 8) >> 4;
      } else predY = 128;

      // --- luma transform/quantize (per 4x4 block, raster storage) ---
      const lumaUt = [];    // forward-U per block [by*4+bx]
      const lumaAc = [];    // AC levels per block
      const dcTarget = empty4();
      for (let by = 0; by < 4; by++) {
        for (let bx = 0; bx < 4; bx++) {
          const X = [];
          for (let r = 0; r < 4; r++) {
            const row = [];
            for (let c = 0; c < 4; c++) row.push(origY[(y0 + by * 4 + r) * W16 + x0 + bx * 4 + c] - predY);
            X.push(row);
          }
          const U = forwardU(X);
          lumaUt.push(U);
          dcTarget[by][bx] = U[0][0];
          const L = empty4();
          for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
            if (i === 0 && j === 0) continue;
            L[i][j] = quantizeAC(U[i][j], qp, i, j);
          }
          lumaAc.push(L);
        }
      }
      const lumaDcLv = lumaDcLevels(dcTarget, qp);
      const lumaDcVals = lumaDcU(lumaDcLv, qp);

      // --- chroma prediction (DC, per-quadrant) + transform/quantize ---
      const chroma = []; // per comp: { predQ, ac[4], dcLv, dcU }
      for (let comp = 0; comp < 2; comp++) {
        const cx0 = mbx * 8, cy0 = mby * 8;
        const R = reconC[comp], O = origC[comp];
        const top = [], left = [];
        for (let i = 0; i < 8; i++) {
          top.push(hasT ? R[(cy0 - 1) * CW + cx0 + i] : 0);
          left.push(hasL ? R[(cy0 + i) * CW + cx0 - 1] : 0);
        }
        const sT0 = top[0] + top[1] + top[2] + top[3];
        const sT1 = top[4] + top[5] + top[6] + top[7];
        const sL0 = left[0] + left[1] + left[2] + left[3];
        const sL1 = left[4] + left[5] + left[6] + left[7];
        let predQ;
        if (hasL && hasT) {
          predQ = [[(sL0 + sT0 + 4) >> 3, (sT1 + 2) >> 2], [(sL1 + 2) >> 2, (sT1 + sL1 + 4) >> 3]];
        } else if (hasT) {
          const a = (sT0 + 2) >> 2, b = (sT1 + 2) >> 2;
          predQ = [[a, b], [a, b]];
        } else if (hasL) {
          const a = (sL0 + 2) >> 2, b = (sL1 + 2) >> 2;
          predQ = [[a, a], [b, b]];
        } else {
          predQ = [[128, 128], [128, 128]];
        }
        const ac = [];
        const dt = [[0, 0], [0, 0]];
        for (let by = 0; by < 2; by++) {
          for (let bx = 0; bx < 2; bx++) {
            const X = [];
            for (let r = 0; r < 4; r++) {
              const row = [];
              for (let c = 0; c < 4; c++) row.push(O[(cy0 + by * 4 + r) * CW + cx0 + bx * 4 + c] - predQ[by][bx]);
              X.push(row);
            }
            const U = forwardU(X);
            dt[by][bx] = U[0][0];
            const L = empty4();
            for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
              if (i === 0 && j === 0) continue;
              L[i][j] = quantizeAC(U[i][j], qpc, i, j);
            }
            ac.push(L);
          }
        }
        const dcLv = chromaDcLevels(dt, qpc);
        chroma.push({ predQ, ac, dcLv, dcU: chromaDcU(dcLv, qpc) });
      }

      // --- macroblock header: mb_type 23 = I16x16, cbpLuma 15, cbpChroma 2 ---
      w.ue(23);
      w.ue(0);   // intra_chroma_pred_mode = DC
      w.se(0);   // mb_qp_delta

      // --- luma DC block ---
      const dcCoeffs = DC_ZIGZAG.map(zi => lumaDcLv[(zi / 4) | 0][zi % 4]);
      // DC-block nC neighbors (spec 8.5.11 via scan8 adjacency of block 0):
      // left = left-MB raster block (3,0) [=index 3], top = top-MB (0,3) [=12].
      const dcNc = combineNc(
        hasL ? lumaAcNz[(mbIdx - 1) * 16 + 3] : null,
        hasT ? lumaAcNz[(mbIdx - mbW) * 16 + 12] : null);
      writeResidualBlock(w, dcCoeffs, 16, dcNc, false);

      // --- luma AC blocks (quadrant-major coding order) ---
      for (const [bx, by] of LUMA_ORDER) {
        const L = lumaAc[by * 4 + bx];
        const coeffs = [];
        for (let k = 1; k < 16; k++) {
          const zi = ZIGZAG[k];
          coeffs.push(L[(zi / 4) | 0][zi % 4]);
        }
        const nC = combineNc(
          bx > 0 ? lumaAcNz[mbIdx * 16 + by * 4 + bx - 1]
            : (hasL ? lumaAcNz[(mbIdx - 1) * 16 + by * 4 + 3] : null),
          by > 0 ? lumaAcNz[mbIdx * 16 + (by - 1) * 4 + bx]
            : (hasT ? lumaAcNz[(mbIdx - mbW) * 16 + 12 + bx] : null));
        lumaAcNz[mbIdx * 16 + by * 4 + bx] = writeResidualBlock(w, coeffs, 15, nC, false);
      }

      // --- chroma DC blocks (Cb, Cr; fixed nC = -1 context) ---
      for (let comp = 0; comp < 2; comp++) {
        const d = chroma[comp].dcLv;
        writeResidualBlock(w, [d[0][0], d[0][1], d[1][0], d[1][1]], 4, -1, true);
      }
      // --- chroma AC blocks (Cb raster, then Cr raster) ---
      for (let comp = 0; comp < 2; comp++) {
        const d = chroma[comp];
        for (let by = 0; by < 2; by++) {
          for (let bx = 0; bx < 2; bx++) {
            const L = d.ac[by * 2 + bx];
            const coeffs = [];
            for (let k = 1; k < 16; k++) {
              const zi = ZIGZAG[k];
              coeffs.push(L[(zi / 4) | 0][zi % 4]);
            }
            const slot = mbIdx * 8 + comp * 4;
            const nC = combineNc(
              bx > 0 ? chromaAcNz[slot + by * 2 + bx - 1]
                : (hasL ? chromaAcNz[(mbIdx - 1) * 8 + comp * 4 + by * 2 + 1] : null),
              by > 0 ? chromaAcNz[slot + (by - 1) * 2 + bx]
                : (hasT ? chromaAcNz[(mbIdx - mbW) * 8 + comp * 4 + 2 + bx] : null));
            chromaAcNz[slot + by * 2 + bx] = writeResidualBlock(w, coeffs, 15, nC, false);
          }
        }
      }

      // --- reconstruction (decoder-exact) for intra prediction references ---
      const buildU = (acLevels, dcUval, q) => {
        const U = empty4();
        U[0][0] = dcUval;
        for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
          if (i === 0 && j === 0) continue;
          U[i][j] = dequantAC(acLevels[i][j], q, i, j);
        }
        return U;
      };
      for (let by = 0; by < 4; by++) {
        for (let bx = 0; bx < 4; bx++) {
          const resid = idctResidual(buildU(lumaAc[by * 4 + bx], lumaDcVals[by][bx], qp));
          for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
            reconY[(y0 + by * 4 + r) * W16 + x0 + bx * 4 + c] = clipPx(predY + resid[r][c]);
          }
        }
      }
      for (let comp = 0; comp < 2; comp++) {
        const d = chroma[comp];
        const R = reconC[comp];
        const cx0 = mbx * 8, cy0 = mby * 8;
        for (let by = 0; by < 2; by++) {
          for (let bx = 0; bx < 2; bx++) {
            const resid = idctResidual(buildU(d.ac[by * 2 + bx], d.dcU[by][bx], qpc));
            for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
              R[(cy0 + by * 4 + r) * CW + cx0 + bx * 4 + c] = clipPx(d.predQ[by][bx] + resid[r][c]);
            }
          }
        }
      }
    }
  }
  w.trailing();
  return w.buffer();
}

// ---------- public API ----------

/**
 * Encode RGB frames to an H.264 elementary stream. Every frame is an
 * independent IDR slice, so the stream is seekable at any frame.
 * @param {Uint8Array[]} rgbFrames width*height*3 bytes each
 * @param {object} options { width, height, fps = 30, qp = 26 }
 * @returns {{ sps: Buffer, pps: Buffer, slices: Buffer[], width, height, fps, qp }}
 */
export function encodeH264(rgbFrames, { width, height, fps = 30, qp = 26 } = {}) {
  if (!Array.isArray(rgbFrames) || rgbFrames.length === 0) throw new Error('encodeH264: supply at least one RGB frame');
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`encodeH264: width/height must be positive integers, got ${width}x${height}`);
  }
  if (!Number.isFinite(fps) || fps <= 0) throw new Error(`encodeH264: fps must be positive, got ${fps}`);
  if (!Number.isInteger(qp) || qp < 0 || qp > 51) throw new Error(`encodeH264: qp must be an integer 0..51, got ${qp}`);
  const frameBytes = width * height * 3;
  for (const f of rgbFrames) {
    if (!f || f.length !== frameBytes) throw new Error(`encodeH264: each frame must be ${frameBytes} bytes (width*height*3)`);
  }
  const mbW = Math.ceil(width / 16), mbH = Math.ceil(height / 16);
  const sps = writeSps({ mbW, mbH, fps, width, height });
  const pps = writePps();
  const qpc = chromaQp(qp);
  const slices = [];
  for (let f = 0; f < rgbFrames.length; f++) {
    const yuv = rgbToYuv(rgbFrames[f], width, height, mbW, mbH);
    const rbsp = encodeFrame(yuv, { qp, qpc, frameNum: f & 0xff, idrPicId: f, mbW, mbH });
    slices.push(nal(3, 5, rbsp)); // IDR slice, reference
  }
  return { sps, pps, slices, width, height, fps, qp };
}

/** Annex-B byte stream (start-code delimited) — useful for direct probing. */
export function annexB({ sps, pps, slices }) {
  const sc = Buffer.from([0, 0, 0, 1]);
  return Buffer.concat([sc, sps, sc, pps, ...slices.map(s => Buffer.concat([sc, s]))]);
}
