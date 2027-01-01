import test from 'node:test';
import assert from 'node:assert/strict';
import { V, Mat4, Quat, perlin3, fbm3 } from '../src/core/math.js';
import { sampleRng, hashString } from '../src/core/rng.js';
import { interpolate, spring, Timeline, createSignal, computed, CoroutineDirector } from '../src/core/timeline.js';
import { sphereGeometry, Scene, Camera, Mesh, Material, Light } from '../src/core/scene.js';
import { BVH } from '../src/core/bvh.js';

test('vector and matrix round trip', () => {
  const p = V(1, 2, 3);
  const m = Mat4.translation(4, 5, 6).mul(Mat4.fromQuat(Quat.fromAxisAngle(V(0,1,0), .4)));
  const q = m.applyPoint(p);
  const back = m.inverse().applyPoint(q);
  assert.ok(back.sub(p).len() < 1e-8);
});

test('noise and random streams are deterministic', () => {
  assert.equal(perlin3(1.2, 3.4, 5.6), perlin3(1.2, 3.4, 5.6));
  assert.ok(Number.isFinite(fbm3(1, 2, 3)));
  const a = sampleRng(4, 9, 2), b = sampleRng(4, 9, 2);
  assert.equal(a(), b());
  assert.notEqual(hashString('a'), hashString('b'));
});

test('interpolation and analytical spring are seek safe', () => {
  assert.equal(interpolate(.5, [0,1], [0,10]), 5);
  assert.deepEqual(interpolate(.5, [0,1], [[0,2],[2,4]]), [1,3]);
  assert.equal(interpolate(-1, [0,1], [0,1], { extrapolateLeft: 'clamp' }), 0);
  const s = spring({ frame: 30, fps: 30, config: { stiffness: 100, damping: 10 } });
  assert.ok(Number.isFinite(s));
  assert.equal(spring({ frame: 0, fps: 30, from: 3, to: 8 }), 3);
});

test('timeline, signals and coroutines reproduce on backward seek', () => {
  const tl = new Timeline('test', 2, 30).to('x', [0,1], [0,10]);
  assert.equal(tl.seek(.25).x, 2.5);
  const a = createSignal(2);
  let runs = 0;
  const b = computed(() => { runs++; return a() * 3; });
  assert.equal(b(), 6); a(4); assert.equal(b(), 12); assert.ok(runs >= 2);
  const director = new CoroutineDirector();
  director.add(function* () { yield 1; yield 1; }, 'task');
  const forward = director.seek(1.5);
  director.seek(0); assert.deepEqual(director.seek(1.5), forward);
});

test('sphere has outward normals and BVH hits front face', () => {
  const geometry = sphereGeometry(1, 8, 12);
  for (let i = 0; i < geometry.positions.length; i += 3) {
    const p = V(geometry.positions[i], geometry.positions[i+1], geometry.positions[i+2]);
    const n = V(geometry.normals[i], geometry.normals[i+1], geometry.normals[i+2]);
    assert.ok(p.dot(n) > .99);
  }
  const scene = new Scene({ camera: new Camera() });
  scene.add(new Mesh(geometry, new Material()));
  const hit = new BVH(scene.bake()).intersect(V(0,0,4), V(0,0,-1));
  assert.ok(hit && hit.t > 2.9 && hit.t < 3.1);
});
