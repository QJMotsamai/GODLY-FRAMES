import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeH264, annexB, writeResidualBlock } from '../src/render/h264.js';
import { muxMp4Avc, parseTopLevelBoxes } from '../src/render/mp4.js';
import { encodeVideo, inspectMp4, probeEncoders } from '../src/render/encoders.js';

function frame(w, h, t = 0) {
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 3;
    rgb[o] = (x * 3 + t * 40) & 255;
    rgb[o + 1] = (y * 5 + t * 17) & 255;
    rgb[o + 2] = (x + y + t * 90) & 255;
  }
  return rgb;
}
const solid = (w, h, v) => {
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) { rgb[i * 3] = v[0]; rgb[i * 3 + 1] = v[1]; rgb[i * 3 + 2] = v[2]; }
  return rgb;
};

// Minimal RBSP bit reader for structural SPS checks (no external tools).
function rbspBits(nal) {
  const out = [];
  let zeros = 0;
  for (let i = 1; i < nal.length; i++) { // skip NAL header
    const b = nal[i];
    if (zeros === 2 && b === 3) { zeros = 0; continue; }
    out.push(b);
    zeros = b === 0 ? zeros + 1 : 0;
  }
  return out.map(b => b.toString(2).padStart(8, '0')).join('');
}
class BR {
  constructor(bits) { this.bits = bits; this.p = 0; }
  u(n) { const v = n ? parseInt(this.bits.slice(this.p, this.p + n), 2) : 0; this.p += n; return v; }
  ue() {
    let z = 0;
    while (this.bits[this.p] === '0') { z++; this.p++; }
    this.p++;
    const v = (1 << z) - 1 + this.u(z);
    return v;
  }
}
function parseSps(sps) {
  const br = new BR(rbspBits(sps));
  const profile = br.u(8), constraint = br.u(8), level = br.u(8);
  const id = br.ue();
  const log2MaxFrameNumMinus4 = br.ue();
  const pocType = br.ue();
  const maxRef = br.ue();
  const gaps = br.u(1);
  const widthMbs = br.ue() + 1;
  const heightMap = br.ue() + 1;
  const frameMbsOnly = br.u(1);
  br.u(1); // direct_8x8
  const crop = br.u(1);
  const cropVals = crop ? [br.ue(), br.ue(), br.ue(), br.ue()] : null;
  const vui = br.u(1);
  let timing = null;
  if (vui) {
    if (br.u(1)) br.u(8); // aspect ratio idc
    br.u(1); br.u(1); br.u(1); // overscan, video signal, chroma loc
    if (br.u(1)) timing = { units: br.u(32), scale: br.u(32), fixed: br.u(1) };
  }
  return { profile, constraint, level, id, log2MaxFrameNumMinus4, pocType, maxRef, gaps, widthMbs, heightMap, frameMbsOnly, cropVals, timing };
}

test('h264: SPS is baseline profile with expected geometry and VUI timing', () => {
  const enc = encodeH264([frame(64, 48)], { width: 64, height: 48, fps: 24, qp: 26 });
  const s = parseSps(enc.sps);
  assert.equal(s.profile, 66);
  assert.equal(s.constraint, 0xc0);
  assert.equal(s.log2MaxFrameNumMinus4, 4);
  assert.equal(s.pocType, 2);
  assert.equal(s.maxRef, 0, 'all-intra stream references no frames');
  assert.equal(s.widthMbs, 4);
  assert.equal(s.heightMap, 3);
  assert.equal(s.frameMbsOnly, 1);
  assert.equal(s.cropVals, null);
  assert.deepEqual(s.timing, { units: 1000, scale: 48000, fixed: 1 });
  // Odd sizes carry crop units instead.
  const odd = parseSps(encodeH264([frame(50, 34)], { width: 50, height: 34, fps: 30 }).sps);
  assert.equal(odd.widthMbs, 4);
  assert.deepEqual(odd.cropVals, [0, 7, 0, 7]); // (64-50)/2, (48-34)/2
});

test('h264: NAL types, one IDR slice per frame, deterministic output', () => {
  const frames = [solid(32, 32, [200, 40, 90]), frame(32, 32, 1), solid(32, 32, [0, 0, 0])];
  const a = encodeH264(frames, { width: 32, height: 32, fps: 24, qp: 26 });
  const b = encodeH264(frames, { width: 32, height: 32, fps: 24, qp: 26 });
  assert.equal(a.sps[0] & 31, 7);
  assert.equal(a.pps[0] & 31, 8);
  assert.equal(a.slices.length, 3);
  for (const s of a.slices) assert.equal(s[0] & 31, 5, 'IDR slice');
  assert.ok(annexB(a).equals(annexB(b)), 'identical pixels must give byte-identical stream');
  const c = encodeH264(frames, { width: 32, height: 32, fps: 24, qp: 40 });
  assert.ok(!annexB(a).equals(annexB(c)), 'different QP must change the stream');
  // Annex-B framing: SPS is the first NAL after the first start code.
  const ab = annexB(a);
  assert.deepEqual([...ab.subarray(0, 4)], [0, 0, 0, 1]);
  assert.equal(ab[4], a.sps[0]);
});

