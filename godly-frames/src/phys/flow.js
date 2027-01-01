/** Deterministic curl-noise flow fields and particle advection. */
import { V, Vec3, clamp, fbm3, curl3, TAU } from '../core/math.js';
import { sampleRng } from '../core/rng.js';

export class FlowField {
  constructor(options = {}) {
    this.scale = options.scale ?? 0.7;
    this.strength = options.strength ?? 1;
    this.timeScale = options.timeScale ?? 0.15;
    this.gravity = options.gravity ?? V(0, -0.08, 0);
    this.turbulence = options.turbulence ?? 1;
    this.seed = options.seed ?? 1;
    this.bounds = options.bounds || null;
  }
  sample(position, time = 0) {
    const p = position instanceof Vec3 ? position : V(...position);
    const t = time * this.timeScale + this.seed * 0.01;
    const curl = curl3(p.x * this.scale, p.y * this.scale, p.z * this.scale + t, 0.002);
    const drift = V(
      Math.sin(p.y * 2.1 + t * 2) * 0.18,
      Math.cos(p.z * 1.7 - t) * 0.12,
      Math.sin(p.x * 1.9 + t * 1.3) * 0.18,
    );
    return curl.scale(this.strength * this.turbulence).add(drift).add(this.gravity);
  }
  advect(position, time, dt) {
    const p = position instanceof Vec3 ? position : V(...position);
    const k1 = this.sample(p, time);
    const k2 = this.sample(p.addScaled(k1, dt * 0.5), time + dt * 0.5);
    const next = p.addScaled(k2, dt);
    if (!this.bounds) return next;
    const b = this.bounds;
    return V(
      b.min.x <= next.x && next.x <= b.max.x ? next.x : b.min.x + ((next.x - b.min.x) % (b.max.x - b.min.x) + (b.max.x - b.min.x)) % (b.max.x - b.min.x),
      b.min.y <= next.y && next.y <= b.max.y ? next.y : b.min.y + ((next.y - b.min.y) % (b.max.y - b.min.y) + (b.max.y - b.min.y)) % (b.max.y - b.min.y),
      b.min.z <= next.z && next.z <= b.max.z ? next.z : b.min.z + ((next.z - b.min.z) % (b.max.z - b.min.z) + (b.max.z - b.min.z)) % (b.max.z - b.min.z),
    );
  }
}

export class FlowParticles {
  constructor(count = 256, options = {}) {
    this.count = count;
    this.field = options.field || new FlowField(options);
    this.positions = [];
    this.ages = new Float32Array(count);
    this.lifetimes = new Float32Array(count);
    const rng = sampleRng(options.seed ?? 1, 42, 0);
    for (let i = 0; i < count; i++) {
      const bounds = options.bounds || { min: V(-2, -1, -2), max: V(2, 2, 2) };
      this.positions.push(V(
        bounds.min.x + rng() * (bounds.max.x - bounds.min.x),
        bounds.min.y + rng() * (bounds.max.y - bounds.min.y),
        bounds.min.z + rng() * (bounds.max.z - bounds.min.z),
      ));
      this.ages[i] = rng() * 4;
      this.lifetimes[i] = 2 + rng() * 5;
    }
    this.bounds = options.bounds || { min: V(-2, -1, -2), max: V(2, 2, 2) };
  }
  step(time, dt) {
    for (let i = 0; i < this.count; i++) {
      this.ages[i] += dt;
      if (this.ages[i] > this.lifetimes[i]) {
        const rng = sampleRng(Math.floor(time * 60), i, 99);
        const b = this.bounds;
        this.positions[i] = V(b.min.x + rng() * (b.max.x - b.min.x), b.min.y + rng() * (b.max.y - b.min.y), b.min.z + rng() * (b.max.z - b.min.z));
        this.ages[i] = 0; this.lifetimes[i] = 2 + rng() * 5;
      } else this.positions[i] = this.field.advect(this.positions[i], time, dt);
    }
    return this.positions;
  }
}
