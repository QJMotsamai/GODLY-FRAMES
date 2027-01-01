import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FixedStepClock, FixedStepSimulation, DeterministicOscillator,
  replaySimulation, proveSeekOrderIndependence, hashState, canonicalJSON,
} from '../src/core/sim.js';
import { PositionBasedDynamics } from '../src/phys/pbd.js';
import { sampleRng } from '../src/core/rng.js';

test('clock: time derives from integer ticks, never accumulated floats', () => {
  const clock = new FixedStepClock({ fps: 30, substeps: 2 });
  assert.equal(clock.ticksPerSecond, 60);
  assert.equal(clock.tickFor(1.0), 60);
  assert.equal(clock.timeFor(61), 61 / 60);
  assert.equal(clock.frameFor(61), 30);
  assert.equal(clock.dt, 1 / 60);
  assert.throws(() => new FixedStepClock({ fps: 0 }), /positive integer/);
});

test('simulation: two independent runs produce identical hash trajectories', () => {
  const mk = () => new DeterministicOscillator({ frequency: 1 / 3 });
  const a = new FixedStepSimulation({ fps: 30, substeps: 2, systems: [mk()] });
  const b = new FixedStepSimulation({ fps: 30, substeps: 2, systems: [mk()] });
  const ha = a.step(60), hb = b.step(60);
  assert.deepEqual(ha, hb);
  assert.equal(a.hash(), b.hash());
});

test('simulation: seek-order independence is provable', () => {
  const proof = proveSeekOrderIndependence({ systems: [new DeterministicOscillator({ frequency: 0.7 })], fps: 30, substeps: 2, ticks: 60 });
  assert.ok(proof.equal, 'direct and restarted trajectories must match');
  assert.equal(proof.direct, proof.restarted);
});

test('simulation: replaySimulation reproduces a manual run exactly', () => {
  const mk = () => new DeterministicOscillator({ frequency: 1 / 3 });
  const manual = new FixedStepSimulation({ fps: 30, substeps: 2, systems: [mk()] });
  const hashes = manual.step(48);
  const replay = replaySimulation({ systems: [mk()], fps: 30, substeps: 2, ticks: 48 });
  assert.equal(replay.finalHash, hashes[47]);
});

test('simulation: snapshot/restore round-trips state bit-exactly', () => {
  const sim = new FixedStepSimulation({ fps: 30, substeps: 1, systems: [new DeterministicOscillator({ frequency: 0.4 })] });
  sim.step(20);
  const snap = sim.snapshot();
  const restored = new FixedStepSimulation({ fps: 30, substeps: 1, systems: [new DeterministicOscillator()] });
  restored.restore(snap);
  assert.equal(restored.hash(), sim.hash());
  const ha = sim.step(10), hb = restored.step(10);
  assert.deepEqual(ha, hb);
});

test('simulation: drives real physics solvers (PBD) deterministically', () => {
  const mk = () => new PositionBasedDynamics();
  const a = new FixedStepSimulation({ fps: 60, systems: [mk()] });
  const b = new FixedStepSimulation({ fps: 60, systems: [mk()] });
  const ha = a.step(30), hb = b.step(30);
  assert.deepEqual(ha, hb);
});

test('simulation: rejects backward seeks (rebuild or restore instead)', () => {
  const sim = new FixedStepSimulation({ systems: [new DeterministicOscillator()] });
  sim.step(10);
  assert.throws(() => sim.seekTick(5), /backward/);
});

test('hashing: canonicalJSON is key-order independent', () => {
  assert.equal(canonicalJSON({ a: 1, b: [2, 3] }), canonicalJSON({ b: [2, 3], a: 1 }));
  assert.equal(hashState({ a: 1, b: 2 }), hashState({ b: 2, a: 1 }));
  assert.notEqual(hashState({ a: 1 }), hashState({ a: 2 }));
});

test('simulation: stochastic systems stay deterministic through keyed streams', () => {
  // Same (frame, streamId, sampleIndex) => same randoms, regardless of call order.
  const draw = (frame, i) => sampleRng(frame, 42, i)();
  assert.equal(draw(10, 0), draw(10, 0));
  assert.equal(draw(10, 3), draw(10, 3));
  // Different frames never share random state.
  assert.notEqual(draw(10, 0), draw(11, 0));
});
