/**
 * CPU scanline z-buffer rasterizer for deterministic preview passes
 * (lit shading, albedo, normals, depth, wireframe).
 *
 * Triangles are clipped against the camera near plane (Sutherland–Hodgman
 * in camera space), so large geometry that straddles the camera plane —
 * floors, backdrops, sky planes — rasterizes correctly instead of
 * vanishing. Fully-in-front triangles take the original fast path with
 * unchanged output.
 *
 * Shading uses smooth interpolated normals and UVs, inverse-square falloff
 * for local lights and a Blinn-Phong lobe, matching the path tracer's
 * Lambert + GGX response closely enough for preview parity.
 */
import { clamp, saturate, mix, PI, fresnelSchlick, ggxDwh, ggxG1 } from '../core/math.js';

const NEAR = 0.05;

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
    const toCamSpace = (p) => {
      const d = p.sub(cam.position);
      return { x: d.dot(right), y: d.dot(up), z: d.dot(forward) };
    };
    const projectCam = (c) => ({
      x: (c.x / (c.z * h * aspect) * .5 + .5) * this.width,
      y: (.5 - (c.y / (c.z * h)) * .5) * this.height,
      z: c.z,
    });
    const lights = scene.lights.filter(l => l.type !== 'env');
    for (const tri of scene.bake()) {
      const verts = [
        { c: toCamSpace(tri.v0), uv: tri.uv0 },
        { c: toCamSpace(tri.v1), uv: tri.uv1 },
        { c: toCamSpace(tri.v2), uv: tri.uv2 },
      ];
      let poly = verts;
      if (verts.some(v => v.c.z < NEAR)) {
        poly = clipNearPlane(verts, NEAR);
        if (poly.length < 3) continue;
      }
      const projected = poly.map(v => ({ ...projectCam(v.c), uv: v.uv }));
      for (let k = 1; k < projected.length - 1; k++) {
        this.rasterTriangle(projected[0], projected[k], projected[k + 1], tri, { mode, lights, scene, wireframe });
      }
    }
    return this.color;
  }
  rasterTriangle(p0, p1, p2, tri, { mode, lights, scene, wireframe }) {
    const area = (p1.x - p0.x) * (p2.y - p0.y) - (p2.x - p0.x) * (p1.y - p0.y);
    if (Math.abs(area) < 1e-6) return;
    const minX = Math.max(0, Math.floor(Math.min(p0.x, p1.x, p2.x)));
    const maxX = Math.min(this.width - 1, Math.ceil(Math.max(p0.x, p1.x, p2.x)));
    const minY = Math.max(0, Math.floor(Math.min(p0.y, p1.y, p2.y)));
    const maxY = Math.min(this.height - 1, Math.ceil(Math.max(p0.y, p1.y, p2.y)));
    const m = tri.material;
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
      const n = tri.n0.scale(w0).addScaled(tri.n1, w1).addScaled(tri.n2, w2).norm();
      if (mode === 'normal') {
        this.color[o] = n.x * .5 + .5; this.color[o+1] = n.y * .5 + .5; this.color[o+2] = n.z * .5 + .5;
        continue;
      }
      if (mode === 'depth') {
        const d = saturate(1 - z / 20);
        this.color[o] = d; this.color[o+1] = d; this.color[o+2] = d;
        continue;
      }
      const uv = [
        tri.uv0[0] * w0 + tri.uv1[0] * w1 + tri.uv2[0] * w2,
        tri.uv0[1] * w0 + tri.uv1[1] * w1 + tri.uv2[1] * w2,
      ];
      const p = tri.v0.scale(w0).addScaled(tri.v1, w1).addScaled(tri.v2, w2);
      const tex = m.sample(uv[0], uv[1], p);
      const albedo = tex.albedo || m.albedo;
      if (mode === 'albedo') {
        this.color[o] = albedo[0]; this.color[o+1] = albedo[1]; this.color[o+2] = albedo[2];
        continue;
      }
      const roughness = clamp(tex.roughness ?? m.roughness, .02, 1);
      const metallic = tex.metalness ?? m.metallic;
      const emission = tex.emission ?? m.emission ?? [0, 0, 0];
      const env = scene.envIntensity ?? .08;
      const bg = scene.background;
      const viewDir = scene.camera.position.sub(p).norm();
      const alpha = roughness * roughness;
      const cosI = Math.max(0, n.dot(viewDir));
      const f0 = [mix(.04, albedo[0], metallic), mix(.04, albedo[1], metallic), mix(.04, albedo[2], metallic)];
      let r = albedo[0] * bg[0] * env, g = albedo[1] * bg[1] * env, b = albedo[2] * bg[2] * env;
      for (const l of lights) {
        let ld, atten;
        if (l.type === 'directional') {
          ld = l.direction.scale(-1).norm(); atten = 1;
        } else {
          const delta = l.position.sub(p);
          const dist = delta.len();
          ld = delta.scale(1 / Math.max(dist, 1e-6));
          atten = 1 / Math.max(dist * dist, .01);
        }
        const nl = Math.max(0, n.dot(ld));
        const irr = l.intensity * atten;
        const lc = l.color;
        r += albedo[0] * (1 - metallic) * nl * irr * lc[0] / PI;
        g += albedo[1] * (1 - metallic) * nl * irr * lc[1] / PI;
        b += albedo[2] * (1 - metallic) * nl * irr * lc[2] / PI;
        const hv = ld.add(viewDir).norm();
        const cosH = Math.max(0, n.dot(hv));
        const D = ggxDwh(cosH, alpha);
        const G = ggxG1(cosI, alpha) * ggxG1(nl, alpha);
        const spec = (D * G) / (4 * Math.max(cosI, 1e-4) * Math.max(nl, 1e-4)) * irr * nl;
        r += spec * lc[0] * fresnelSchlick(cosH, f0[0]);
        g += spec * lc[1] * fresnelSchlick(cosH, f0[1]);
        b += spec * lc[2] * fresnelSchlick(cosH, f0[2]);
      }
      this.color[o] = r + emission[0];
      this.color[o+1] = g + emission[1];
      this.color[o+2] = b + emission[2];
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
  toRGB8() {
    const out = new Uint8Array(this.width * this.height * 3);
    for (let i = 0; i < out.length; i++) out[i] = Math.round(saturate(this.color[i]) * 255);
    return out;
  }
}

/** Sutherland–Hodgman clip of a polygon against the camera near plane z >= zNear. */
function clipNearPlane(poly, zNear) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const aIn = a.c.z >= zNear, bIn = b.c.z >= zNear;
    if (aIn) out.push(a);
    if (aIn !== bIn) {
      const t = (zNear - a.c.z) / (b.c.z - a.c.z);
      out.push({
        c: { x: a.c.x + (b.c.x - a.c.x) * t, y: a.c.y + (b.c.y - a.c.y) * t, z: zNear },
        uv: [a.uv[0] + (b.uv[0] - a.uv[0]) * t, a.uv[1] + (b.uv[1] - a.uv[1]) * t],
      });
    }
  }
  return out;
}
