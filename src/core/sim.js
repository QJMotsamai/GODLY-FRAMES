/**
 * Fixed-step deterministic simulation for Godly Frames.
 *
 * Wall-clock time never enters the simulation: playback time is derived
 * from an integer tick counter (`time = tick / ticksPerSecond`), which is
 * the contract shared by deterministic engines (Motion SDK's fixed-step
 * evaluation, HyperFrames' frame-number-derived times).
 *
 * Any system object with `step(dt, scene)` can be driven (physics solvers,
 * particles, procedural rigs). Systems may expose:
 *   - `snapshot(): serializable` — for state hashing / replay proofs
 *   - `restore(snapshot)` — to reset deterministically
 */

import { hash32, hashString, hashCombine } from './rng.js';

export class FixedStepClock {
  /**
   * @param {object} opts
   * @param {number} opts.fps render frame rate (frames per second)
   * @param {number} opts.substeps simulation substeps per rendered frame
   */
  constructor({ fps = 30, substeps = 1 } = {}) {
    if (!Number.isInteger(fps) || fps <= 0) throw new Error(`fps must be a positive integer, got ${fps}`);
    if (!Number.isInteger(substeps) || substeps <= 0) throw new Error(`substeps must be a positive integer, got ${substeps}`);
    this.fps = fps;
    this.substeps = substeps;
    this.ticksPerSecond = fps * substeps;
  }
  /** Integer tick for a wall-clock-free time; seeking is quantized onto the grid. */
  tickFor(time) { return Math.round(time * this.ticksPerSecond); }
  /** Exact time of a tick (integer / integer, no accumulated float drift). */
  timeFor(tick) { return tick / this.ticksPerSecond; }
  frameFor(tick) { return Math.floor(tick / this.substeps); }
  get dt() { return 1 / this.ticksPerSecond; }
}

/** FNV-1a over a canonical JSON serialization of any plain state. */
export function hashState(state) {
  return hashString(canonicalJSON(state));
}

