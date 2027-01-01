/**
 * Unified deterministic timeline contract:
 * HyperFrames paused timelines, Remotion pure interpolation/spring math, and
 * Motion Canvas-style reactive signals and generator coroutines.
 */
import { clamp, saturate, mix } from './math.js';

export const EASING = {
  linear: x => x,
  easeInQuad: x => x * x,
  easeOutQuad: x => 1 - (1 - x) ** 2,
  easeInOutQuad: x => x < .5 ? 2*x*x : 1 - (-2*x+2)**2/2,
  easeInCubic: x => x ** 3,
  easeOutCubic: x => 1 - (1 - x) ** 3,
  easeInOutCubic: x => x < .5 ? 4*x*x*x : 1 - (-2*x+2)**3/2,
  easeOutQuart: x => 1 - (1 - x) ** 4,
  easeOutExpo: x => x === 1 ? 1 : 1 - 2 ** (-10 * x),
  easeInOutExpo: x => x === 0 ? 0 : x === 1 ? 1 : x < .5 ? 2 ** (20*x - 10) / 2 : (2 - 2 ** (-20*x + 10)) / 2,
  easeOutBack: x => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (x-1)**3 + c1 * (x-1)**2; },
  easeOutElastic: x => x === 0 ? 0 : x === 1 ? 1 : 2 ** (-10*x) * Math.sin((x*10 - .75) * (2*Math.PI/3)) + 1,
  smooth: x => x * x * (3 - 2 * x),
  smoother: x => x * x * x * (x * (x * 6 - 15) + 10),
};

/** Remotion-compatible piecewise interpolation with extrapolation policies. */
export function interpolate(input, inputRange, outputRange, options = {}) {
  const { extrapolateLeft = 'extend', extrapolateRight = 'extend', easing = EASING.linear } = options;
  if (inputRange.length !== outputRange.length) throw new Error('inputRange and outputRange must have equal length');
  if (inputRange.length < 2) throw new Error('inputRange must contain at least two elements');
  const last = inputRange.length - 1;
  if (input < inputRange[0]) {
    if (extrapolateLeft === 'identity') return input;
    if (extrapolateLeft === 'clamp') return outputRange[0];
  }
  if (input > inputRange[last]) {
    if (extrapolateRight === 'identity') return input;
    if (extrapolateRight === 'clamp') return outputRange[last];
  }
  let i = 0;
  while (i < last - 1 && input > inputRange[i + 1]) i++;
  const dx = inputRange[i + 1] - inputRange[i];
  if (dx === 0) return outputRange[i];
  const t = easing((input - inputRange[i]) / dx);
  const a = outputRange[i], b = outputRange[i + 1];
  if (Array.isArray(a) && Array.isArray(b)) return a.map((v, k) => mix(v, b[k], t));
  return mix(a, b, t);
}

/** Closed-form damped harmonic oscillator; scrubbing never integrates state. */
export function spring({ frame, fps, config = {}, from = 0, to = 1, delay = 0 }) {
  const { mass = 1, damping = 10, stiffness = 100, overshootClamping = false } = config;
  const f = Math.max(0, frame - delay);
  if (f === 0) return from;
  const t = f / fps, dist = to - from;
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  let p = 0;
  if (zeta < 1 - 1e-7) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    p = 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + (zeta * w0 / wd) * Math.sin(wd * t));
  } else if (Math.abs(zeta - 1) <= 1e-7) {
    p = 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  } else {
    const root = Math.sqrt(zeta * zeta - 1);
    const s1 = -w0 * (zeta - root), s2 = -w0 * (zeta + root);
    const c1 = s2 / (s2 - s1), c2 = -s1 / (s2 - s1);
    p = 1 - (c1 * Math.exp(s1 * t) + c2 * Math.exp(s2 * t));
  }
  if (overshootClamping) {
    if (from < to && p > 1) return to;
    if (from > to && p < 1) return to;
  }
  return from + p * dist;
}

