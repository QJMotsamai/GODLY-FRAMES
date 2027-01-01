/** CPU XPBD-style cloth with structural, shear and bending constraints. */
import { V, Vec3, clamp } from '../core/math.js';
import { PositionBasedDynamics, SoftContact } from './pbd.js';

export class ClothSolver {
  constructor(options = {}) {
    this.width = options.width || 12;
    this.height = options.height || 12;
    this.spacing = options.spacing || 0.12;
    this.origin = options.origin instanceof Vec3 ? options.origin : V(...(options.origin || [-0.6, 1.8, 0]));
    this.pbd = new PositionBasedDynamics({ gravity: options.gravity || [0, -9.81, 0], iterations: options.iterations || 6, damping: options.damping ?? 0.99 });
    this.grid = [];
    this.constraints = [];
    this.contacts = options.contacts || [new SoftContact({ type: 'plane', position: V(0, 0, 0), normal: V(0, 1, 0) })];
    this.wind = options.wind instanceof Vec3 ? options.wind : V(...(options.wind || [0.8, 0, 0.25]));
    this.pin = options.pin || null;
    this.time = 0;
    this.build();
  }
  build() {
    const { width, height, spacing, origin } = this;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const pinned = optionsPin(this, x, y);
      const particle = this.pbd.addParticle(origin.add(V(x * spacing - (width - 1) * spacing / 2, -y * spacing, 0)), { mass: 0.08, pinned });
      this.grid.push(particle);
    }
    const at = (x, y) => this.grid[y * this.width + x];
    const add = (a, b, stiffness = 1) => {
      if (!a || !b) return;
      this.constraints.push({ a, b, restLength: a.position.sub(b.position).len(), stiffness });
    };
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (x + 1 < width) add(at(x, y), at(x + 1, y), 1);
      if (y + 1 < height) add(at(x, y), at(x, y + 1), 1);
      if (x + 1 < width && y + 1 < height) { add(at(x, y), at(x + 1, y + 1), 0.35); add(at(x + 1, y), at(x, y + 1), 0.35); }
      if (x + 2 < width) add(at(x, y), at(x + 2, y), 0.12);
      if (y + 2 < height) add(at(x, y), at(x, y + 2), 0.12);
    }
    this.pbd.constraints = this.constraints;
    this.pbd.contacts = this.contacts;
  }
  step(dt, coupling = null) {
    this.time += dt;
    const gust = this.wind.scale(Math.sin(this.time * 2.3) * 0.5 + 0.5);
    for (const p of this.pbd.particles) if (p.invMass > 0) p.position.addScaled(gust, dt * dt * 0.15);
    if (coupling) coupling(this.pbd.particles, dt, this);
    this.pbd.step(dt);
    return this.grid.map(p => p.position);
  }
}
function optionsPin(cloth, x, y) {
  // Top row pinned by default; a custom pin callback can override it.
  return cloth.pin ? cloth.pin(x, y) : y === 0 && (x === 0 || x === cloth.width - 1 || x === Math.floor(cloth.width / 2));
}

export function createCloth(options = {}) { return new ClothSolver(options); }