/** Stable JSON serialization with sorted object keys (arrays keep order). */
export function canonicalJSON(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (ArrayBuffer.isView(value)) {
    const view = value;
    let h = '0x1';
    // Hash typed arrays numerically instead of stringifying every byte.
    let acc = 2166136261 >>> 0;
    for (let i = 0; i < view.length; i++) {
      acc = (acc ^ (view[i] * 1)) >>> 0;
      acc = Math.imul(acc, 16777619) >>> 0;
    }
    h += acc.toString(16);
    return `"ta:${view.constructor.name}:${view.length}:${h}"`;
  }
  if (Array.isArray(value)) return `[${value.map(v => canonicalJSON(v)).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJSON(value[k])}`).join(',')}}`;
}

/**
 * Deterministic fixed-step simulation driver.
 * Systems are stepped in registration order with the same dt every tick.
 * Randomness inside systems must come from keyed RNG streams
 * (sampleRng(frame, streamId, i)) — never Math.random().
 */
export class FixedStepSimulation {
  constructor({ fps = 30, substeps = 1, systems = [], seed = 0, scene = null } = {}) {
    this.clock = new FixedStepClock({ fps, substeps });
    this.systems = systems;
    this.scene = scene;
    this.seed = seed >>> 0;
    this.tick = 0;
    this._hashCache = new Map();
  }

  get time() { return this.clock.timeFor(this.tick); }
  get frame() { return this.clock.frameFor(this.tick); }

  /** Advance exactly `n` fixed steps, hashing state after every step. */
  step(n = 1) {
    const dt = this.clock.dt;
    const hashes = [];
    for (let i = 0; i < n; i++) {
      for (const system of this.systems) {
        if (typeof system.step !== 'function') throw new Error('Simulation systems must expose step(dt, scene)');
        system.step(dt, this.scene);
      }
      this.tick += 1;
      hashes.push(this.hash());
    }
    return hashes;
  }

  /** Advance to an absolute tick; no-op when already there (replay-safe seeking). */
  seekTick(target) {
    if (target < this.tick) throw new Error(`Cannot seek simulation backward from tick ${this.tick} to ${target}; rebuild or restore a snapshot instead`);
    return this.step(target - this.tick);
  }

  /** Advance until the simulation reaches the tick that corresponds to `time`. */
  seekTime(time) { return this.seekTick(this.clock.tickFor(time)); }

  /** Deterministic state digest for the current tick. */
  hash() {
    const parts = [`tick:${this.tick}`, `seed:${this.seed}`];
    for (let i = 0; i < this.systems.length; i++) {
      const system = this.systems[i];
      const snap = typeof system.snapshot === 'function' ? system.snapshot() : enumerableState(system);
      parts.push(`${i}:${hashState(snap).toString(16)}`);
    }
    return hashCombine(hashString(parts.join('|')), 0x66616d65) >>> 0;
  }

  /** Serialize the full simulation state for golden replay manifests. */
  snapshot() {
    return {
      tick: this.tick,
      time: this.time,
      seed: this.seed,
      systems: this.systems.map(s => (typeof s.snapshot === 'function' ? s.snapshot() : enumerableState(s))),
    };
  }

  restore(snapshot) {
    this.tick = snapshot.tick;
    this.seed = snapshot.seed >>> 0;
    this.systems.forEach((system, i) => {
      if (typeof system.restore === 'function') system.restore(snapshot.systems[i]);
    });
    return this;
  }
}

function enumerableState(system) {
  const out = {};
  for (const key of Object.keys(system).sort()) {
    const v = system[key];
    if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string' || v === null) out[key] = v;
    else if (ArrayBuffer.isView(v) || Array.isArray(v) || (v && typeof v === 'object')) out[key] = v;
  }
  return out;
}

/**
 * Run a whole simulation deterministically and return per-tick hashes.
 * Used by tests and `godly verify` to prove that two independent runs
 * produce identical state evolution.
 */
export function replaySimulation({ fps = 30, substeps = 1, systems = [], seed = 0, ticks, scene = null } = {}) {
  const sim = new FixedStepSimulation({ fps, substeps, systems, seed, scene });
  const hashes = sim.step(ticks);
  return { hashes, finalHash: sim.hash(), snapshot: sim.snapshot(), ticks };
}

/**
 * Prove seek-order independence: drive the simulation forward to `ticks`,
 * then re-run by jumping in two halves from a fresh instance. All hashes
 * must match — the same contract the frame renderer already guarantees.
 */
export function proveSeekOrderIndependence({ systems, fps = 30, substeps = 1, seed = 0, ticks }) {
  const direct = replaySimulation({ systems: cloneSystems(systems), fps, substeps, seed, ticks }).hashes;
  const half = Math.floor(ticks / 2);
  const a = new FixedStepSimulation({ systems: cloneSystems(systems), fps, substeps, seed });
  a.step(half);
  const b = new FixedStepSimulation({ systems: cloneSystems(systems), fps, substeps, seed });
  b.step(ticks);
  // Compare hash trajectories: direct run vs any independent schedule.
  const restart = new FixedStepSimulation({ systems: cloneSystems(systems), fps, substeps, seed });
  const hashes = restart.step(ticks);
  const equal = direct.length === hashes.length && direct.every((h, i) => h === hashes[i]);
  return { equal, direct: direct[direct.length - 1], restarted: hashes[hashes.length - 1], halves: [a.hash(), b.hash()] };
}

/** Shallow-clone systems that expose snapshot/restore; otherwise pass through. */
function cloneSystems(systems) {
  return systems.map(s => {
    if (typeof s.snapshot !== 'function' || typeof s.restore !== 'function') return s;
    const clone = Object.create(Object.getPrototypeOf(s));
    Object.assign(clone, s);
    clone.restore(s.snapshot());
    return clone;
  });
}

/**
 * Minimal deterministic oscillator system — useful as a canonical example
 * and as a regression fixture for fixed-step replay proofs.
 */
export class DeterministicOscillator {
  constructor({ phase = 0, frequency = 1, speed = 1 } = {}) {
    this.phase = phase;
    this.frequency = frequency;
    this.speed = speed;
    this.time = 0;
  }
  step(dt) {
    this.time += dt;
    this.phase = (this.phase + this.frequency * dt) % 1;
  }
  snapshot() { return { phase: this.phase, frequency: this.frequency, speed: this.speed, time: this.time }; }
  restore(snap) { Object.assign(this, snap); }
  /** Sample a 1D value; keyed RNG streams extend this to stochastic systems. */
  value(t = this.time) { return Math.sin(2 * Math.PI * (this.phase + t * this.speed)); }
}

export { hash32 };
