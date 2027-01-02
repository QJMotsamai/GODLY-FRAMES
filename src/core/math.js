/** Linear algebra, noise fields, and color science for CPU-first rendering. */
export const PI = Math.PI, TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const saturate = (x) => clamp(x, 0, 1);
export const mix = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = saturate((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const smootherstep = (a, b, x) => { const t = saturate((x - a) / (b - a)); return t * t * t * (t * (6 * t - 15) + 10); };
export const lerp = mix;
export const deg = (d) => d * PI / 180;
export const sign = (x) => x < 0 ? -1 : 1;

export class Vec2 {
  constructor(x = 0, y = 0) { this.x = x; this.y = y; }
  add(v) { return new Vec2(this.x + v.x, this.y + v.y); }
  sub(v) { return new Vec2(this.x - v.x, this.y - v.y); }
  scale(s) { return new Vec2(this.x * s, this.y * s); }
  dot(v) { return this.x * v.x + this.y * v.y; }
  len() { return Math.hypot(this.x, this.y); }
  norm() { const l = this.len() || 1; return new Vec2(this.x / l, this.y / l); }
  lerp(v, t) { return new Vec2(mix(this.x, v.x, t), mix(this.y, v.y, t)); }
  clone() { return new Vec2(this.x, this.y); }
}

export class Vec3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  static from(a) { return a instanceof Vec3 ? a.clone() : new Vec3(a[0], a[1], a[2]); }
  add(v) { return new Vec3(this.x + v.x, this.y + v.y, this.z + v.z); }
  sub(v) { return new Vec3(this.x - v.x, this.y - v.y, this.z - v.z); }
  mul(v) { return new Vec3(this.x * v.x, this.y * v.y, this.z * v.z); }
  scale(s) { return new Vec3(this.x * s, this.y * s, this.z * s); }
  addScaled(v, s) { return new Vec3(this.x + v.x * s, this.y + v.y * s, this.z + v.z * s); }
  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  cross(v) { return new Vec3(this.y * v.z - this.z * v.y, this.z * v.x - this.x * v.z, this.x * v.y - this.y * v.x); }
  len2() { return this.x * this.x + this.y * this.y + this.z * this.z; }
  len() { return Math.sqrt(this.len2()); }
  norm() { const l = this.len() || 1; return new Vec3(this.x / l, this.y / l, this.z / l); }
  neg() { return new Vec3(-this.x, -this.y, -this.z); }
  lerp(v, t) { return new Vec3(mix(this.x, v.x, t), mix(this.y, v.y, t), mix(this.z, v.z, t)); }
  clone() { return new Vec3(this.x, this.y, this.z); }
  toArray() { return [this.x, this.y, this.z]; }
  toString() { return `(${this.x.toFixed(3)}, ${this.y.toFixed(3)}, ${this.z.toFixed(3)})`; }
}
export const V3 = (x, y, z) => new Vec3(x, y, z);
export const V = (x, y, z) => new Vec3(x, y, z);

export class Mat4 {
  constructor(m = null) {
    this.m = m ? Float64Array.from(m) : new Float64Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
  }
  static identity() { return new Mat4(); }
  static translation(x, y, z) { return new Mat4([1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1]); }
  static scale(x, y = x, z = x) { return new Mat4([x,0,0,0, 0,y,0,0, 0,0,z,0, 0,0,0,1]); }
  static rotX(a) { const c = Math.cos(a), s = Math.sin(a); return new Mat4([1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,0,0,1]); }
  static rotY(a) { const c = Math.cos(a), s = Math.sin(a); return new Mat4([c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1]); }
  static rotZ(a) { const c = Math.cos(a), s = Math.sin(a); return new Mat4([c,s,0,0, -s,c,0,0, 0,0,1,0, 0,0,0,1]); }
  static perspective(fovY, aspect, near, far) {
    const f = 1 / Math.tan(fovY / 2), nf = 1 / (near - far);
    return new Mat4([f/aspect,0,0,0, 0,f,0,0, 0,0,(far+near)*nf,-1, 0,0,2*far*near*nf,0]);
  }
  static lookAt(eye, target, up = V(0,1,0)) {
    const z = eye.sub(target).norm();
    const x = up.cross(z).norm();
    const y = z.cross(x).norm();
    return new Mat4([
      x.x, y.x, z.x, 0,
      x.y, y.y, z.y, 0,
      x.z, y.z, z.z, 0,
      -x.dot(eye), -y.dot(eye), -z.dot(eye), 1,
    ]);
  }
  mul(o) {
    const a = this.m, b = o.m, r = new Float64Array(16);
    for (let c = 0; c < 4; c++) for (let row = 0; row < 4; row++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + row] * b[c * 4 + k];
      r[c * 4 + row] = s;
    }
    return new Mat4(r);
  }
  applyPoint(p) {
    const m = this.m;
    return V(m[0]*p.x + m[4]*p.y + m[8]*p.z + m[12],
             m[1]*p.x + m[5]*p.y + m[9]*p.z + m[13],
             m[2]*p.x + m[6]*p.y + m[10]*p.z + m[14]);
  }
  applyDir(p) {
    const m = this.m;
    return V(m[0]*p.x + m[4]*p.y + m[8]*p.z,
             m[1]*p.x + m[5]*p.y + m[9]*p.z,
             m[2]*p.x + m[6]*p.y + m[10]*p.z);
  }
  static fromQuat(q) {
    const { x, y, z, w } = q.norm();
    const x2 = x+x, y2 = y+y, z2 = z+z;
    const xx = x*x2, xy = x*y2, xz = x*z2;
    const yy = y*y2, yz = y*z2, zz = z*z2;
    const wx = w*x2, wy = w*y2, wz = w*z2;
    return new Mat4([1-(yy+zz), xy+wz, xz-wy, 0,
                     xy-wz, 1-(xx+zz), yz+wx, 0,
                     xz+wy, yz-wx, 1-(xx+yy), 0,
                     0, 0, 0, 1]);
  }
  inverse() {
    // Gauss-Jordan inverse for the small, column-major 4x4 matrix.
    const a = Array.from({ length: 4 }, (_, r) => Array.from({ length: 8 }, (_, c) => {
      if (c < 4) return this.m[c * 4 + r];
      return c === 4 + r ? 1 : 0;
    }));
    for (let c = 0; c < 4; c++) {
      let pivot = c;
      for (let r = c + 1; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[pivot][c])) pivot = r;
      [a[c], a[pivot]] = [a[pivot], a[c]];
      const d = a[c][c] || 1e-12;
      for (let k = 0; k < 8; k++) a[c][k] /= d;
      for (let r = 0; r < 4; r++) if (r !== c) {
        const f = a[r][c];
        for (let k = 0; k < 8; k++) a[r][k] -= f * a[c][k];
      }
    }
    const out = new Float64Array(16);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) out[c * 4 + r] = a[r][c + 4];
    return new Mat4(out);
  }
}

