/**
 * Deterministic parity harness for Godly Frames.
 *
 * Turns the engine's determinism claims into three executable checks:
 *
 *  1. seekOrder  — frames rendered in a different (deterministically
 *     shuffled) order hash identically to the sequential run.
 *  2. parallel   — frames rendered across node:worker_threads processes
 *     hash identically to the sequential run (multi-core renders are
 *     bit-exact: rows/frames may run on any core, in any order).
 *  3. silhouette — the rasterizer's coverage mask and the path tracer's
 *     primary-hit mask agree (IoU ≥ 0.99), proving both backends trace
 *     the same scene geometry through the same camera.
 *
 * Same philosophy as Motion SDK's cpu_matches_gpu test: parity is not a
 * README claim, it is a test with a number in it.
 */

import { Worker } from 'node:worker_threads';
import { mulberry32 } from '../core/rng.js';
import { rgbHash } from '../core/verify.js';
import { renderStill } from './engine.js';
import { Rasterizer } from './rasterizer.js';
import { PathTracer } from '../core/pathtracer.js';
import { sceneFromJSON } from '../director/director.js';

const WORKER_SOURCE = new URL('./frameWorker.mjs', import.meta.url);

/**
 * The parity harness receives scene *factories* (closures) from the CLI, so the
 * worker cannot read the closure. Read the module URL back off the factory
 * (`resolveSceneSource` tags it) and let the worker import the same file.
 */
function modulePathOf(factory) {
  const path = factory.modulePath || factory.__modulePath;
  if (!path) throw new Error('parity: scene factory has no module path; the worker cannot see closures');
  return path;
}

function makeFactory(source) {
  if (typeof source === 'function') return source;
  return (time, frame) => sceneFromJSON(source).seek(time);
}

/** Render one frame in-process and return its SHA-256 pixel hash. */
function renderFrameHash(factory, frame, fps, render) {
  const time = frame / fps;
  const result = renderStill(factory(time, frame), { ...render, time, frame });
  return { frame, hash: rgbHash(result.rgb), bytes: result.png.length };
}

/** Deterministic shuffle (seeded, reproducible harness). */
function shuffledOrder(n, seed = 0x666) {
  const order = Array.from({ length: n }, (_, i) => i);
  const rng = mulberry32(seed);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/** Check 1: seek order must not affect pixels. */
export function checkSeekOrderParity({ source, frames = 4, fps = 24, render = {} } = {}) {
  const factory = makeFactory(source);
  const sequential = Array.from({ length: frames }, (_, f) => renderFrameHash(factory, f, fps, render));
  const order = shuffledOrder(frames);
  const shuffled = order.map(f => renderFrameHash(factory, f, fps, render));
  const byFrame = new Map(shuffled.map(e => [e.frame, e.hash]));
  const mismatches = sequential.filter(e => e.hash !== byFrame.get(e.frame));
  return {
    check: 'seek-order-parity',
    pass: mismatches.length === 0,
    frames: sequential.length,
    order,
    mismatches: mismatches.map(e => e.frame),
  };
}

/** Check 2: worker-parallel rendering must be byte-identical to sequential. */
export async function checkParallelParity({ source, frames = 4, fps = 24, render = {}, workers = 2 } = {}) {
  const factory = makeFactory(source);
  const sequential = Array.from({ length: frames }, (_, f) => renderFrameHash(factory, f, fps, render));
  const poolSize = Math.max(1, Math.min(workers, frames));
  const pool = Array.from({ length: poolSize }, () => new Worker(WORKER_SOURCE));
  const message = typeof source === 'function'
    ? { module: modulePathOf(source) }
    : { json: source };

  const results = await Promise.all(sequential.map(entry => new Promise((resolvePromise, reject) => {
    const worker = pool[entry.frame % poolSize];
    const onMessage = msg => {
      if (msg.frame !== entry.frame) return; // not ours
      worker.off('message', onMessage);
      worker.off('error', onError);
      msg.ok ? resolvePromise(msg) : reject(new Error(`worker frame ${msg.frame}: ${msg.error}`));
    };
    const onError = err => { worker.off('message', onMessage); reject(err); };
    worker.on('message', onMessage);
    worker.on('error', onError);
    worker.postMessage({ ...message, frame: entry.frame, fps, render });
  })));
  await Promise.all(pool.map(w => w.terminate()));

  const byFrame = new Map(results.map(r => [r.frame, r.hash]));
  const mismatches = sequential.filter(e => e.hash !== byFrame.get(e.frame));
  return {
    check: 'parallel-vs-sequential',
    pass: mismatches.length === 0,
    workers: poolSize,
    frames: sequential.length,
    mismatches: mismatches.map(e => e.frame),
  };
}

/**
 * Check 3: rasterizer vs path tracer silhouette agreement (IoU).
 * Mirrors Motion SDK's raster/path-trace mask IoU test on the CPU.
 */
export function checkSilhouetteParity({ source, width = 160, height = 90, samples = 2, threshold = 0.99 } = {}) {
  const scene = typeof source === 'function' ? source(0, 0) : sceneFromJSON(source).seek(0);
  const raster = new Rasterizer(width, height, { background: scene.background });
  raster.render(scene, { mode: 'lit' });
  const tracer = new PathTracer(scene, {
    width, height, frame: 0, samples, maxBounces: 2, aov: true, seed: 0,
  });
  tracer.render();
  let intersection = 0, union = 0;
  for (let i = 0; i < width * height; i++) {
    const a = Number.isFinite(raster.depth[i]) && raster.depth[i] < Infinity;
    const b = tracer.aovBuffers.depth[i] > 0;
    if (a && b) intersection += 1;
    if (a || b) union += 1;
  }
  const iou = union === 0 ? 1 : intersection / union;
  return {
    check: 'silhouette-parity-raster-vs-tracer',
    pass: iou >= threshold,
    iou: Math.round(iou * 10000) / 10000,
    threshold,
    width, height, samples,
  };
}

/**
 * Full parity report: all checks, pass/fail, ready for CI and
 * `godly parity` output. Parallel check is async (worker threads);
 * pass `workers: 0` to skip it.
 */
export async function parityReport({ source, frames = 4, fps = 24, render = {}, workers = 2, silhouette = true } = {}) {
  const checks = [];
  checks.push(checkSeekOrderParity({ source, frames, fps, render }));
  if (workers > 0) checks.push(await checkParallelParity({ source, frames, fps, render, workers }));
  if (silhouette) checks.push(checkSilhouetteParity({ source, width: render.width || 160, height: render.height || 90, samples: render.samples || 2 }));
  return {
    pass: checks.every(c => c.pass),
    checks,
    contract: 'same input, same frames, same output — verified, not claimed',
  };
}
