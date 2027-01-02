/**
 * Deterministic, variance-guided edge-preserving CPU denoiser for Monte Carlo
 * radiance buffers.
 *
 * A 4-level à-trous wavelet filter (B3-spline 5x5 kernel, steps 1/2/4/8) whose
 * edge-stopping weight is scaled by the local 3x3 luminance variance. Flat,
 * noisy regions are smoothed aggressively; strong edges (silhouettes, specular
 * highlights) are preserved. Operates on linear Float32 RGB before tone
 * mapping. No randomness, no dependencies, same input => same output.
 */
import { clamp } from '../core/math.js';

const KERNEL = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16];

function localVariance(src, width, height) {
  const varOut = new Float32Array(width * height);
  const lum = (x, y) => {
    const o = (y * width + x) * 3;
    return src[o] * 0.2126 + src[o + 1] * 0.7152 + src[o + 2] * 0.0722;
  };
  // Minimum variance over the four 2x2 quadrants around each pixel. Taking the
  // min instead of a full 3x3 variance keeps a strong edge from inflating the
  // noise estimate on its own boundary (which would blur the edge away).
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let best = Infinity;
      for (const oy of [-1, 0]) for (const ox of [-1, 0]) {
        let sum = 0, sum2 = 0;
        for (let dy = 0; dy < 2; dy++) {
          const yy = clamp(y + oy + dy, 0, height - 1) | 0;
          for (let dx = 0; dx < 2; dx++) {
            const xx = clamp(x + ox + dx, 0, width - 1) | 0;
            const l = lum(xx, yy);
            sum += l; sum2 += l * l;
          }
        }
        const v = Math.max(0, sum2 / 4 - (sum / 4) ** 2);
        if (v < best) best = v;
      }
      varOut[y * width + x] = best;
    }
  }
  return varOut;
}

/**
 * @param {Float32Array} rgb linear RGB, length width*height*3
 * @param {number} width
 * @param {number} height
 * @param {{ iterations?: number, noise?: number, firefly?: number }} options
 * @returns {Float32Array} denoised linear RGB
 */
export function denoiseLinear(rgb, width, height, options = {}) {
  const iterations = clamp(options.iterations ?? 2, 1, 5) | 0;
  const noise = options.noise ?? 2.5;       // noise tolerance multiplier on local variance
  const firefly = options.firefly ?? 24;    // luminance clamp before filtering (0 disables)
  const n = width * height * 3;
  let src = Float32Array.from(rgb);

  if (firefly > 0) {
    for (let p = 0; p < src.length; p += 3) {
      const l = src[p] * 0.2126 + src[p + 1] * 0.7152 + src[p + 2] * 0.0722;
      if (l > firefly) {
        const k = firefly / l;
        src[p] *= k; src[p + 1] *= k; src[p + 2] *= k;
      }
    }
  }

  const variance = localVariance(src, width, height);
  for (let iter = 0; iter < iterations; iter++) {
    const step = 1 << iter;
    const dst = new Float32Array(n);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 3;
        const cr = src[o], cg = src[o + 1], cb = src[o + 2];
        const cl = cr * 0.2126 + cg * 0.7152 + cb * 0.0722;
        const v = variance[y * width + x];
        // Tolerance grows with local noise variance and a small relative floor;
        // it does NOT scale with absolute brightness, so edges stay sharp.
        const tolerance = noise * v + 0.0004 + 0.004 * cl * cl;
        const inv2t = 1 / (2 * Math.max(1e-5, tolerance));
        let wr = 0, wg = 0, wb = 0, wsum = 0;
        for (let k = -2; k <= 2; k++) {
          const yy = clamp(y + k * step, 0, height - 1) | 0;
          const ky = KERNEL[k + 2];
          for (let j = -2; j <= 2; j++) {
            const xx = clamp(x + j * step, 0, width - 1) | 0;
            const q = (yy * width + xx) * 3;
            const dr = src[q] - cr, dg = src[q + 1] - cg, db = src[q + 2] - cb;
            const d2 = dr * dr * 0.2126 + dg * dg * 0.7152 + db * db * 0.0722;
            const w = ky * KERNEL[j + 2] * Math.exp(-d2 * inv2t);
            wr += src[q] * w; wg += src[q + 1] * w; wb += src[q + 2] * w;
            wsum += w;
          }
        }
        const inv = 1 / (wsum || 1);
        dst[o] = wr * inv; dst[o + 1] = wg * inv; dst[o + 2] = wb * inv;
      }
    }
    src = dst;
  }
  return src;
}