export class Quat {
  constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
  static fromAxisAngle(axis, angle) {
    const a = axis.norm(), h = angle / 2, s = Math.sin(h);
    return new Quat(a.x * s, a.y * s, a.z * s, Math.cos(h));
  }
  static fromEuler(x, y, z) {
    return Quat.fromAxisAngle(V(0,1,0), y).mul(Quat.fromAxisAngle(V(1,0,0), x)).mul(Quat.fromAxisAngle(V(0,0,1), z));
  }
  mul(q) {
    return new Quat(
      this.w*q.x + this.x*q.w + this.y*q.z - this.z*q.y,
      this.w*q.y - this.x*q.z + this.y*q.w + this.z*q.x,
      this.w*q.z + this.x*q.y - this.y*q.x + this.z*q.w,
      this.w*q.w - this.x*q.x - this.y*q.y - this.z*q.z
    );
  }
  slerp(q, t) {
    let d = this.x*q.x + this.y*q.y + this.z*q.z + this.w*q.w;
    let b = q;
    if (d < 0) { d = -d; b = new Quat(-q.x, -q.y, -q.z, -q.w); }
    if (d > 0.9995) return new Quat(mix(this.x,b.x,t), mix(this.y,b.y,t), mix(this.z,b.z,t), mix(this.w,b.w,t)).norm();
    const th = Math.acos(clamp(d, -1, 1)), s = Math.sin(th);
    const a = Math.sin((1 - t) * th) / s, c = Math.sin(t * th) / s;
    return new Quat(a*this.x + c*b.x, a*this.y + c*b.y, a*this.z + c*b.z, a*this.w + c*b.w);
  }
  norm() { const l = Math.hypot(this.x, this.y, this.z, this.w) || 1; return new Quat(this.x/l, this.y/l, this.z/l, this.w/l); }
  rotate(v) {
    const u = V(this.x, this.y, this.z), s = this.w;
    return u.cross(u.cross(v).addScaled(v, s)).scale(2).add(v);
  }
}

