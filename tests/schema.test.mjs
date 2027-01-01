import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateSceneJSON, defineScene, sceneIsValid, formatIssues, SCHEMA_VERSION } from '../src/core/schema.js';

const packageRoot = resolve(new URL('..', import.meta.url).pathname);
const validScene = JSON.parse(readFileSync(resolve(packageRoot, 'examples/scene.json'), 'utf8'));

test('schema: the shipped example scene validates clean', () => {
  const issues = validateSceneJSON(validScene);
  assert.deepEqual(issues, []);
  assert.ok(sceneIsValid(validScene));
});

test('schema: extended geometry types (box, capsule) validate and render via the director', async () => {
  const scene = defineScene({
    meshes: [
      { type: 'box', width: 1, height: 1, depth: 1, center: [1, 0.5, 0] },
      { type: 'capsule', a: [0, 0, 0], b: [0, 1, 0], radius: 0.2 },
      { type: 'plane', width: 4, depth: 4 },
    ],
    lights: [{ type: 'point', position: [0, 2, 2], intensity: 6 }],
  });
  const { sceneFromJSON } = await import('../src/director/director.js');
  const baked = sceneFromJSON(scene).seek(0).bake();
  assert.ok(baked.length > 8, `expected triangles, got ${baked.length}`);
});

test('schema: unknown mesh type and light type produce coded errors with fixes', () => {
  const issues = validateSceneJSON({ meshes: [{ type: 'cube' }], lights: [{ type: 'laser' }] });
  const codes = issues.map(i => i.code);
  assert.ok(codes.includes('GF-E1009'));
  for (const issue of issues) {
    assert.equal(issue.severity, 'error');
    assert.match(issue.message, /Allowed/);
    assert.match(issue.suggested_fix, /Replace/);
    assert.ok(issue.path.length > 0);
  }
});

test('schema: range, vector and unknown-field diagnostics are actionable', () => {
  const issues = validateSceneJSON({
    camera: { fov: 300 },
    meshes: [{ type: 'sphere', radius: -1, center: ['x', 0, 0] }],
    lights: [{ type: 'area', intensity: 10, bogus: true }],
  });
  const byPath = Object.fromEntries(issues.map(i => [i.path, i]));
  assert.equal(byPath['camera.fov'].code, 'GF-E1007');
  assert.match(byPath['camera.fov'].suggested_fix, /Set "camera.fov" inside/);
  assert.equal(byPath['meshes[0].radius'].code, 'GF-E1007');
  assert.equal(byPath['meshes[0].center'].code, 'GF-E1004');
  assert.equal(byPath['lights[0].bogus'].code, 'GF-W2001');
  assert.match(byPath['lights[0].bogus'].suggested_fix, /Remove "bogus"/);
});

test('schema: defineScene throws early with structured error metadata', () => {
  try {
    defineScene({ meshes: [{ type: 'torus' }] });
    assert.fail('defineScene should throw');
  } catch (error) {
    assert.equal(error.code, 'GF-E1009');
    assert.equal(error.path, 'meshes[0].type');
    assert.ok(Array.isArray(error.issues));
    assert.match(error.message, /schema error/);
  }
});

test('schema: formatIssues renders human-readable lines', () => {
  const lines = formatIssues(validateSceneJSON({ meshes: [{ type: 'cube' }] }));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^ERROR GF-E1009 meshes\[0\]\.type: /);
  assert.match(lines[0], /\(fix: /);
});

test('schema: missing meshes array is a warning, not an error', () => {
  const issues = validateSceneJSON({});
  assert.equal(issues.length, 1);
  assert.equal(issues[0].code, 'GF-W2002');
  assert.equal(issues[0].severity, 'warning');
});

test('schema: version is exported for provenance manifests', () => {
  assert.equal(typeof SCHEMA_VERSION, 'number');
});
