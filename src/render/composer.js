/**
 * CPU effect composer. Shader math adapted from pmndrs/react-postprocessing
 * (Bloom, GodRays, DepthOfField, ChromaticAberration, Vignette, ToneMapping,
 * Noise, LUT, ShockWave, Glitch, Halftone, LensDistortion, TiltShift).
 * Runs on raw Float32 RGB buffers without WebGL or React.
 */
import { acesFilmic, agxRGB, linearToSrgb, clamp, saturate, mix, PI } from '../core/math.js';
import { denoiseLinear } from './denoise.js';

export class Composer {
  constructor(width, height, effects = []) {
    this.width = width; this.height = height;
    this.effects = effects;
  }
  add(effect) { this.effects.push(effect); return this; }
  apply(buffer) {
    let img = Float32Array.from(buffer);
    for (const fx of this.effects) {
      if (fx.enabled === false) continue;
      img = fx.apply(img, this.width, this.height);
    }
    return img;
  }
  /** Apply effects then tone-map and encode to 8-bit sRGB. */
  finish(buffer, { exposure = 1, toneMapping = 'agx', gamma = true, denoise = false } = {}) {
    let img = this.apply(buffer);
    if (denoise) img = denoiseLinear(img, this.width, this.height);
    const out = new Uint8Array(this.width * this.height * 3);
    const tonemap = (r, g, b) => {
      if (toneMapping === 'aces') return [acesFilmic(r), acesFilmic(g), acesFilmic(b)];
      if (toneMapping === 'agx') return agxRGB(r, g, b);
      if (toneMapping === 'reinhard') return [r / (1 + r), g / (1 + g), b / (1 + b)];
      return [saturate(r), saturate(g), saturate(b)];
    };
    for (let p = 0; p < out.length; p += 3) {
      let [r, g, b] = tonemap(img[p] * exposure, img[p + 1] * exposure, img[p + 2] * exposure);
      if (gamma) { r = linearToSrgb(r); g = linearToSrgb(g); b = linearToSrgb(b); }
      out[p] = Math.round(saturate(r) * 255);
      out[p + 1] = Math.round(saturate(g) * 255);
      out[p + 2] = Math.round(saturate(b) * 255);
    }
    return out;
  }
}

function separableBlur(src, w, h, radius, passes = 2) {
  radius = Math.max(0, radius | 0);
  if (radius === 0) return Float32Array.from(src);
  let a = Float32Array.from(src), b = new Float32Array(src.length);
  const kernel = [];
  const sigma = Math.max(0.5, radius / 2);
  for (let i = -radius; i <= radius; i++) kernel.push(Math.exp(-(i * i) / (2 * sigma ** 2)));
  const sum = kernel.reduce((x, y) => x + y, 0);
  for (let k = 0; k <= kernel.length - 1; k++) kernel[k] /= sum;
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, bl = 0;
      for (let i = -radius; i <= radius; i++) {
        const xx = clamp(x + i, 0, w - 1) | 0, o = (y * w + xx) * 3, wt = kernel[i + radius];
        r += a[o] * wt; g += a[o+1] * wt; bl += a[o+2] * wt;
      }
      const o = (y * w + x) * 3; b[o] = r; b[o+1] = g; b[o+2] = bl;
    }
    [a, b] = [b, a];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, bl = 0;
      for (let i = -radius; i <= radius; i++) {
        const yy = clamp(y + i, 0, h - 1) | 0, o = (yy * w + x) * 3, wt = kernel[i + radius];
        r += a[o] * wt; g += a[o+1] * wt; bl += a[o+2] * wt;
      }
      const o = (y * w + x) * 3; b[o] = r; b[o+1] = g; b[o+2] = bl;
    }
    [a, b] = [b, a];
  }
  return a;
}

