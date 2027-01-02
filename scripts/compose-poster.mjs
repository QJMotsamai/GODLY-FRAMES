#!/usr/bin/env node
/**
 * Deterministic compositor for the repository presentation graphics.
 *
 * Builds a poster from a set of panel sources (PNG files or text panels) using
 * only integer/linear maths — no wall-clock randomness, so the output PNG is
 * byte-identical for identical arguments. Used to regenerate
 * `docs/assets/godly-frames-cover.png` and `-workflow.png` after rendering the
 * 3D panels with `scripts/render-frame.mjs`.
 *
 *   node scripts/compose-poster.mjs poster \
 *     --width 1920 --height 1080 --bg 0,3,9 \
 *     --panel cover:out/cover-1280.png:0:0:1920:1080
 *
 * A panel is `name:source:x:y:w:h`. `source` is a `.png` path, `text:...`
 * (built-in 5x7 bitmap font), or `band` (darkens a region). Append `|key=value`
 * overrides per panel: `frame=true`, `frameColor=r,g,b`, `tint=r,g,b`,
 * `shade=0.5`, `alpha=0.6`, `fontScale=3`, `fg=r,g,b`, `scale=1`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { decodePng, encodePng } from '../src/render/png.js';

/* 5x7 bitmap font, uppercase + digits + a few glyphs. */
const GLYPHS = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10011', '01111'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '00100', '00100'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '>': ['00000', '01000', '00100', '00010', '00100', '01000', '00000'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  ',': ['00000', '00000', '00000', '00000', '00100', '00100', '01000'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '#': ['01010', '01010', '11111', '01010', '11111', '01010', '01010'],
  '=': ['00000', '00000', '11111', '00000', '11111', '00000', '00000'],
};

function parsePanel(spec) {
  const [head, ...mods] = String(spec).split('|');
  const parts = head.split(':');
  const [name, source] = parts;
  // Text may contain spaces and slashes; the final four fields are always x:y:w:h.
  const text = source === 'text' ? `text:${parts.slice(2, -4).join(':')}` : source;
  const [x, y, w, h] = parts.slice(-4);
  const opts = {};
  for (const m of mods) {
    const i = m.indexOf('=');
    if (i < 0) opts[m] = true;
    else opts[m.slice(0, i)] = m.slice(i + 1);
  }
  return { name, source: text, x: +x, y: +y, w: +w, h: +h, opts };
}

function parseRgb(s, fallback) {
  return String(s ?? fallback).split(',').map(Number);
}

function bilinear(dst, dstW, dstH, src, srcW, srcH, sx, sy, sw, sh) {
  const x0 = Math.max(0, Math.floor(sx)), y0 = Math.max(0, Math.floor(sy));
  const x1 = Math.min(srcW - 1, Math.ceil(sx + sw)), y1 = Math.min(srcH - 1, Math.ceil(sy + sh));
  for (let dy = 0; dy < sh; dy++) {
    for (let dx = 0; dx < sw; dx++) {
      const fx = (dx + .5) / sw * (x1 - x0), fy = (dy + .5) / sh * (y1 - y0);
      const ax = x0 + fx, ay = y0 + fy;
      const ix = Math.floor(ax), iy = Math.floor(ay);
      const tx = ax - ix, ty = ay - iy;
      const jx = Math.min(srcW - 1, ix + 1), jy = Math.min(srcH - 1, iy + 1);
      const o = (iy * srcW + ix) * 3, o2 = (iy * srcW + jx) * 3, o3 = (jy * srcW + ix) * 3, o4 = (jy * srcW + jx) * 3;
      const di = ((sy + dy) * dstW + (sx + dx)) * 3;
      for (let c = 0; c < 3; c++) {
        const a = src[o + c] * (1 - tx) + src[o2 + c] * tx;
        const b = src[o3 + c] * (1 - tx) + src[o4 + c] * tx;
        dst[di + c] = Math.round(a * (1 - ty) + b * ty);
      }
    }
  }
}

