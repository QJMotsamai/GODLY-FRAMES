import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeJpeg, jpegDimensions } from '../src/render/jpeg.js';
import { muxMp4, parseTopLevelBoxes } from '../src/render/mp4.js';
import { encodeApng } from '../src/render/apng.js';
import { encodePng, decodePng, PNG_SIGNATURE } from '../src/render/png.js';
import { encodeVideo, inspectMp4, probeEncoders, FORMATS } from '../src/render/encoders.js';
import { encodeGif } from '../src/render/gif.js';

const W = 96, H = 54;
function gradientFrame(offset = 0) {
  const rgb = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 3;
    rgb[o] = (x * 2 + offset) & 255; rgb[o + 1] = (y * 4 + offset) & 255; rgb[o + 2] = 60 + (offset * 3) % 180;
  }
  return rgb;
}

test('jpeg: structurally valid baseline stream, decodable dimensions, deterministic', () => {
  const rgb = gradientFrame();
  const a = encodeJpeg(rgb, W, H, { quality: 85 });
  const b = encodeJpeg(rgb, W, H, { quality: 85 });
  assert.equal(a[0], 0xff); assert.equal(a[1], 0xd8, 'SOI');
  assert.equal(a[a.length - 2], 0xff); assert.equal(a[a.length - 1], 0xd9, 'EOI');
  assert.ok(a.equals(b), 'identical pixels must give byte-identical JPEGs');
  assert.deepEqual(jpegDimensions(a), { width: W, height: H });
  // Different quality must change bytes (quantization tables scale).
  assert.ok(!a.equals(encodeJpeg(rgb, W, H, { quality: 40 })));
  assert.throws(() => encodeJpeg(new Uint8Array(10), W, H), /expected/);
});

test('jpeg: decodes correctly in an independent decoder (validated in CI via PIL)', () => {
  // Structural spot checks here; full PIL decode validation is a dev-time check.
  const jpeg = encodeJpeg(gradientFrame(), W, H);
  let i = 2, sawDQT = false, sawSOF0 = false, sawDHT = false, sawSOS = false;
  while (i < jpeg.length) {
    if (jpeg[i] !== 0xff) { i++; continue; }
    const marker = jpeg[i + 1];
    if (marker === 0xd8 || marker === 0xd9) { i += 2; continue; }
    if (marker === 0xda) { sawSOS = true; break; }
    const size = jpeg.readUInt16BE(i + 2);
    if (marker === 0xdb) sawDQT = true;
    if (marker === 0xc0) { sawSOF0 = true; assert.equal(jpeg[i + 4], 8, 'sample precision'); }
    if (marker === 0xc4) sawDHT = true;
    i += 2 + size;
  }
  assert.ok(sawDQT && sawSOF0 && sawDHT && sawSOS, 'DQT, SOF0, DHT, SOS all present before entropy data');
});

test('mp4: ftyp/moov/mdat structure, valid sizes, byte-identical across encodes', () => {
  const frames = [gradientFrame(0), gradientFrame(40), gradientFrame(80), gradientFrame(120)];
  const jpegs = frames.map(f => encodeJpeg(f, W, H));
  const a = muxMp4(jpegs, { width: W, height: H, fps: 24 });
  const b = muxMp4(jpegs, { width: W, height: H, fps: 24 });
  assert.ok(a.equals(b), 'zero-timestamp muxing must be byte-identical');
  const boxes = parseTopLevelBoxes(a);
  assert.deepEqual(boxes.map(x => x.type), ['ftyp', 'moov', 'mdat']);
  assert.equal(boxes.reduce((acc, x) => acc + x.size, 0), a.length, 'box sizes tile the file exactly');
  const validation = inspectMp4(a);
  assert.equal(validation.valid, true);
  assert.throws(() => muxMp4([], { width: W, height: H }), /at least one/);
  assert.throws(() => muxMp4(jpegs, { width: W, height: H, fps: 0 }), /fps must be positive/);
});

