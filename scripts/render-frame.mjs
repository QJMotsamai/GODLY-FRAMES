#!/usr/bin/env node
/**
 * Render one frame of a scene module at high quality, with a caption bar
 * baked in from a native PNG frame sequence (the same path the video pipeline
 * uses). Used to regenerate docs/assets from the real path tracer.
 *
 *   node scripts/render-frame.mjs examples/showcase.mjs \
 *     --width 1280 --height 720 --samples 24 --frame 0 --time 0 \
 *     --out docs/assets/godly-frames-cover.png
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) { opts[key] = true; }
      else { opts[key] = next; i++; }
    } else opts._.push(a);
  }
  return opts;
}

function num(opts, key, fallback) {
  const v = opts[key];
  if (v === undefined || v === true) return fallback;
  if (typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*\/\s*-?\d+(\.\d+)?\s*$/.test(v)) {
    const [a, b] = v.split('/').map(Number);
    return a / b;
  }
  return Number(v);
}
const opts = parseArgs(process.argv.slice(2));
const modulePath = resolve(opts._[0] || 'examples/showcase.mjs');
const width = num(opts, 'width', 1280), height = num(opts, 'height', 720);
const samples = num(opts, 'samples', 16), bounces = num(opts, 'bounces', 3);
const frame = num(opts, 'frame', 0), time = num(opts, 'time', frame / 24);
const exposure = num(opts, 'exposure', 1), seed = num(opts, 'seed', 0);
const mode = opts.mode || 'path';
const out = resolve(opts.out || 'out/frame.png');
mkdirSync(dirname(out), { recursive: true });

const mod = await import(pathToFileURL(modulePath).href);
const createScene = mod.createScene || mod.default?.createScene;
if (typeof createScene !== 'function') throw new Error(`${modulePath} does not export createScene`);
const scene = createScene({ time });
if (typeof mod.applyFrame === 'function') mod.applyFrame(scene, time);
scene.seek(time);
if (typeof scene.bake === 'function') scene.bake();

let rgb;
if (mode === 'path') {
  const { PathTracer } = await import('../src/core/pathtracer.js');
  const tracer = new PathTracer(scene, { width, height, samples, maxBounces: bounces, frame, seed });
  rgb = tracer.render();
} else {
  const { Rasterizer } = await import('../src/render/rasterizer.js');
  const raster = new Rasterizer(width, height);
  rgb = raster.render(scene);
}
const { Composer } = await import('../src/render/composer.js');
const { encodePng } = await import('../src/render/png.js');
const finished = new Composer(width, height, []).finish(rgb, {
  exposure, toneMapping: opts.tone || 'agx', denoise: opts.denoise !== 'false',
});
writeFileSync(out, encodePng(finished, width, height));
console.log(JSON.stringify({ ok: true, out, mode, width, height, samples, bounces, frame, time, seconds: Math.round(process.uptime()) }));
