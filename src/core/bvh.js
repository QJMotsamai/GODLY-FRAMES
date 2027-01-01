/** Median-split BVH over flat triangle arrays for CPU ray tracing. */
import { V } from './math.js';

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
  static intersectBounds(origin, invDir, min, max, tMax) {
    let t0 = (min.x - origin.x) * invDir.x, t1 = (max.x - origin.x) * invDir.x;
    let tmin = Math.min(t0, t1), tmax = Math.max(t0, t1);
    t0 = (min.y - origin.y) * invDir.y; t1 = (max.y - origin.y) * invDir.y;
    tmin = Math.max(tmin, Math.min(t0, t1)); tmax = Math.min(tmax, Math.max(t0, t1));
    t0 = (min.z - origin.z) * invDir.z; t1 = (max.z - origin.z) * invDir.z;
    tmin = Math.max(tmin, Math.min(t0, t1)); tmax = Math.min(tmax, Math.max(t0, t1));
    return tmax >= Math.max(tmin, 0) && tmin < tMax ? tmin : Infinity;
  }
  intersect(origin, dir, tMax = Infinity) {
    if (!this.nodes.length) return null;
    const inv = V(1 / (dir.x || 1e-12), 1 / (dir.y || 1e-12), 1 / (dir.z || 1e-12));
    const stack = [0];
    let bestT = tMax, best = null;
    while (stack.length) {
      const ni = stack.pop(), node = this.nodes[ni];
      if (BVH.intersectBounds(origin, inv, node.min, node.max, bestT) === Infinity) continue;
      if (node.count > 0) {
        for (let k = node.start; k < node.start + node.count; k++) {
          const tri = this.triangles[this.ordered[k]];
          const hit = BVH.intersectTriangle(origin, dir, tri, bestT);
          if (hit && hit.t < bestT) { bestT = hit.t; best = hit; }
        }
      } else {
        stack.push(node.left, node.right);
      }
    }
    return best;
  }
  static intersectTriangle(origin, dir, tri, tMax) {
    const e1 = tri.v1.sub(tri.v0), e2 = tri.v2.sub(tri.v0);
    const p = dir.cross(e2);
    const det = e1.dot(p);
    if (Math.abs(det) < 1e-10) return null;
    const invDet = 1 / det;
    const tv = origin.sub(tri.v0);
    const u = tv.dot(p) * invDet;
    if (u < -1e-6 || u > 1 + 1e-6) return null;
    const q = tv.cross(e1);
    const v = dir.dot(q) * invDet;
    if (v < -1e-6 || u + v > 1 + 1e-6) return null;
    const t = e2.dot(q) * invDet;
    if (t < 1e-5 || t > tMax) return null;
    const w = 1 - u - v;
    let n = tri.n0.scale(w).addScaled(tri.n1, u).addScaled(tri.n2, v).norm();
    let front = n.dot(dir) < 0;
    const allowBackface = tri.material.doubleSided || tri.material.transmission > 0;
    if (!front && !allowBackface) return null;
    if (!front) n = n.neg();
    const uv = [
      tri.uv0[0]*w + tri.uv1[0]*u + tri.uv2[0]*v,
      tri.uv0[1]*w + tri.uv1[1]*u + tri.uv2[1]*v,
    ];
    return { t, point: origin.addScaled(dir, t), normal: n, geometricNormal: e1.cross(e2).norm(), uv, tri, front };
  }
  /** Any-hit shadow query with alpha-aware early exit. */
  occluded(origin, dir, maxT) {
    if (!this.nodes.length) return false;
    const inv = V(1 / (dir.x || 1e-12), 1 / (dir.y || 1e-12), 1 / (dir.z || 1e-12));
    const stack = [0];
    while (stack.length) {
      const node = this.nodes[stack.pop()];
      if (BVH.intersectBounds(origin, inv, node.min, node.max, maxT) === Infinity) continue;
      if (node.count > 0) {
        for (let k = node.start; k < node.start + node.count; k++) {
          const tri = this.triangles[this.ordered[k]];
          if (tri.material.transmission > 0.99) continue;
          if (BVH.intersectTriangle(origin, dir, tri, maxT)) return true;
        }
      } else stack.push(node.left, node.right);
    }
    return false;
  }
}