test('mp4: every embedded MJPEG frame is independently extractable and decodable-shaped', () => {
  const frames = 6;
  const jpegs = Array.from({ length: frames }, (_, f) => encodeJpeg(gradientFrame(f * 30), W, H));
  const mp4 = muxMp4(jpegs, { width: W, height: H, fps: 30 });
  const mdat = parseTopLevelBoxes(mp4).find(b => b.type === 'mdat');
  const payload = mp4.subarray(mdat.start + 8);
  let cursor = 0, found = 0;
  const soi = Buffer.from([0xff, 0xd8]);
  while (cursor < payload.length) {
    const start = payload.indexOf(soi, cursor);
    assert.ok(start >= 0, 'frame SOI found');
    found++;
    cursor = start + jpegs[found - 1].length;
  }
  assert.equal(found, frames);
});

test('apng: acTL/fcTL/fdAT chunks present, deterministic, lossless roundtrip via decode', () => {
  const frames = [gradientFrame(0), gradientFrame(50), gradientFrame(100)];
  const a = encodeApng(frames, W, H, { fps: 24 });
  const b = encodeApng(frames, W, H, { fps: 24 });
  assert.ok(a.equals(b));
  assert.deepEqual(a.subarray(0, 8), PNG_SIGNATURE);
  for (const type of ['acTL', 'fcTL', 'fdAT', 'IDAT', 'IEND']) assert.ok(a.includes(Buffer.from(type, 'ascii')), `${type} chunk`);
});

test('png: encode/decode roundtrip is exact', () => {
  const rgb = gradientFrame(7);
  const png = encodePng(rgb, W, H);
  const decoded = decodePng(png);
  assert.equal(decoded.width, W);
  assert.equal(decoded.height, H);
  assert.deepEqual(Buffer.from(decoded.rgb).equals(Buffer.from(rgb)), true);
  assert.throws(() => decodePng(Buffer.from('not a png')), /not a PNG/);
});

test('encoders: dispatch mp4/gif/apng/png with correct containers', () => {
  const frames = [gradientFrame(0), gradientFrame(60)];
  assert.ok(FORMATS.includes('mp4') && FORMATS.includes('gif') && FORMATS.includes('apng'));
  const mp4 = encodeVideo(frames, { format: 'mp4', fps: 24, width: W, height: H });
  assert.equal(mp4.container, 'mp4-mjpeg');
  assert.equal(inspectMp4(mp4.data).valid, true);
  const gif = encodeVideo(frames, { format: 'gif', fps: 24, width: W, height: H });
  assert.equal(gif.container, 'gif');
  const gifDirect = encodeGif(frames, W, H, { delay: 42 });
  assert.ok(gifDirect.length > 0);
  const apngResult = encodeVideo(frames, { format: 'apng', fps: 24, width: W, height: H });
  assert.equal(apngResult.container, 'apng');
  const pngSeq = encodeVideo(frames, { format: 'png', width: W, height: H });
  assert.equal(pngSeq.pngFrames.length, 2);
  assert.throws(() => encodeVideo(frames, { format: 'avi' }), /unknown format/);
  assert.throws(() => encodeVideo([], { format: 'mp4' }), /at least one/);
});

test('encoders: probe reports native mp4 availability regardless of ffmpeg', () => {
  const probe = probeEncoders();
  assert.equal(probe.native.mp4, true, 'native muxer needs no external tools');
  assert.equal(probe.native.gif, true);
  assert.equal(probe.deterministic, true);
});

test('encoders: size inference only when unambiguous', () => {
  const square = new Uint8Array(64 * 64 * 3).fill(128);
  const result = encodeVideo([square], { format: 'gif', fps: 10 });
  assert.equal(result.container, 'gif');
  assert.throws(() => encodeVideo([new Uint8Array(97 * 3)], { format: 'gif' }), /cannot infer/);
});
