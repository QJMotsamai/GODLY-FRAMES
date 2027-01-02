/** Scene graph, geometry primitives, materials, lights and clip metadata. */
import { V, Vec3, Mat4, clamp, mix, saturate } from './math.js';

export class Camera {
  constructor({ position = V(0, 0, 5), target = V(0, 0, 0), up = V(0, 1, 0), fov = 45, aperture = 0, focusDistance = 5, near = .01, far = 1000 } = {}) {
    this.position = position instanceof Vec3 ? position : V(...position);
    this.target = target instanceof Vec3 ? target : V(...target);
    this.up = up instanceof Vec3 ? up : V(...up);
    this.fov = fov; this.aperture = aperture; this.focusDistance = focusDistance;
    this.near = near; this.far = far;
  }
  basis() {
    const forward = this.target.sub(this.position).norm();
    const right = forward.cross(this.up).norm();
    const realUp = right.cross(forward).norm();
    return { forward, right, up: realUp };
  }
  /** Pinhole ray through normalized image coordinates (u, v in [0, 1]). */
  ray(u, v, aspect) {
    const { forward, right, up } = this.basis();
    const h = Math.tan((this.fov * Math.PI / 180) / 2);
    const dir = forward.addScaled(right, (2 * u - 1) * h * aspect).addScaled(up, (1 - 2 * v) * h).norm();
    return { origin: this.position, dir };
  }
}

/** Spectral-friendly material parameters (linear RGB). */
export class Material {
  constructor(opts = {}) {
    this.name = opts.name || 'material';
    this.albedo = opts.albedo ?? [0.8, 0.8, 0.8];
    this.emission = opts.emission ?? [0, 0, 0];
    this.metallic = opts.metallic ?? 0;
    this.roughness = opts.roughness ?? 0.5;
    this.ior = opts.ior ?? 1.5;
    this.transmission = opts.transmission ?? 0;
    this.dispersion = opts.dispersion ?? 0;      // Cauchy B coefficient
    this.sssRadius = opts.sssRadius ?? [1, 0.2, 0.1]; // RGB mean free path in world units
    this.sssWeight = opts.sssWeight ?? 0;        // subsurface scattering weight
    this.coat = opts.coat ?? 0;
    this.coatRoughness = opts.coatRoughness ?? 0.05;
    this.sheen = opts.sheen ?? 0;
    this.absorption = opts.absorption ?? [0, 0, 0]; // Beer-Lambert coefficient
    this.texture = opts.texture ?? null;         // fn(u,v,p) -> {albedo,normal,roughness,height,sss}
    this.normalMap = opts.normalMap ?? null;
    this.bumpScale = opts.bumpScale ?? 0.02;
    this.doubleSided = opts.doubleSided ?? false;
    Object.assign(this, opts);
  }
  sample(u, v, p) {
    if (!this.texture) return { albedo: this.albedo, roughness: this.roughness, normal: null };
    const t = this.texture(u, v, p);
    return {
      albedo: t.albedo ?? this.albedo,
      roughness: t.roughness ?? this.roughness,
      normal: t.normal ?? null,
      height: t.height ?? 0,
      sss: t.sss ?? this.sssWeight,
      metalness: t.metallic ?? this.metallic,
      transmission: t.transmission ?? this.transmission,
      ior: t.ior ?? this.ior,
      dispersion: t.dispersion ?? this.dispersion,
      absorption: t.absorption ?? this.absorption,
      emission: t.emission ?? this.emission,
    };
  }
}