/* ---------------------------- Noise fields ---------------------------- */
function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
function grad3(hash, x, y, z) {
  const h = hash & 15;
  const u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return ((h & 1) ? -u : u) + ((h & 2) ? -v : v);
}
const PERM = new Uint8Array(512);
(function initPerm() {
  let s = 0x12345678;
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1), t = p[i]; p[i] = p[j]; p[j] = t;
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
})();

export function perlin3(x, y, z) {
  const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
  x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
  const u = fade(x), v = fade(y), w = fade(z);
  const A = PERM[X]+Y, AA = PERM[A]+Z, AB = PERM[A+1]+Z;
  const B = PERM[X+1]+Y, BA = PERM[B]+Z, BB = PERM[B+1]+Z;
  return mix(
    mix(mix(grad3(PERM[AA],x,y,z), grad3(PERM[BA],x-1,y,z), u),
        mix(grad3(PERM[AB],x,y-1,z), grad3(PERM[BB],x-1,y-1,z), u), v),
    mix(mix(grad3(PERM[AA+1],x,y,z-1), grad3(PERM[BA+1],x-1,y,z-1), u),
        mix(grad3(PERM[AB+1],x,y-1,z-1), grad3(PERM[BB+1],x-1,y-1,z-1), u), v), w);
}

export function fbm3(x, y, z, octaves = 5, lacunarity = 2, gain = 0.5) {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * perlin3(x * freq, y * freq, z * freq);
    norm += amp; freq *= lacunarity; amp *= gain;
  }
  return sum / norm;
}

export function ridged3(x, y, z, octaves = 5) {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(perlin3(x * freq, y * freq, z * freq));
    sum += amp * n * n; norm += amp; freq *= 2; amp *= 0.5;
  }
  return sum / norm;
}

export function worley3(x, y, z, jitter = 1) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let d1 = 1e9, d2 = 1e9;
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const cx = ix + dx, cy = iy + dy, cz = iz + dz;
    const h = PERM[(PERM[(PERM[cx & 255] + (cy & 255)) & 255] + (cz & 255)) & 255];
    const h2 = PERM[(h + 73) & 255], h3 = PERM[(h2 + 151) & 255];
    const px = cx + 0.5 + (h / 255 - 0.5) * jitter;
    const py = cy + 0.5 + (h2 / 255 - 0.5) * jitter;
    const pz = cz + 0.5 + (h3 / 255 - 0.5) * jitter;
    const d = (x-px)**2 + (y-py)**2 + (z-pz)**2;
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return [Math.sqrt(d1), Math.sqrt(d2) - Math.sqrt(d1)];
}

/** Divergence-free curl of a Perlin vector potential. */
export function curl3(x, y, z, eps = 0.001) {
  const p = (a, b, c) => fbm3(a, b, c, 3);
  const dx = (p(x, y + eps, z) - p(x, y - eps, z)) / (2 * eps) - (p(x, y, z + eps) - p(x, y, z - eps)) / (2 * eps);
  const dy = (p(x, y, z + eps) - p(x, y, z - eps)) / (2 * eps) - (p(x + eps, y, z) - p(x - eps, y, z)) / (2 * eps);
  const dz = (p(x + eps, y, z) - p(x - eps, y, z)) / (2 * eps) - (p(x, y + eps, z) - p(x, y - eps, z)) / (2 * eps);
  return V(dy, dz, dx);
}