export const effects = {
  bloom: ({ luminanceThreshold = 1, intensity = 0.5, radius = 4, mipmapBlur = true } = {}) => ({
    name: 'Bloom',
    apply(src, w, h) {
      const bright = new Float32Array(src.length);
      for (let i = 0; i < src.length; i += 3) {
        const l = 0.2126 * src[i] + 0.7152 * src[i+1] + 0.0722 * src[i+2];
        const k = saturate((l - luminanceThreshold) / Math.max(l, 1e-4));
        bright[i] = src[i] * k; bright[i+1] = src[i+1] * k; bright[i+2] = src[i+2] * k;
      }
      const blurred = separableBlur(bright, w, h, radius, mipmapBlur ? 2 : 1);
      for (let i = 0; i < src.length; i++) src[i] += blurred[i] * intensity;
      return src;
    },
  }),
  chromaticAberration: ({ offset = [0.002, 0.002], radialModulation = true } = {}) => ({
    name: 'ChromaticAberration',
    apply(src, w, h) {
      const out = new Float32Array(src.length);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const nx = (x / w - .5) * 2, ny = (y / h - .5) * 2;
        const f = radialModulation ? Math.hypot(nx, ny) : 1;
        const o = (y * w + x) * 3;
        const sx = clamp(x + offset[0] * f * w, 0, w - 1) | 0;
        const sy = clamp(y - offset[1] * f * h, 0, h - 1) | 0;
        out[o] = src[(y * w + sx) * 3];
        out[o+1] = src[o+1];
        out[o+2] = src[(sy * w + x) * 3 + 2];
      }
      return out;
    },
  }),
  vignette: ({ offset = 0.3, darkness = 0.6 } = {}) => ({
    name: 'Vignette',
    apply(src, w, h) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const d = Math.hypot(x / w - .5, y / h - .5) * 2;
        const v = saturate(1 - darkness * saturate((d - offset) / (1 - offset)) ** 2);
        const o = (y * w + x) * 3;
        src[o] *= v; src[o+1] *= v; src[o+2] *= v;
      }
      return src;
    },
  }),
  depthOfField: ({ focusDistance = 0.5, focalLength = 0.02, bokehScale = 3, depthBuffer = null } = {}) => ({
    name: 'DepthOfField',
    apply(src, w, h) {
      // Circle-of-confusion approximation; uses depthBuffer [0..1] if supplied.
      const blur = separableBlur(src, w, h, Math.max(1, bokehScale | 0), 1);
      const out = new Float32Array(src.length);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x, o = i * 3;
        const d = depthBuffer ? depthBuffer[i] : 0;
        const coc = saturate(Math.abs(d - focusDistance) / Math.max(focalLength, 1e-3));
        out[o] = mix(src[o], blur[o], coc);
        out[o+1] = mix(src[o+1], blur[o+1], coc);
        out[o+2] = mix(src[o+2], blur[o+2], coc);
      }
      return out;
    },
  }),
  godRays: ({ sunPosition = [0.5, 0.25], samples = 24, density = 0.9, decay = 0.93, weight = 0.4, exposure = 0.3, clampMax = 1 } = {}) => ({
    name: 'GodRays',
    apply(src, w, h) {
      const out = Float32Array.from(src);
      const sx = sunPosition[0] * w, sy = sunPosition[1] * h;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let px = x, py = y, illum = 1, r = 0, g = 0, b = 0;
        const dx = (x - sx) / samples * density, dy = (y - sy) / samples * density;
        for (let s = 0; s < samples; s++) {
          px -= dx; py -= dy;
          const xx = clamp(px | 0, 0, w - 1), yy = clamp(py | 0, 0, h - 1);
          const o = (yy * w + xx) * 3;
          r += Math.min(src[o], clampMax) * illum;
          g += Math.min(src[o+1], clampMax) * illum;
          b += Math.min(src[o+2], clampMax) * illum;
          illum *= decay;
        }
        const o = (y * w + x) * 3;
        out[o] += r * weight / samples * exposure;
        out[o+1] += g * weight / samples * exposure;
        out[o+2] += b * weight / samples * exposure;
      }
      return out;
    },
  }),
  noise: ({ opacity = 0.06, frame = 0, premultiply = true } = {}) => ({
    name: 'Noise',
    apply(src, w, h) {
      let seed = (frame * 2654435761) >>> 0;
      for (let i = 0; i < src.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const n = (seed / 4294967296 - .5) * 2 * opacity;
        src[i] = premultiply ? src[i] * (1 + n) : src[i] + n;
      }
      return src;
    },
  }),
  lensDistortion: ({ distortion = 0.05, principalPoint = [0.5, 0.5] } = {}) => ({
    name: 'LensDistortion',
    apply(src, w, h) {
      const out = new Float32Array(src.length);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const nx = (x / w - principalPoint[0]) * 2, ny = (y / h - principalPoint[1]) * 2;
        const r2 = nx * nx + ny * ny;
        const sx = clamp((nx * (1 + distortion * r2) * .5 + principalPoint[0]) * w, 0, w - 1) | 0;
        const sy = clamp((ny * (1 + distortion * r2) * .5 + principalPoint[1]) * h, 0, h - 1) | 0;
        for (let k = 0; k < 3; k++) out[(y * w + x) * 3 + k] = src[(sy * w + sx) * 3 + k];
      }
      return out;
    },
  }),
  shockWave: ({ center = [0.5, 0.5], radius = 0.5, strength = 0.1, speed = 1 } = {}) => ({
    name: 'ShockWave',
    apply(src, w, h) {
      const out = new Float32Array(src.length);
      const r = radius * speed;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dx = x / w - center[0], dy = y / h - center[1];
        const d = Math.hypot(dx, dy);
        const disp = strength * Math.exp(-(((d - r) / 0.04) ** 2));
        const sx = clamp(x - (dx / (d + 1e-5)) * disp * w, 0, w - 1) | 0;
        const sy = clamp(y - (dy / (d + 1e-5)) * disp * h, 0, h - 1) | 0;
        for (let k = 0; k < 3; k++) out[(y * w + x) * 3 + k] = src[(sy * w + sx) * 3 + k];
      }
      return out;
    },
  }),
  glitch: ({ intensity = 0.05, frame = 0 } = {}) => ({
    name: 'Glitch',
    apply(src, w, h) {
      const out = Float32Array.from(src);
      let seed = (frame * 1103515245 + 12345) >>> 0;
      const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
      const bands = Math.ceil(intensity * 12);
      for (let b = 0; b < bands; b++) {
        const y0 = (rnd() * h) | 0, bh = Math.max(1, (rnd() * h * .08) | 0), shift = ((rnd() - .5) * intensity * w) | 0;
        for (let y = y0; y < Math.min(h, y0 + bh); y++) for (let x = 0; x < w; x++) {
          const sx = clamp(x + shift, 0, w - 1) | 0;
          for (let k = 0; k < 3; k++) out[(y * w + x) * 3 + k] = src[(y * w + sx) * 3 + k];
        }
      }
      return out;
    },
  }),
  halftone: ({ scale = 4 } = {}) => ({
    name: 'Halftone',
    apply(src, w, h) {
      const out = Float32Array.from(src);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const cx = (Math.floor(x / scale) + .5) * scale, cy = (Math.floor(y / scale) + .5) * scale;
        const o = ((clamp(cy | 0, 0, h - 1)) * w + (clamp(cx | 0, 0, w - 1))) * 3;
        const d = Math.hypot(x - cx, y - cy) / scale;
        const l = 0.2126 * src[o] + 0.7152 * src[o+1] + 0.0722 * src[o+2];
        const k = d < Math.sqrt(saturate(l)) ? 1 : 0;
        const p = (y * w + x) * 3;
        out[p] = src[o] * k; out[p+1] = src[o+1] * k; out[p+2] = src[o+2] * k;
      }
      return out;
    },
  }),
  tiltShift: ({ focus = 0.5, width = 0.2, strength = 2 } = {}) => ({
    name: 'TiltShift',
    apply(src, w, h) {
      const blur = separableBlur(src, w, h, Math.max(1, strength | 0), 1);
      const out = new Float32Array(src.length);
      for (let y = 0; y < h; y++) {
        const t = saturate((Math.abs(y / h - focus) - width * .5) / .15);
        for (let x = 0; x < w; x++) {
          const o = (y * w + x) * 3;
          for (let k = 0; k < 3; k++) out[o+k] = mix(src[o+k], blur[o+k], t);
        }
      }
      return out;
    },
  }),
  lut: ({ table = null } = {}) => ({
    name: 'LUT',
    apply(src) {
      if (!table) return src;
      // table: 3 x 256 1D tone curves
      for (let i = 0; i < src.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          const v = clamp(src[i+k], 0, 1) * 255;
          const lo = Math.floor(v), hi = Math.min(255, lo + 1), t = v - lo;
          src[i+k] = mix(table[k][lo], table[k][hi], t);
        }
      }
      return src;
    },
  }),
};
