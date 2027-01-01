import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPatch, applyPatchOp, getByPointer, parsePointer, PatchError } from '../src/core/patch.js';
import { sceneFromJSON } from '../src/director/director.js';

const scene = {
  camera: { position: [0, 1, 4], target: [0, 1, 0], fov: 45 },
  lights: [{ type: 'area', position: [-2, 3, 3], intensity: 20 }],
  meshes: [
    { type: 'sphere', radius: 0.8, center: [0, 1, 0], material: { albedo: [0.7, 0.25, 0.12], roughness: 0.35 } },
    { type: 'plane', width: 10, depth: 10 },
  ],
};

test('patch: RFC 6901 pointer parsing with ~0/~1 escaping', () => {
  assert.deepEqual(parsePointer('/meshes/0/material/roughness'), ['meshes', '0', 'material', 'roughness']);
  assert.deepEqual(parsePointer('/lights/~0key'), ['lights', '~key']);
  assert.deepEqual(parsePointer('/a~1b'), ['a/b']);
  assert.deepEqual(parsePointer(''), []);
});

test('patch: add/replace/copy/move/test over a real scene document', () => {
  const { scene: next, applied } = applyPatch(scene, [
    { op: 'replace', path: '/meshes/0/material/roughness', value: 0.9 },
    { op: 'add', path: '/meshes/-', value: { type: 'box', center: [1, 0.5, 0] } },
    { op: 'copy', from: '/lights/0', path: '/lights/-' },
    { op: 'move', from: '/lights/1', path: '/lights/-' },
    { op: 'test', path: '/meshes/0/type', value: 'sphere' },
  ]);
  assert.equal(applied.length, 5);
  assert.equal(next.meshes.length, 3);
  assert.equal(next.meshes[0].material.roughness, 0.9);
  assert.equal(next.lights.length, 2);
  assert.equal(next.lights[1].intensity, 20);
});

test('patch: original document is never mutated (streamed edits stay safe)', () => {
  const before = JSON.stringify(scene);
  applyPatch(scene, [{ op: 'replace', path: '/camera/fov', value: 60 }]);
  assert.equal(JSON.stringify(scene), before);
});

test('patch: schema-invalid results are rejected atomically with issues attached', () => {
  try {
    applyPatch(scene, [{ op: 'add', path: '/meshes/-', value: { type: 'cone' } }]);
    assert.fail('should reject');
  } catch (error) {
    assert.ok(error instanceof PatchError);
    assert.equal(error.index, 0);
    assert.ok(Array.isArray(error.issues));
    assert.match(error.message, /Unknown value "cone"/);
  }
  // The scene is untouched by the failed patch (atomicity).
  assert.equal(scene.meshes.length, 2);
});

test('patch: structural errors carry the failing index', () => {
  try {
    applyPatch(scene, [
      { op: 'replace', path: '/camera/fov', value: 50 },
      { op: 'remove', path: '/meshes/5' },
    ]);
    assert.fail('should fail');
  } catch (error) {
    assert.equal(error.index, 1);
    assert.match(error.message, /out of range/);
  }
});

test('patch: test op fails loudly on mismatch', () => {
  assert.throws(() => applyPatch(scene, [{ op: 'test', path: '/camera/fov', value: 30 }]), /"test" failed/);
});

test('patch: every accepted patch leaves a renderable scene', () => {
  const { scene: next } = applyPatch(scene, [
    { op: 'replace', path: '/meshes/0/radius', value: 1.2 },
    { op: 'add', path: '/lights/-', value: { type: 'directional', direction: [0.3, -1, 0.2], intensity: 4 } },
  ]);
  const baked = sceneFromJSON(next).seek(0).bake();
  assert.ok(baked.length > 8);
});

test('patch: getByPointer resolves nested and array paths', () => {
  assert.equal(getByPointer(scene, '/camera/fov'), 45);
  assert.equal(getByPointer(scene, '/meshes/1/type'), 'plane');
  assert.throws(() => getByPointer(scene, '/meshes/9/type'), PatchError);
});

test('patch: single op helper validates by default', () => {
  const next = applyPatchOp(scene, { op: 'replace', path: '/camera/fov', value: 50 });
  assert.equal(next.camera.fov, 50);
  assert.throws(() => applyPatchOp(scene, { op: 'replace', path: '/camera/fov', value: 'wide' }), PatchError);
  // Validation can be disabled for raw JSON documents.
  const raw = applyPatchOp({ anything: true }, { op: 'add', path: '/x', value: 1 }, { validate: false });
  assert.equal(raw.x, 1);
});
