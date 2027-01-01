/** Position-based dynamics with distance constraints and soft contacts. */
import { V, Vec3, clamp } from '../core/math.js';

export class SoftContact {
  constructor({ type = 'plane', position = V(0, 0, 0), normal = V(0, 1, 0), radius = 1, friction = 0.2, restitution = 0 } = {}) {
    this.type = type; this.position = position instanceof Vec3 ? position : V(...position);
    this.normal = normal instanceof Vec3 ? normal : V(...normal).norm();
    this.radius = radius; this.friction = friction; this.restitution = restitution;
  }
  resolve(particle) {
    const p = particle.position, previous = particle.previous;
    if (this.type === 'plane') {
      const distance = p.sub(this.position).dot(this.normal);
      if (distance < 0) {
        p.addScaled(this.normal, -distance);
        const tangent = previous.sub(p);
        tangent.addScaled(this.normal, -tangent.dot(this.normal));
        p.addScaled(tangent, -this.friction);
      }
    } else if (this.type === 'sphere') {
      const delta = p.sub(this.position), d = delta.len();
      const min = this.radius + (particle.radius || 0);
      if (d < min) {
        const n = d > 1e-8 ? delta.scale(1 / d) : this.normal;
        particle.position = this.position.addScaled(n, min);
        const tangent = previous.sub(particle.position);
        tangent.addScaled(n, -tangent.dot(n));
        particle.position.addScaled(tangent, -this.friction);
      }
    }
  }
}

export class PositionBasedDynamics {
  constructor(options = {}) {
    this.particles = [];
    this.constraints = [];
    this.contacts = options.contacts || [];
    this.gravity = options.gravity instanceof Vec3 ? options.gravity : V(...(options.gravity || [0, -9.81, 0]));
    this.damping = options.damping ?? 0.995;
    this.iterations = options.iterations || 8;
    this.time = 0;
  }
  addParticle(position, { mass = 1, radius = 0, pinned = false } = {}) {
    const p = position instanceof Vec3 ? position.clone() : V(...position);
    const particle = { position: p, previous: p.clone(), mass, invMass: pinned ? 0 : 1 / mass, radius, pinned };
    this.particles.push(particle); return particle;
  }
  addDistance(a, b, stiffness = 1, restLength = null) {
    const pa = typeof a === 'number' ? this.particles[a] : a;
    const pb = typeof b === 'number' ? this.particles[b] : b;
    const constraint = { a: pa, b: pb, restLength: restLength ?? pa.position.sub(pb.position).len(), stiffness };
    this.constraints.push(constraint); return constraint;
  }
  addContact(contact) { this.contacts.push(contact); return contact; }
  step(dt) {
    const substeps = 2, h = dt / substeps;
    for (let s = 0; s < substeps; s++) {
      for (const p of this.particles) {
        if (p.invMass === 0) { p.previous = p.position.clone(); continue; }
        const velocity = p.position.sub(p.previous).scale(this.damping);
        p.previous = p.position.clone();
        p.position = p.position.add(velocity).addScaled(this.gravity, h * h);
      }
      for (let iteration = 0; iteration < this.iterations; iteration++) {
        for (const c of this.constraints) this.solveDistance(c);
        for (const p of this.particles) for (const contact of this.contacts) contact.resolve(p);
      }
      this.time += h;
    }
    return this.particles;
  }
  solveDistance(c) {
    const delta = c.b.position.sub(c.a.position), length = delta.len();
    if (length < 1e-8) return;
    const correction = (length - c.restLength) / length * c.stiffness;
    const total = c.a.invMass + c.b.invMass;
    if (total === 0) return;
    const aShare = c.a.invMass / total, bShare = c.b.invMass / total;
    c.a.position.addScaled(delta, correction * aShare);
    c.b.position.addScaled(delta, -correction * bShare);
  }
}
