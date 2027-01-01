import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parityReport, checkSeekOrderParity, checkParallelParity, checkSilhouetteParity } from '../src/render/parity.js';

const packageRoot = resolve(new URL('..', import.meta.url).pathname);
const sceneJSON = JSON.parse(readFileSync(resolve(packageRoot, 'examples/scene.json'), 'utf8'));
const render = { mode: 'raster', width: 96, height: 54 };

test('parity: seek order never changes pixels', () => {
  const result = checkSeekOrderParity({ source: sceneJSON, frames: 4, fps: 24, render });
  assert.equal(result.pass, true);
  assert.deepEqual(result.mismatches, []);
  assert.notDeepEqual(result.order, Array.from({ length: 4 }, (_, i) => i), 'order is actually shuffled');
});

test('parity: worker-parallel rendering is byte-identical to sequential', async () => {
  const result = await checkParallelParity({ source: sceneJSON, frames: 4, fps: 24, render, workers: 2 });
  assert.equal(result.pass, true, 'multi-core renders must be bit-exact');
  assert.deepEqual(result.mismatches, []);
});

test('parity: rasterizer and path tracer agree on the silhouette (IoU >= 0.99)', () => {
  const result = checkSilhouetteParity({ source: sceneJSON, width: 160, height: 90, samples: 2 });
  assert.equal(result.pass, true, `IoU ${result.iou} below ${result.threshold}`);
  assert.ok(result.iou >= 0.99);
});

test('parity: full report passes end-to-end', async () => {
  const report = await parityReport({ source: sceneJSON, frames: 3, fps: 24, render: { ...render, width: 96, height: 54 }, workers: 2 });
  assert.equal(report.pass, true);
  assert.equal(report.checks.length, 3);
  for (const check of report.checks) assert.equal(check.pass, true, `${check.check} failed`);
  assert.match(report.contract, /same input, same frames, same output/);
});