export class Timeline {
  constructor(id = 'master', duration = 5, fps = 30) {
    this.id = id; this.duration = duration; this.fps = fps;
    this.tracks = new Map(); this.clips = []; this.paused = true; this.time = 0;
  }
  addClip(clip) {
    const c = { start: 0, duration: this.duration, trackIndex: 0, ...clip };
    this.clips.push(c); this.clips.sort((a, b) => a.start - b.start); return c;
  }
  to(name, times, values, options = {}) {
    if (times.length !== values.length) throw new Error(`Track ${name} times/values length mismatch`);
    this.tracks.set(name, { times, values, ...options }); return this;
  }
  seek(seconds, suppressEvents = false) {
    const t = clamp(seconds, 0, this.duration); this.time = t;
    for (const clip of this.clips) {
      const local = t - clip.start;
      clip.active = local >= 0 && local <= clip.duration;
      clip.progress = saturate(local / (clip.duration || 1));
      if (clip.onUpdate && !suppressEvents) clip.onUpdate(clip.progress, clip);
    }
    const state = {};
    for (const [name, tr] of this.tracks) {
      state[name] = interpolate(t, tr.times, tr.values, { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', ...tr });
    }
    return state;
  }
  seekFrame(frame) { return this.seek(frame / this.fps); }
  play() { this.paused = false; return this; }
  pause() { this.paused = true; return this; }
}

export function registerTimeline(id, timeline, globalObj = globalThis) {
  globalObj.__timelines = globalObj.__timelines || {};
  globalObj.__timelines[id] = timeline;
  globalObj.__godlyTimelines = globalObj.__timelines;
  return timeline;
}

let activeComputation = null;
export function createSignal(initial) {
  let value = initial;
  const subscribers = new Set();
  function signal(...args) {
    if (args.length === 0) {
      if (activeComputation) activeComputation.deps.add(signal);
      return value;
    }
    if (Object.is(value, args[0])) return value;
    value = args[0];
    for (const sub of [...subscribers]) sub();
    return value;
  }
  signal.subscribe = fn => { subscribers.add(fn); return () => subscribers.delete(fn); };
  signal.deps = new Set();
  return signal;
}

export function computed(fn) {
  const signal = createSignal(undefined);
  let subscriptions = [];
  const recompute = () => {
    for (const unsubscribe of subscriptions) unsubscribe();
    subscriptions = [];
    signal.deps.clear();
    const previous = activeComputation;
    activeComputation = signal;
    try { signal(fn()); } finally { activeComputation = previous; }
    for (const dep of signal.deps) subscriptions.push(dep.subscribe(recompute));
  };
  recompute();
  return signal;
}

/**
 * Deterministic Motion Canvas-style coroutine director. A generator yields a
 * duration in seconds (or {duration, value}); seeking replays from zero, so
 * backward and skipped seeks produce the same state.
 */
export class CoroutineDirector {
  constructor(fps = 30) { this.fps = fps; this.tasks = []; this.time = 0; }
  add(generator, name = 'task') {
    const task = { generator, name, factory: typeof generator === 'function' ? generator : () => generator, done: false, value: undefined };
    this.tasks.push(task); return task;
  }
  seek(t) {
    this.time = t;
    for (const task of this.tasks) {
      const gen = task.factory(); let elapsed = 0, value = undefined, done = false;
      let guard = 0;
      while (guard++ < 10000) {
        const step = gen.next();
        if (step.done) { done = true; value = step.value; break; }
        const wait = typeof step.value === 'number' ? step.value : (step.value?.duration ?? 0);
        if (elapsed + wait > t) { value = step.value?.value ?? step.value; break; }
        elapsed += wait; value = step.value?.value ?? step.value;
        if (wait === 0 && step.value === undefined) continue;
      }
      task.done = done; task.value = value;
    }
    return this.tasks.map(x => x.value);
  }
  advance(dt) { return this.seek(this.time + dt); }
}
