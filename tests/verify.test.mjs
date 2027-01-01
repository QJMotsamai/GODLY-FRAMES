import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildReplayManifest, compareWithGolden, sceneHash, rgbHash } from '../src/core/verify.js';
import { sceneFromJSON } from '../src/director/director.js';

const packageRoot = resolve(new URL('..', import.meta.url).pathname);
const sceneJSON = JSON.parse(readFileSync(resolve(packageRoot, 'examples/scene.json'), 'utf8'));
const renderOptions = { mode: 'raster', width: 96, height: 54 };

test('verify: replay manifest proves seek-order independence', () => {
  const manifest = buildReplayManifest({ source: sceneJSON, fps: 24, frames: 5, render: renderOptions });
  assert.equal(manifest.engine, 'godly-frames');
  assert.ok(manifest.seekOrderIndependent, 'forward and reverse passes must hash identically');
  assert.deepEqual(manifest.mismatches, []);
  assert.equal(manifest.frameHashes.length, 5);
  assert.ok(manifest.sequenceHash.length === 64, 'sha256 hex');
  assert.ok(manifest.sceneHash.length === 64);
});

test('verify: same input, same frames, same output — byte-level', () => {
  const a = buildReplayManifest({ source: sceneJSON, fps: 24, frames: 4, render: renderOptions });
  const b = buildReplayManifest({ source: sceneJSON, fps: 24, frames: 4, render: renderOptions });
  assert.equal(a.sequenceHash, b.sequenceHash);
  assert.deepEqual(a.frameHashes.map(f => f.hash), b.frameHashes.map(f => f.hash));
});

test('verify: changing the scene changes the sceneHash and the frames', () => {
  const changed = JSON.parse(JSON.stringify(sceneJSON));
  changed.meshes[0].radius = 0.9;
  const base = buildReplayManifest({ source: sceneJSON, fps: 24, frames: 3, render: renderOptions });
  const other = buildReplayManifest({ source: changed, fps: 24, frames: 3, render: renderOptions });
  assert.notEqual(base.sceneHash, other.sceneHash);
  assert.notEqual(base.sequenceHash, other.sequenceHash);
  assert.ok(other.seekOrderIndependent);
});

test('verify: sceneHash is key-order independent and schema-versioned', () => {
  const reordered = { lights: sceneJSON.lights, meshes: sceneJSON.meshes, camera: sceneJSON.camera, background: sceneJSON.background };
  assert.equal(sceneHash(sceneJSON), sceneHash(reordered));
});

test('verify: golden compare passes on identical runs and fails on edits', () => {
  const manifest = buildReplayManifest({ source: sceneJSON, fps: 24, frames: 4, render: renderOptions });
  assert.deepEqual(compareWithGolden(manifest, manifest), { ok: true, diffs: [] });
  const drifted = { ...manifest, frameHashes: manifest.frameHashes.map((f, i) => i === 2 ? { ...f, hash: 'deadbeef'.repeat(8) } : f) };
  const result = compareWithGolden(manifest, drifted);
  assert.equal(result.ok, false);
  assert.ok(result.diffs.some(d => d.includes('frame 2')));
});

test('verify: invalid scenes fail fast with the schema path', () => {
  assert.throws(() => buildReplayManifest({ source: { meshes: [{ type: 'wedge' }] } }), /meshes\[0\]\.type/);
});

test('verify: factory sources (module scenes) verify too', () => {
  const manifest = buildReplayManifest({
    source: (time) => sceneFromJSON(sceneJSON).seek(time),
    fps: 24, frames: 3, render: renderOptions,
  });
  assert.ok(manifest.seekOrderIndependent);
  assert.equal(manifest.sceneHash, null, 'factory sources have no JSON document hash');
  assert.equal(manifest.frameHashes.length, 3);
});

test('verify: rgbHash is stable for identical pixels', () => {
  const a = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const b = new Uint8Array([1, 2, 3, 4, 5, 6]);
  assert.equal(rgbHash(a), rgbHash(b));
  assert.notEqual(rgbHash(a), rgbHash(new Uint8Array([1, 2, 3, 4, 5, 7])));
});
