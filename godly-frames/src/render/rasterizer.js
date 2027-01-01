/**
 * CPU scanline z-buffer rasterizer for deterministic preview passes
 * (base mesh, albedo, normals, depth, wireframe, skeleton overlay).
 */
import { V, clamp, saturate } from '../core/math.js';

export class Rasterizer {
  constructor(width, height, { background = [0.02, 0.02, 0.03] } = {}) {
    this.width = width; this.height = height;
    this.color = new Float32Array(width * height * 3);
    this.depth = new Float32Array(width * height).fill(Infinity);
    this.background = background;
  }
  clear() {
    this.depth.fill(Infinity);
    for (let i = 0; i < this.color.length; i += 3) {
      this.color[i] = this.background[0];
      this.color[i+1] = this.background[1];
      this.color[i+2] = this.background[2];
    }
  }
  render(scene, { mode = 'lit', wireframe = false } = {}) {
    this.clear();
    const cam = scene.camera;
    const { forward, right, up } = cam.basis();
    const aspect = this.width / this.height;
    const h = Math.tan((cam.fov * Math.PI / 180) / 2);
    const project = (p) => {
      const d = p.sub(cam.position);
      const z = d.dot(forward);
      if (z < 1e-4) return null;
      const x = d.dot(right) / (z * h * aspect);
      const y = d.dot(up) / (z * h);
      return { x: (x * .5 + .5) * this.width, y: (.5 - y * .5) * this.height, z };
    };
    const lights = scene.lights.filter(l => l.type !== 'env');
    for (const tri of scene.bake()) {
      const p0 = project(tri.v0), p1 = project(tri.v1), p2 = project(tri.v2);
      if (!p0 || !p1 || !p2) continue;
      const area = (p1.x - p0.x) * (p2.y - p0.y) - (p2.x - p0.x) * (p1.y - p0.y);
      if (Math.abs(area) < 1e-6) continue;
      const minX = Math.max(0, Math.floor(Math.min(p0.x, p1.x, p2.x)));
      const maxX = Math.min(this.width - 1, Math.ceil(Math.max(p0.x, p1.x, p2.x)));
      const minY = Math.max(0, Math.floor(Math.min(p0.y, p1.y, p2.y)));
      const maxY = Math.min(this.height - 1, Math.ceil(Math.max(p0.y, p1.y, p2.y)));
      const m = tri.material;
      const tex = m.sample((tri.uv0[0] + tri.uv1[0] + tri.uv2[0]) / 3, (tri.uv0[1] + tri.uv1[1] + tri.uv2[1]) / 3, tri.v0);
      const albedo = tex.albedo || m.albedo;
      let shade = 1;
      if (mode === 'lit') {
        const n = tri.n0.add(tri.n1).add(tri.n2).norm();
        shade = scene.envIntensity ?? .08;
        for (const l of lights) {
          const ld = l.type === 'directional' ? l.direction.scale(-1) : l.position.sub(tri.v0).norm();
          const nl = Math.max(0, n.dot(ld));
          shade += nl * l.intensity * .12 * (l.color[0] * .3 + l.color[1] * .6 + l.color[2] * .1);
        }
      } else if (mode === 'normal') {
        const n = tri.n0.add(tri.n1).add(tri.n2).norm();
        this.color = this.color; // handled below
      }
      for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
        const px = x + .5, py = y + .5;
        const w0 = ((p1.x - px) * (p2.y - py) - (p2.x - px) * (p1.y - py)) / area;
        const w1 = ((p2.x - px) * (p0.y - py) - (p0.x - px) * (p2.y - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * p0.z + w1 * p1.z + w2 * p2.z;
        const idx = y * this.width + x;
        if (z >= this.depth[idx]) continue;
        this.depth[idx] = z;
        const o = idx * 3;
        if (mode === 'normal') {
          const n = tri.n0.scale(w0).addScaled(tri.n1, w1).addScaled(tri.n2, w2).norm();
          this.color[o] = n.x * .5 + .5; this.color[o+1] = n.y * .5 + .5; this.color[o+2] = n.z * .5 + .5;
        } else if (mode === 'depth') {
          const d = saturate(1 - z / 20);
          this.color[o] = d; this.color[o+1] = d; this.color[o+2] = d;
        } else {
          this.color[o] = albedo[0] * shade;
          this.color[o+1] = albedo[1] * shade;
          this.color[o+2] = albedo[2] * shade;
        }
      }
      if (wireframe) {
        for (const [a, b] of [[p0, p1], [p1, p2], [p2, p0]]) {
          const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
          for (let s = 0; s <= steps; s++) {
            const t = s / steps, x = Math.round(a.x + (b.x - a.x) * t), y = Math.round(a.y + (b.y - a.y) * t);
            if (x < 0 || x >= this.width || y < 0 || y >= this.height) continue;
            const idx = y * this.width + x, o = idx * 3;
            this.color[o] = .2; this.color[o+1] = .9; this.color[o+2] = 1;
          }
        }
      }
    }
    return this.color;
  }
  toRGB8() {
    const out = new Uint8Array(this.width * this.height * 3);
    for (let i = 0; i < out.length; i++) out[i] = Math.round(saturate(this.color[i]) * 255);
    return out;
  }
}