export class Light {
  constructor(opts = {}) {
    this.type = opts.type || 'area'; // 'point' | 'area' | 'directional' | 'spot' | 'env'
    this.position = opts.position instanceof Vec3 ? opts.position : V(...(opts.position || [0, 3, 0]));
    this.color = opts.color ?? [1, 0.96, 0.9];
    this.intensity = opts.intensity ?? 10;
    this.radius = opts.radius ?? 0.5;
    this.target = opts.target instanceof Vec3 ? opts.target : V(...(opts.target || [0, 0, 0]));
    this.cone = opts.cone ?? Math.PI / 6;
    // Directional lights and spots need an explicit axis. Area/point lights
    // default their emitter plane to face the target, which keeps soft shadows
    // and disk sampling aimed where the artist pointed them.
    const position = this.position, target = this.target;
    let direction = opts.direction;
    if (direction === undefined && opts.target !== undefined) direction = target.sub(position).norm();
    this.direction = direction instanceof Vec3 ? direction : V(...(direction || [0, -1, 0]));
    this.visible = true;
    const extra = { ...opts };
    delete extra.position; delete extra.target; delete extra.direction;
    Object.assign(this, extra);
  }
  /** Orthonormal basis around the emitter axis (disk normal, right, up). */
  diskBasis() {
    const n = this.direction.norm();
    const ref = Math.abs(n.y) < .9 ? V(0, 1, 0) : V(1, 0, 0);
    const right = n.cross(ref).norm();
    const up = right.cross(n).norm();
    return { n, right, up };
  }
}

export class Mesh {
  constructor(geometry, material = new Material(), opts = {}) {
    this.geometry = geometry;
    this.material = material;
    this.name = opts.name || 'mesh';
    this.visible = opts.visible ?? true;
    this.clip = opts.clip ?? { start: 0, duration: Infinity, trackIndex: 0 };
    this.transform = opts.transform ?? Mat4.identity();
    this.bones = opts.bones ?? null;
    this.skinWeights = opts.skinWeights ?? null;
    this.bounds = geometry.computeBounds();
  }
}

/** Triangle mesh with UVs and normals; supports LBS/DQS skinning. */
export class Geometry {
  constructor(positions, indices, uvs = null, normals = null) {
    this.positions = positions instanceof Float64Array ? positions : Float64Array.from(positions);
    this.indices = indices instanceof Uint32Array ? indices : Uint32Array.from(indices);
    this.uvs = uvs ? (uvs instanceof Float64Array ? uvs : Float64Array.from(uvs)) : null;
    this.normals = normals ? (normals instanceof Float64Array ? normals : Float64Array.from(normals)) : null;
    if (!this.normals) this.computeNormals();
  }
  get vertexCount() { return this.positions.length / 3; }
  get triangleCount() { return this.indices.length / 3; }
  computeNormals() {
    const n = new Float64Array(this.positions.length);
    let degenerate = 0;
    for (let i = 0; i < this.indices.length; i += 3) {
      const a = this.indices[i]*3, b = this.indices[i+1]*3, c = this.indices[i+2]*3;
      if (a === b || b === c || a === c) { degenerate++; continue; } // zero-area index alias
      const e1 = V(this.positions[b]-this.positions[a], this.positions[b+1]-this.positions[a+1], this.positions[b+2]-this.positions[a+2]);
      const e2 = V(this.positions[c]-this.positions[a], this.positions[c+1]-this.positions[a+1], this.positions[c+2]-this.positions[a+2]);
      const fn = e1.cross(e2);
      for (const o of [a, b, c]) { n[o] += fn.x; n[o+1] += fn.y; n[o+2] += fn.z; }
    }
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i+1], n[i+2]) || 1;
      n[i] /= l; n[i+1] /= l; n[i+2] /= l;
    }
    this.normals = n;
    this.degenerateTriangles = degenerate;
    return this;
  }
  computeBounds() {
    let min = V(1e30, 1e30, 1e30), max = V(-1e30, -1e30, -1e30);
    for (let i = 0; i < this.positions.length; i += 3) {
      min = V(Math.min(min.x, this.positions[i]), Math.min(min.y, this.positions[i+1]), Math.min(min.z, this.positions[i+2]));
      max = V(Math.max(max.x, this.positions[i]), Math.max(max.y, this.positions[i+1]), Math.max(max.z, this.positions[i+2]));
    }
    return { min, max };
  }
  transformed(mat) {
    const p = new Float64Array(this.positions.length);
    const nrm = new Float64Array(this.normals.length);
    for (let i = 0; i < this.positions.length; i += 3) {
      const q = mat.applyPoint(V(this.positions[i], this.positions[i+1], this.positions[i+2]));
      p[i] = q.x; p[i+1] = q.y; p[i+2] = q.z;
      const nn = mat.applyDir(V(this.normals[i], this.normals[i+1], this.normals[i+2])).norm();
      nrm[i] = nn.x; nrm[i+1] = nn.y; nrm[i+2] = nn.z;
    }
    return new Geometry(p, this.indices, this.uvs, nrm);
  }
}

