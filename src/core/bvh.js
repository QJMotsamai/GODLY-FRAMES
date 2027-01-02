/** Median-split BVH over flat triangle arrays for CPU ray tracing.
 *
 * The traversal hot path is allocation-free: triangle intersection is
 * Möller–Trumbore in scalar maths, so a frame does not spend its time
 * collecting Vec3 garbage. Nodes are stored in a flat array with primitive
 * left/right indices and leaf ranges.
 */
import { V } from './math.js';

function boundsHit(ox, oy, oz, idx, idy, idz, min, max, tMax) {
  let t0 = (min.x - ox) * idx, t1 = (max.x - ox) * idx;
  let tmin = Math.min(t0, t1), tmax = Math.max(t0, t1);
  t0 = (min.y - oy) * idy; t1 = (max.y - oy) * idy;
  tmin = Math.max(tmin, Math.min(t0, t1)); tmax = Math.min(tmax, Math.max(t0, t1));
  t0 = (min.z - oz) * idz; t1 = (max.z - oz) * idz;
  tmin = Math.max(tmin, Math.min(t0, t1)); tmax = Math.min(tmax, Math.max(t0, t1));
  return tmax >= Math.max(tmin, 0) && tmin < tMax;
}

/** Scalar Möller–Trumbore. Returns a hit record or null; allocates only on hit. */
function intersectTriangle(origin, dir, tri, tMax) {
  const v0x = tri.v0.x, v0y = tri.v0.y, v0z = tri.v0.z;
  const e1x = tri.v1.x - v0x, e1y = tri.v1.y - v0y, e1z = tri.v1.z - v0z;
  const e2x = tri.v2.x - v0x, e2y = tri.v2.y - v0y, e2z = tri.v2.z - v0z;
  const px = dir.y * e2z - dir.z * e2y;
  const py = dir.z * e2x - dir.x * e2z;
  const pz = dir.x * e2y - dir.y * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-10) return null;
  const invDet = 1 / det;
  const tvx = origin.x - v0x, tvy = origin.y - v0y, tvz = origin.z - v0z;
  const u = (tvx * px + tvy * py + tvz * pz) * invDet;
  if (u < -1e-6 || u > 1 + 1e-6) return null;
  const qx = tvy * e1z - tvz * e1y;
  const qy = tvz * e1x - tvx * e1z;
  const qz = tvx * e1y - tvy * e1x;
  const v = (dir.x * qx + dir.y * qy + dir.z * qz) * invDet;
  if (v < -1e-6 || u + v > 1 + 1e-6) return null;
  const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
  if (t < 1e-5 || t > tMax) return null;
  const w = 1 - u - v;
  let nx = tri.n0.x * w + tri.n1.x * u + tri.n2.x * v;
  let ny = tri.n0.y * w + tri.n1.y * u + tri.n2.y * v;
  let nz = tri.n0.z * w + tri.n1.z * u + tri.n2.z * v;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl; ny /= nl; nz /= nl;
  const front = nx * dir.x + ny * dir.y + nz * dir.z < 0;
  const allowBackface = tri.material.doubleSided || tri.material.transmission > 0;
  if (!front && !allowBackface) return null;
  if (!front) { nx = -nx; ny = -ny; nz = -nz; }
  return {
    t,
    point: V(origin.x + dir.x * t, origin.y + dir.y * t, origin.z + dir.z * t),
    normal: V(nx, ny, nz),
    uv: [
      tri.uv0[0] * w + tri.uv1[0] * u + tri.uv2[0] * v,
      tri.uv0[1] * w + tri.uv1[1] * u + tri.uv2[1] * v,
    ],
    tri,
    front,
  };
}

export class BVH {
  constructor(triangles, leafSize = 4) {
    this.triangles = triangles;
    this.nodes = [];
    this.leafSize = leafSize;
    if (!triangles.length) return;
    const prims = triangles.map((tri, i) => {
      const min = V(Math.min(tri.v0.x, tri.v1.x, tri.v2.x), Math.min(tri.v0.y, tri.v1.y, tri.v2.y), Math.min(tri.v0.z, tri.v1.z, tri.v2.z));
      const max = V(Math.max(tri.v0.x, tri.v1.x, tri.v2.x), Math.max(tri.v0.y, tri.v1.y, tri.v2.y), Math.max(tri.v0.z, tri.v1.z, tri.v2.z));
      return { i, min, max, center: min.add(max).scale(.5) };
    });
    this.build(prims);
  }
  build(prims) {
    const idx = this.nodes.length;
    let min = V(1e30, 1e30, 1e30), max = V(-1e30, -1e30, -1e30);
    for (const p of prims) {
      min = V(Math.min(min.x, p.min.x), Math.min(min.y, p.min.y), Math.min(min.z, p.min.z));
      max = V(Math.max(max.x, p.max.x), Math.max(max.y, p.max.y), Math.max(max.z, p.max.z));
    }
    this.nodes.push({ min, max, left: -1, right: -1, start: 0, count: 0 });
    if (prims.length <= this.leafSize) {
      this.nodes[idx].start = this.ordered ? this.ordered.length : 0;
      this.ordered = this.ordered || [];
      for (const p of prims) this.ordered.push(p.i);
      this.nodes[idx].count = prims.length;
      return idx;
    }
    const extent = max.sub(min);
    const axis = extent.x > extent.y && extent.x > extent.z ? 'x' : extent.y > extent.z ? 'y' : 'z';
    prims.sort((a, b) => a.center[axis] - b.center[axis]);
    const mid = prims.length >> 1;
    const l = this.build(prims.slice(0, mid));
    const r = this.build(prims.slice(mid));
    this.nodes[idx].left = l; this.nodes[idx].right = r;
    return idx;
  }
  intersect(origin, dir, tMax = Infinity) {
    if (!this.nodes.length) return null;
    const idx = 1 / (dir.x || 1e-12), idy = 1 / (dir.y || 1e-12), idz = 1 / (dir.z || 1e-12);
    const stack = [0];
    let bestT = tMax, best = null;
    while (stack.length) {
      const node = this.nodes[stack.pop()];
      if (!boundsHit(origin.x, origin.y, origin.z, idx, idy, idz, node.min, node.max, bestT)) continue;
      if (node.count > 0) {
        const end = node.start + node.count;
        for (let k = node.start; k < end; k++) {
          const hit = intersectTriangle(origin, dir, this.triangles[this.ordered[k]], bestT);
          if (hit && hit.t < bestT) { bestT = hit.t; best = hit; }
        }
      } else {
        stack.push(node.left, node.right);
      }
    }
    return best;
  }
  /** Any-hit shadow query with alpha-aware early exit. */
  occluded(origin, dir, maxT) {
    if (!this.nodes.length) return false;
    const idx = 1 / (dir.x || 1e-12), idy = 1 / (dir.y || 1e-12), idz = 1 / (dir.z || 1e-12);
    const stack = [0];
    while (stack.length) {
      const node = this.nodes[stack.pop()];
      if (!boundsHit(origin.x, origin.y, origin.z, idx, idy, idz, node.min, node.max, maxT)) continue;
      if (node.count > 0) {
        const end = node.start + node.count;
        for (let k = node.start; k < end; k++) {
          const tri = this.triangles[this.ordered[k]];
          if (tri.material.transmission > 0.99) continue;
          if (intersectTriangle(origin, dir, tri, maxT)) return true;
        }
      } else stack.push(node.left, node.right);
    }
    return false;
  }
}