/* ---------------------------- Color science ---------------------------- */
export function srgbToLinear(c) { return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
export function linearToSrgb(c) { return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055; }
export function acesFilmic(x) {
  const a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return saturate((x * (a * x + b)) / (x * (c * x + d) + e));
}
/**
 * AgX (Troy Sobotka) tone mapping, compact polynomial fit.
 *
 * Scene-linear Rec.709 in, display-linear Rec.709 out. The signal is inset
 * towards a working gamut, log2-encoded over ~10.5 stops, pushed through the
 * sigmoidal contrast curve, then outset again. Blacks stay black and
 * highlights roll off without the hue skew of a per-channel curve.
 */
const AGX_INSET = [
  0.842479062253094, 0.0784335999999992, 0.0792237451477643,
  0.0423282422610123, 0.878468636469772, 0.0791661274605434,
  0.0423756549057051, 0.0784336, 0.879142973793104,
];
const AGX_OUTSET = [
  1.19687900512017, -0.0980208811401368, -0.0990297440797205,
  -0.0528968517574562, 1.15190312990417, -0.0989611768448433,
  -0.0529716355144438, -0.0980434501171241, 1.15107367264116,
];
const AGX_MIN_EV = -8.47393, AGX_MAX_EV = 2.026069;
function agxContrast(x) {
  const x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x
    + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
export function agxRGB(r, g, b) {
  const ir = AGX_INSET[0] * r + AGX_INSET[1] * g + AGX_INSET[2] * b;
  const ig = AGX_INSET[3] * r + AGX_INSET[4] * g + AGX_INSET[5] * b;
  const ib = AGX_INSET[6] * r + AGX_INSET[7] * g + AGX_INSET[8] * b;
  const curve = (x) => {
    const v = Math.log2(Math.max(x, 1e-6));
    return agxContrast(clamp((v - AGX_MIN_EV) / (AGX_MAX_EV - AGX_MIN_EV), 0, 1));
  };
  const or = curve(ir), og = curve(ig), ob = curve(ib);
  const rr = AGX_OUTSET[0] * or + AGX_OUTSET[1] * og + AGX_OUTSET[2] * ob;
  const rg = AGX_OUTSET[3] * or + AGX_OUTSET[4] * og + AGX_OUTSET[5] * ob;
  const rb = AGX_OUTSET[6] * or + AGX_OUTSET[7] * og + AGX_OUTSET[8] * ob;
  // The curve output is display-referred (sRGB-encoded); linearize it so the
  // composer's sRGB OETF round-trips to the intended display value.
  return [srgbToLinear(saturate(rr)), srgbToLinear(saturate(rg)), srgbToLinear(saturate(rb))];
}
/** Scalar AgX for grayscale buffers and tests. */
export function agxApprox(x) {
  const [r, g, b] = agxRGB(x, x, x);
  return (r + g + b) / 3;
}
/* ---------------------------- Microfacet BRDF ---------------------------- */
/** Schlick Fresnel from a scalar F0 (per-channel F0 is applied by the caller). */
export function fresnelSchlick(cosTheta, f0) {
  const m = saturate(1 - cosTheta);
  return f0 + (1 - f0) * m * m * m * m * m;
}
/** GGX normal distribution evaluated at cos(theta_h). */
export function ggxDwh(cosThetaH, alpha) {
  const a2 = alpha * alpha;
  const d = cosThetaH * cosThetaH * (a2 - 1) + 1;
  return a2 / (PI * d * d);
}
export function ggxLambda(cosTheta, alpha) {
  const a2 = alpha * alpha;
  const tan2 = (1 - cosTheta * cosTheta) / Math.max(cosTheta * cosTheta, 1e-6);
  return 0.5 * (-1 + Math.sqrt(1 + a2 * tan2));
}
export function ggxG1(cosTheta, alpha) { return 1 / (1 + ggxLambda(cosTheta, alpha)); }

export function illuminantEToSrgb(r, g, b) {
  const X = 0.41847*r - 0.15866*g - 0.082835*b;
  const Y = 0.21118*r + 0.68047*g + 0.10726*b;
  const Z = 0.00928*r - 0.00319*g + 1.28536*b;
  return [3.2406*X - 1.5372*Y - 0.4986*Z, -0.9689*X + 1.8758*Y + 0.0415*Z, 0.0557*X - 0.2040*Y + 1.0570*Z];
}