test('h264: input validation', () => {
  assert.throws(() => encodeH264([], { width: 16, height: 16 }), /at least one/);
  assert.throws(() => encodeH264([new Uint8Array(10)], { width: 16, height: 16 }), /bytes/);
  assert.throws(() => encodeH264([solid(16, 16, [0, 0, 0])], { width: 16, height: 16, qp: 52 }), /qp/);
  assert.throws(() => muxMp4Avc([], { sps: Buffer.alloc(4), pps: Buffer.alloc(2), width: 16, height: 16 }), /at least one/);
});

test('h264: CAVLC zero block is the single-bit (0,0) token', () => {
  const chunks = [];
  const w = { write(v, b) { chunks.push([v, b]); } };
  assert.equal(writeResidualBlock(w, new Array(16).fill(0), 16, 0, false), 0);
  assert.deepEqual(chunks, [[1, 1]]);
  const chunks2 = [];
  const w2 = { write(v, b) { chunks2.push([v, b]); } };
  assert.equal(writeResidualBlock(w2, [0, 0, 0, 0], 4, -1, true), 0);
  assert.deepEqual(chunks2, [[1, 2]], 'chroma DC (0,0) token is 01 (spec Table 9-6)');
});

test('mp4-avc: avc1 sample entry, avcC, length-prefixed samples, chunk offsets', () => {
  const frames = [solid(32, 32, [255, 0, 0]), frame(32, 32, 2)];
  const enc = encodeH264(frames, { width: 32, height: 32, fps: 24, qp: 26 });
  const mp4 = muxMp4Avc(enc.slices, { sps: enc.sps, pps: enc.pps, width: 32, height: 32, fps: 24 });
  const again = muxMp4Avc(enc.slices, { sps: enc.sps, pps: enc.pps, width: 32, height: 32, fps: 24 });
  assert.ok(mp4.equals(again), 'muxing must be deterministic');
  const boxes = parseTopLevelBoxes(mp4);
  assert.deepEqual(boxes.map(b => b.type), ['ftyp', 'moov', 'mdat']);
  assert.equal(boxes.reduce((n, b) => n + b.size, 0), mp4.length);
  // 'avc1' appears first as an ftyp compatible brand, then as the sample
  // entry box type; the avcC must carry our exact SPS/PPS NALs.
  const entryAt = mp4.indexOf('avc1', 32);
  assert.ok(entryAt > 0, 'avc1 sample entry present');
  const avccAt = mp4.indexOf('avcC', entryAt);
  assert.ok(avccAt > entryAt, 'avcC after avc1 entry header');
  assert.ok(mp4.subarray(avccAt + 4).includes(enc.sps.subarray(4)), 'avcC embeds SPS bytes');
  assert.ok(mp4.subarray(avccAt + 4).includes(enc.pps), 'avcC embeds PPS NAL');
  // mdat payload is exactly the length-prefixed samples back to back.
  const mdat = boxes[2];
  const payload = mp4.length - (mdat.start + 8);
  const expect = enc.slices.reduce((n, s) => n + 4 + s.length, 0);
  assert.equal(payload, expect);
  let p = mdat.start + 8;
  for (const s of enc.slices) {
    assert.equal(mp4.readUInt32BE(p), s.length, 'sample NAL length prefix');
    assert.ok(mp4.subarray(p + 4, p + 4 + s.length).equals(s), 'sample NAL payload round-trips');
    p += 4 + s.length;
  }
  assert.equal(p, mp4.length);
});

test('encoders: mp4+h264 dispatch is native, valid, and guarded', () => {
  const frames = [frame(32, 32, 0), frame(32, 32, 1)];
  const res = encodeVideo(frames, { format: 'mp4', encoder: 'h264', width: 32, height: 32, fps: 24, qp: 26 });
  assert.equal(res.container, 'mp4-h264');
  assert.equal(res.encoder, 'native-h264');
  assert.ok(inspectMp4(res.data).valid);
  // ...and equals the manual encodeH264 + muxMp4Avc path byte for byte.
  const enc = encodeH264(frames, { width: 32, height: 32, fps: 24, qp: 26 });
  const manual = muxMp4Avc(enc.slices, { sps: enc.sps, pps: enc.pps, width: 32, height: 32, fps: 24 });
  assert.ok(res.data.equals(manual));
  assert.throws(() => encodeVideo(frames, { format: 'gif', encoder: 'h264', width: 32, height: 32 }), /only available with format "mp4"/);
  assert.equal(probeEncoders().native.h264, true);
});