export function sphereGeometry(radius = 1, lat = 24, lon = 36, center = V(0,0,0), scale = V(1,1,1)) {
  const pos = [], uv = [], idx = [], normals = [];
  for (let y = 0; y <= lat; y++) {
    const v = y / lat, theta = v * Math.PI;
    for (let x = 0; x <= lon; x++) {
      const u = x / lon, phi = u * Math.PI * 2;
      const nx = Math.sin(theta) * Math.cos(phi) / Math.max(scale.x, 1e-6);
      const ny = Math.cos(theta) / Math.max(scale.y, 1e-6);
      const nz = Math.sin(theta) * Math.sin(phi) / Math.max(scale.z, 1e-6);
      const normal = V(nx, ny, nz).norm();
      pos.push(center.x + radius * scale.x * Math.sin(theta) * Math.cos(phi),
               center.y + radius * scale.y * Math.cos(theta),
               center.z + radius * scale.z * Math.sin(theta) * Math.sin(phi));
      normals.push(normal.x, normal.y, normal.z);
      uv.push(u, v);
    }
  }
  for (let y = 0; y < lat; y++) for (let x = 0; x < lon; x++) {
    const a = y * (lon + 1) + x, b = a + lon + 1;
    idx.push(a, a+1, b, b, a+1, b+1);
  }
  return new Geometry(pos, idx, uv, normals);
}

export function planeGeometry(width = 10, depth = 10, y = 0, subdiv = 1) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= subdiv; j++) for (let i = 0; i <= subdiv; i++) {
    const u = i / subdiv, v = j / subdiv;
    pos.push((u - .5) * width, y, (v - .5) * depth);
    uv.push(u, v);
  }
  for (let j = 0; j < subdiv; j++) for (let i = 0; i < subdiv; i++) {
    const a = j * (subdiv + 1) + i, b = a + subdiv + 1;
    idx.push(a, b, a+1, a+1, b, b+1);
  }
  return new Geometry(pos, idx, uv);
}

export function boxGeometry(w = 1, h = 1, d = 1, center = V(0,0,0)) {
  const pos = [], uv = [], idx = [];
  const faces = [
    [[-1,-1, 1],[ 1,-1, 1],[ 1, 1, 1],[-1, 1, 1]],
    [[ 1,-1,-1],[-1,-1,-1],[-1, 1,-1],[ 1, 1,-1]],
    [[-1, 1, 1],[ 1, 1, 1],[ 1, 1,-1],[-1, 1,-1]],
    [[-1,-1,-1],[ 1,-1,-1],[ 1,-1, 1],[-1,-1, 1]],
    [[ 1,-1, 1],[ 1,-1,-1],[ 1, 1,-1],[ 1, 1, 1]],
    [[-1,-1,-1],[-1,-1, 1],[-1, 1, 1],[-1, 1,-1]],
  ];
  faces.forEach((f, k) => {
    const base = k * 4;
    for (const [x, y, z] of f) {
      pos.push(center.x + x*w/2, center.y + y*h/2, center.z + z*d/2);
      uv.push((x+1)/2, (y+1)/2);
    }
    idx.push(base, base+1, base+2, base, base+2, base+3);
  });
  return new Geometry(pos, idx, uv);
}

