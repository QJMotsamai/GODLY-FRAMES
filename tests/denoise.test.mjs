import test from 'node:test';
import assert from 'node:assert/strict';
import { denoiseLinear } from '../src/render/denoise.js';

test('denoiseLinear is deterministic and preserves a sharp edge', () => {
  const w = 16, h = 16, rgb = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 3;
    const base = x < 8 ? 0.2 : 2.0;
    // Deterministic ±0.08 alternating noise, same for both channels.
    const n = ((x * 7 + y * 13) % 2 ? 0.08 : -0.08);
    rgb[o] = base + n; rgb[o + 1] = base + n; rgb[o + 2] = base + n;
  }
  const a = denoiseLinear(rgb, w, h);
  const b = denoiseLinear(rgb, w, h);
  assert.deepEqual(a, b, 'same input must produce identical output');

  const mad = (src) => {
    let sum = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 3;
      sum += Math.abs(src[o] - (x < 8 ? 0.2 : 2.0));
    }
    return sum / (w * h);
  };
  assert.ok(mad(a) < mad(rgb) * 0.5, 'noise should be strongly reduced');
  // Edge contrast (mean difference across x=7|8) stays high.
  let edge = 0;
  for (let y = 0; y < h; y++) {
    edge += a[(y * w + 8) * 3] - a[(y * w + 7) * 3];
  }
  assert.ok(edge / h > 1.4, 'edge contrast should be preserved');
});

test('denoiseLinear suppresses fireflies', () => {
  const w = 8, h = 8, rgb = new Float32Array(w * h * 3).fill(1);
  rgb[(4 * w + 4) * 3] = 500;
  const out = denoiseLinear(rgb, w, h, { firefly: 10 });
  const o = (4 * w + 4) * 3;
  const lum = out[o] * 0.2126 + out[o + 1] * 0.7152 + out[o + 2] * 0.0722;
  assert.ok(lum <= 10.2, 'firefly luminance must be clamped');
});
