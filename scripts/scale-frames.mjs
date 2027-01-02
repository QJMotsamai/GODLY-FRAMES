#!/usr/bin/env node
/**
 * Deterministically downscale a rendered PNG frame sequence with a bilinear
 * filter, so the README preview can be encoded at a GitHub-friendly size
 * without re-rendering the path-traced frames.
 *
 *   node scripts/scale-frames.mjs out/showcase out/showcase-640 --width 640 --height 360
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodePng, encodePng } from '../src/render/png.js';

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const key = argv[i].slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) opts[key] = true;
      else { opts[key] = next; i++; }
    } else opts._.push(argv[i]);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const srcDir = resolve(opts._[0] || 'out/showcase');
const dstDir = resolve(opts._[1] || 'out/showcase-small');
const files = readdirSync(srcDir).filter(f => /^frame-\d+\.png$/.test(f)).sort();
if (!files.length) throw new Error(`no frame-*.png files in ${srcDir}`);
const first = decodePng(readFileSync(resolve(srcDir, files[0])));
const width = Number(opts.width || 640), height = Number(opts.height || 360);
mkdirSync(dstDir, { recursive: true });

for (const file of files) {
  const { rgb, width: sw, height: sh } = decodePng(readFileSync(resolve(srcDir, file)));
  const dst = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const fy = (y + .5) / height * sh - .5;
    const y0 = Math.max(0, Math.min(sh - 1, Math.floor(fy)));
    const y1 = Math.min(sh - 1, y0 + 1);
    const ty = Math.max(0, Math.min(1, fy - y0));
    for (let x = 0; x < width; x++) {
      const fx = (x + .5) / width * sw - .5;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(fx)));
      const x1 = Math.min(sw - 1, x0 + 1);
      const tx = Math.max(0, Math.min(1, fx - x0));
      const a = (y0 * sw + x0) * 3, b = (y0 * sw + x1) * 3;
      const c = (y1 * sw + x0) * 3, d = (y1 * sw + x1) * 3;
      const o = (y * width + x) * 3;
      for (let k = 0; k < 3; k++) {
        const top = rgb[a + k] * (1 - tx) + rgb[b + k] * tx;
        const bot = rgb[c + k] * (1 - tx) + rgb[d + k] * tx;
        dst[o + k] = Math.round(top * (1 - ty) + bot * ty);
      }
    }
  }
  writeFileSync(resolve(dstDir, file), encodePng(dst, width, height));
}
console.log(JSON.stringify({ ok: true, srcDir, dstDir, frames: files.length, width, height, from: `${first.width}x${first.height}` }));