export function capsuleGeometry(a, b, r1, r2 = r1, sides = 12, rings = 4) {
  const dir = b.sub(a), len = dir.len(), axis = dir.norm();
  const ref = Math.abs(axis.y) < .9 ? V(0,1,0) : V(1,0,0);
  const u = axis.cross(ref).norm(), v = axis.cross(u).norm();
  const pos = [], uv = [], idx = [], normals = [];
  rings = Math.max(2, rings | 0);
  const ringCount = rings * 3 + 1;
  for (let j = 0; j < ringCount; j++) {
    let center, rad, normalAxis = 0, normalRadial = 1;
    if (j <= rings) {
      const theta = -Math.PI / 2 + (j / rings) * (Math.PI / 2);
      center = a.addScaled(axis, r1 * Math.sin(theta));
      rad = r1 * Math.cos(theta);
      normalAxis = Math.sin(theta); normalRadial = Math.cos(theta);
    } else if (j <= rings * 2) {
      const t = (j - rings) / rings;
      center = a.addScaled(axis, len * t);
      rad = r1 + (r2 - r1) * t;
    } else {
      const theta = ((j - rings * 2) / rings) * (Math.PI / 2);
      center = b.addScaled(axis, r2 * Math.sin(theta));
      rad = r2 * Math.cos(theta);
      normalAxis = Math.sin(theta); normalRadial = Math.cos(theta);
    }
    for (let i = 0; i <= sides; i++) {
      const phi = (i / sides) * Math.PI * 2;
      const radial = u.scale(Math.cos(phi)).addScaled(v, Math.sin(phi));
      const p = center.addScaled(radial, rad);
      const normal = radial.scale(normalRadial).addScaled(axis, normalAxis).norm();
      pos.push(p.x, p.y, p.z); normals.push(normal.x, normal.y, normal.z); uv.push(i / sides, j / (ringCount - 1));
    }
  }
  for (let j = 0; j < ringCount - 1; j++) for (let i = 0; i < sides; i++) {
    const q = j * (sides + 1) + i, r = q + sides + 1;
    idx.push(q, q+1, r, r, q+1, r+1);
  }
  return new Geometry(pos, idx, uv, normals);
}

export class Scene {
  constructor({ camera = new Camera(), background = [0.02, 0.02, 0.03], envIntensity = 0.08 } = {}) {
    this.camera = camera; this.meshes = []; this.lights = [];
    this.background = background; this.envIntensity = envIntensity;
    this.clips = []; this.time = 0;
  }
  add(mesh) { this.meshes.push(mesh instanceof Mesh ? mesh : new Mesh(...mesh)); return this; }
  addLight(light) { this.lights.push(light instanceof Light ? light : new Light(light)); return this; }
  addClip(clip) { this.clips.push(clip); return this; }
  seek(t) {
    this.time = t;
    for (const clip of this.clips) {
      const local = t - clip.start;
      clip.active = local >= 0 && local <= clip.duration;
      clip.progress = saturate(local / (clip.duration || 1));
      if (clip.onUpdate) clip.onUpdate(clip.progress, clip);
    }
    return this;
  }
  /** Flatten all visible meshes into world-space triangles for ray tracing. */
  bake() {
    const tris = [];
    for (const mesh of this.meshes) {
      if (!mesh.visible) continue;
      if (mesh.clip && (this.time < mesh.clip.start || this.time > mesh.clip.start + mesh.clip.duration)) continue;
      const geo = mesh.geometry;
      const p = geo.positions, n = geo.normals, uv = geo.uvs;
      const M = mesh.transform;
      const worldP = new Float64Array(p.length), worldN = new Float64Array(n.length);
      for (let i = 0; i < p.length; i += 3) {
        const q = M.applyPoint(V(p[i], p[i+1], p[i+2]));
        worldP[i] = q.x; worldP[i+1] = q.y; worldP[i+2] = q.z;
        const nn = M.applyDir(V(n[i], n[i+1], n[i+2])).norm();
        worldN[i] = nn.x; worldN[i+1] = nn.y; worldN[i+2] = nn.z;
      }
      for (let i = 0; i < geo.indices.length; i += 3) {
        const a = geo.indices[i], b = geo.indices[i+1], c = geo.indices[i+2];
        if (a === b || b === c || a === c) continue; // degenerate: no area to hit or shade
        tris.push({
          v0: V(worldP[a*3], worldP[a*3+1], worldP[a*3+2]),
          v1: V(worldP[b*3], worldP[b*3+1], worldP[b*3+2]),
          v2: V(worldP[c*3], worldP[c*3+1], worldP[c*3+2]),
          n0: V(worldN[a*3], worldN[a*3+1], worldN[a*3+2]),
          n1: V(worldN[b*3], worldN[b*3+1], worldN[b*3+2]),
          n2: V(worldN[c*3], worldN[c*3+1], worldN[c*3+2]),
          uv0: uv ? [uv[a*2], uv[a*2+1]] : [0, 0],
          uv1: uv ? [uv[b*2], uv[b*2+1]] : [1, 0],
          uv2: uv ? [uv[c*2], uv[c*2+1]] : [0, 1],
          material: mesh.material,
          mesh,
        });
      }
    }
    return tris;
  }
}