function fillRect(dst, dstW, dstH, x, y, w, h, rgb) {
  for (let dy = Math.max(0, y); dy < Math.min(dstH, y + h); dy++) {
    for (let dx = Math.max(0, x); dx < Math.min(dstW, x + w); dx++) {
      const i = (dy * dstW + dx) * 3;
      dst[i] = rgb[0]; dst[i + 1] = rgb[1]; dst[i + 2] = rgb[2];
    }
  }
}

function drawText(dst, dstW, dstH, text, x, y, scale, rgb) {
  let cx = x;
  for (const ch of String(text).toUpperCase()) {
    const g = GLYPHS[ch];
    if (!g) { cx += 6 * scale; continue; }
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (g[row][col] === '1') fillRect(dst, dstW, dstH, cx + col * scale, y + row * scale, scale, scale, rgb);
      }
    }
    cx += 6 * scale;
  }
}

function shadeRect(dst, dstW, dstH, x, y, w, h, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  const k = 1 - a;
  for (let dy = Math.max(0, y); dy < Math.min(dstH, y + h); dy++) {
    for (let dx = Math.max(0, x); dx < Math.min(dstW, x + w); dx++) {
      const i = (dy * dstW + dx) * 3;
      dst[i] = Math.round(dst[i] * k);
      dst[i + 1] = Math.round(dst[i + 1] * k);
      dst[i + 2] = Math.round(dst[i + 2] * k);
    }
  }
}

function parseArgs(argv) {
  const opts = { _: [], panels: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--panel') { opts.panels.push(argv[++i]); continue; }
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) opts[key] = true;
      else { opts[key] = next; i++; }
    } else opts._.push(a);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const kind = opts._[0] || 'poster';
const width = Number(opts.width || 1920), height = Number(opts.height || 1080);
const bg = String(opts.bg || '0,3,9').split(',').map(Number);
const out = resolve(opts.out || `out/${kind}.png`);
mkdirSync(dirname(out), { recursive: true });
const canvas = new Uint8Array(width * height * 3);
fillRect(canvas, width, height, 0, 0, width, height, bg);

for (const spec of opts.panels) {
  const p = parsePanel(spec);
  const o = { ...opts, ...p.opts };
  const [sw, sh] = [Math.max(1, Math.round(p.w * (Number(o.scale) || 1))), Math.max(1, Math.round(p.h * (Number(o.scale) || 1)))];
  if (p.source === 'band') {
    shadeRect(canvas, width, height, p.x, p.y, sw, sh, Number(o.alpha ?? 0.5));
    continue;
  }
  if (p.source.startsWith('text:')) {
    const scale = Number(o.fontScale || 4);
    drawText(canvas, width, height, p.source.slice(5), p.x, p.y, scale, parseRgb(o.fg, '220,226,240'));
    continue;
  }
  const src = decodePng(readFileSync(resolve(p.source)));
  let pixels = src.rgb;
  if (o.tint) {
    const tint = parseRgb(o.tint, '1,1,1');
    const tinted = new Uint8Array(src.rgb.length);
    for (let i = 0; i < src.rgb.length; i += 3) {
      tinted[i] = Math.min(255, src.rgb[i] * tint[0]);
      tinted[i + 1] = Math.min(255, src.rgb[i + 1] * tint[1]);
      tinted[i + 2] = Math.min(255, src.rgb[i + 2] * tint[2]);
    }
    pixels = tinted;
  }
  bilinear(canvas, width, height, pixels, src.width, src.height, p.x, p.y, sw, sh);
  if (o.shade) shadeRect(canvas, width, height, p.x, p.y, sw, sh, Number(o.shade));
  if (o.frame === 'true' || o.frame === true) {
    const rgb = parseRgb(o.frameColor, '140,160,255');
    const t = Number(o.frameWidth || 2);
    fillRect(canvas, width, height, p.x, p.y, sw, t, rgb);
    fillRect(canvas, width, height, p.x, p.y + sh - t, sw, t, rgb);
    fillRect(canvas, width, height, p.x, p.y, t, sh, rgb);
    fillRect(canvas, width, height, p.x + sw - t, p.y, t, sh, rgb);
  }
}
writeFileSync(out, encodePng(canvas, width, height));
console.log(JSON.stringify({ ok: true, kind, out, width, height, panels: opts.panels.length }));
