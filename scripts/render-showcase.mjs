#!/usr/bin/env node
/**
 * Render the path-traced README showcase into a PNG frame sequence.
 *
 * The showcase geometry is static, so one BVH is built and reused for every
 * frame; only the camera and the two breathing lights move. Split a long
 * render across two processes to use both cores, then encode the directory
 * with `godly video <dir>`:
 *
 *   node scripts/render-showcase.mjs --start 0 --end 72  --out out/showcase
 *   node scripts/render-showcase.mjs --start 72 --end 144 --out out/showcase
 *   node src/cli/godly.mjs video out/showcase --fps 24 --format gif --out docs/assets/godly-frames-readme-preview.gif
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createScene, applyFrame } from '../examples/showcase.mjs';
import { PathTracer } from '../src/core/pathtracer.js';
import { Composer } from '../src/render/composer.js';
import { encodePng } from '../src/render/png.js';

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '');
    const value = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    opts[key] = value;
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const number = (key, fallback) => opts[key] === undefined || opts[key] === true ? fallback : Number(opts[key]);
const width = number('width', 480), height = number('height', 270);
const fps = number('fps', 24), duration = number('duration', 6);
const frames = Math.round(fps * duration);
const start = number('start', 0), end = number('end', frames);
const samples = number('samples', 8), bounces = number('bounces', 3);
const exposure = number('exposure', 1), seed = number('seed', 0);
const toneMapping = opts.tone || 'agx';
const denoise = opts.denoise !== 'false';
const outDir = resolve(opts.out || 'out/showcase');

const scene = createScene({ time: 0 });
scene.seek(0);
const tracer = new PathTracer(scene, {
  width, height, samples, maxBounces: bounces, frame: 0, seed,
});
const composer = new Composer(width, height, []);
mkdirSync(outDir, { recursive: true });

const started = Date.now();
for (let frame = start; frame < end; frame++) {
  const time = frame / fps;
  applyFrame(scene, time);
  scene.seek(time);
  tracer.frame = frame;
  const linear = tracer.render();
  const rgb = composer.finish(linear, { exposure, toneMapping, denoise });
  const file = `${outDir}/frame-${String(frame).padStart(5, '0')}.png`;
  writeFileSync(file, encodePng(rgb, width, height));
  if ((frame - start) % 10 === 0) {
    const elapsed = (Date.now() - started) / 1000;
    const done = frame - start + 1;
    console.log(`frame ${frame}/${end - 1}  ${elapsed.toFixed(1)}s  ${(elapsed / done).toFixed(2)}s/frame`);
  }
}
console.log(JSON.stringify({ ok: true, outDir, start, end, width, height, fps, samples, bounces, seconds: (Date.now() - started) / 1000 }));
