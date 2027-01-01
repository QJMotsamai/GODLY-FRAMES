/** Skeleton, joints, skin weights, rigging and procedural character meshes. */
import { V, Vec3, Mat4, Quat, clamp, mix, saturate } from '../core/math.js';
import { Geometry, Mesh, Material, sphereGeometry, capsuleGeometry } from '../core/scene.js';
import { createSkinMaterial, createSkinProfile, irisWithPupil } from './skin.js';

export class Joint {
  constructor(name, position, options = {}) {
    this.name = name;
    this.position = position instanceof Vec3 ? position : V(...position);
    this.rotation = options.rotation || new Quat();
    this.limits = options.limits || null;
    this.children = [];
  }
}

export class Bone {
  constructor(name, head, tail, options = {}, extraOptions = {}) {
    // Accept both new Bone(..., { parent, radius }) and the convenient
    // new Bone(..., parentBone, { radius }) form used by the procedural rig.
    if (options === null || options instanceof Bone) options = { ...extraOptions, parent: options };
    this.name = name;
    this.head = head instanceof Vec3 ? head : V(...head);
    this.tail = tail instanceof Vec3 ? tail : V(...tail);
    this.parent = options.parent || null;
    this.rotation = options.rotation || new Quat();
    this.joint = options.joint || null;
    this.radius = options.radius ?? 0.035;
    this.localRest = this.parent ? Mat4.translation(...this.head.sub(this.parent.head).toArray()) : Mat4.translation(...this.head.toArray());
    this.restWorld = null;
  }
  get length() { return this.head.distanceTo ? this.head.distanceTo(this.tail) : this.head.sub(this.tail).len(); }
  localPose() { return this.localRest.mul(Mat4.fromQuat(this.rotation)); }
}

export class Skeleton {
  constructor(bones = [], joints = []) {
    this.bones = bones;
    this.joints = joints;
    this.byName = new Map(bones.map(b => [b.name, b]));
    this.updateRest();
  }
  addBone(bone) { this.bones.push(bone); this.byName.set(bone.name, bone); this.updateRest(); return bone; }
  addJoint(joint) { this.joints.push(joint); return joint; }
  updateRest() {
    const visiting = new Set();
    const compute = (bone) => {
      if (bone.restWorld && !visiting.has(bone.name)) return bone.restWorld;
      visiting.add(bone.name);
      bone.restWorld = bone.parent ? compute(bone.parent).mul(bone.localRest) : bone.localRest;
      visiting.delete(bone.name);
      return bone.restWorld;
    };
    for (const b of this.bones) compute(b);
  }
  poseMatrices() {
    const cache = new Map(), active = new Set();
    const compute = (bone) => {
      if (cache.has(bone.name)) return cache.get(bone.name);
      if (active.has(bone.name)) throw new Error(`Cyclic skeleton at ${bone.name}`);
      active.add(bone.name);
      const local = bone.localPose();
      const world = bone.parent ? compute(bone.parent).mul(local) : local;
      active.delete(bone.name);
      cache.set(bone.name, world);
      return world;
    };
    for (const b of this.bones) compute(b);
    return cache;
  }
  resetPose() { for (const b of this.bones) b.rotation = new Quat(); return this; }
  setRotation(name, quaternion) {
    const b = this.byName.get(name);
    if (!b) throw new Error(`Unknown bone: ${name}`);
    b.rotation = quaternion instanceof Quat ? quaternion : new Quat(...quaternion);
    return this;
  }
}

function distanceToSegment(p, a, b) {
  const ab = b.sub(a), denom = ab.len2() || 1e-9;
  const t = clamp(p.sub(a).dot(ab) / denom, 0, 1);
  return p.sub(a.addScaled(ab, t)).len();
}

/** Distance-to-bone skin weights with at most four influences per vertex. */
export function computeSkinWeights(geometry, skeleton, options = {}) {
  const maxInfluences = options.maxInfluences || 4;
  const falloff = options.falloff || 0.12;
  const weights = [];
  for (let i = 0; i < geometry.positions.length; i += 3) {
    const p = V(geometry.positions[i], geometry.positions[i+1], geometry.positions[i+2]);
    const candidates = skeleton.bones.map(bone => ({
      name: bone.name,
      d: distanceToSegment(p, bone.head, bone.tail),
    })).sort((a, b) => a.d - b.d).slice(0, maxInfluences);
    let total = 0;
    const w = candidates.map(c => {
      const value = 1 / Math.max(c.d * c.d, falloff * falloff);
      total += value;
      return { name: c.name, weight: value };
    });
    weights.push(total ? w.map(x => ({ name: x.name, weight: x.weight / total })) : [{ name: skeleton.bones[0]?.name, weight: 1 }]);
  }
  return weights;
}

export class SkinBinding {
  constructor(mesh, skeleton, weights = null) {
    this.mesh = mesh;
    this.skeleton = skeleton;
    this.weights = weights || computeSkinWeights(mesh.geometry, skeleton);
  }
  skin(poseMatrices = null) {
    const matrices = poseMatrices || this.skeleton.poseMatrices();
    const inverseRest = new Map();
    for (const bone of this.skeleton.bones) inverseRest.set(bone.name, bone.restWorld.inverse());
    const skinMatrix = (name) => {
      const world = matrices.get(name) || this.skeleton.byName.get(name)?.restWorld;
      const inv = inverseRest.get(name);
      return world && inv ? world.mul(inv) : Mat4.identity();
    };
    const cache = new Map(this.skeleton.bones.map(b => [b.name, skinMatrix(b.name)]));
    const positions = new Float64Array(this.mesh.geometry.positions.length);
    const normals = new Float64Array(this.mesh.geometry.normals.length);
    for (let i = 0; i < positions.length; i += 3) {
      const p = V(this.mesh.geometry.positions[i], this.mesh.geometry.positions[i+1], this.mesh.geometry.positions[i+2]);
      const n = V(this.mesh.geometry.normals[i], this.mesh.geometry.normals[i+1], this.mesh.geometry.normals[i+2]);
      let out = V(0, 0, 0), outN = V(0, 0, 0), total = 0;
      for (const influence of this.weights[i / 3] || []) {
        const m = cache.get(influence.name) || Mat4.identity();
        out = out.addScaled(m.applyPoint(p), influence.weight);
        outN = outN.addScaled(m.applyDir(n), influence.weight);
        total += influence.weight;
      }
      if (total > 0) { out = out.scale(1 / total); outN = outN.scale(1 / total); }
      positions[i] = out.x; positions[i+1] = out.y; positions[i+2] = out.z;
      const nn = outN.norm(); normals[i] = nn.x; normals[i+1] = nn.y; normals[i+2] = nn.z;
    }
    return new Geometry(positions, this.mesh.geometry.indices, this.mesh.geometry.uvs, normals);
  }
}

export function buildHumanoid(options = {}) {
  const scale = options.scale ?? 1;
  const p = (x, y, z) => V(x * scale, y * scale, z * scale);
  const joints = [
    new Joint('root', p(0, 0, 0)), new Joint('pelvis', p(0, 1.0, 0)),
    new Joint('spine', p(0, 1.25, 0)), new Joint('neck', p(0, 1.65, 0)), new Joint('head', p(0, 1.82, 0)),
    new Joint('leftShoulder', p(-0.22, 1.58, 0)), new Joint('leftElbow', p(-0.48, 1.25, 0)), new Joint('leftWrist', p(-0.62, 0.94, 0)),
    new Joint('rightShoulder', p(0.22, 1.58, 0)), new Joint('rightElbow', p(0.48, 1.25, 0)), new Joint('rightWrist', p(0.62, 0.94, 0)),
    new Joint('leftHip', p(-0.13, 0.95, 0)), new Joint('leftKnee', p(-0.15, 0.52, 0)), new Joint('leftAnkle', p(-0.15, 0.08, 0)),
    new Joint('rightHip', p(0.13, 0.95, 0)), new Joint('rightKnee', p(0.15, 0.52, 0)), new Joint('rightAnkle', p(0.15, 0.08, 0)),
  ];
  const j = Object.fromEntries(joints.map(x => [x.name, x.position]));
  // Explicit parent references keep the hierarchy readable and deterministic.
  const bones = [new Bone('root', p(0, 0, 0), p(0, 0.2, 0), null, { radius: 0.02 })];
  const add = (name, a, b, parentName = null, radius = 0.04) => {
    const parent = parentName ? bones.find(x => x.name === parentName) : null;
    const bone = new Bone(name, j[a] || a, j[b] || b, parent, { radius });
    bones.push(bone); return bone;
  };
  add('pelvis', 'pelvis', 'spine', 'root', 0.09);
  add('spine', 'spine', 'neck', 'pelvis', 0.075);
  add('neck', 'neck', 'head', 'spine', 0.055);
  add('head', 'head', p(0, 2.02, 0), 'neck', 0.11);
  add('leftUpperArm', 'leftShoulder', 'leftElbow', 'spine', 0.045);
  add('leftForearm', 'leftElbow', 'leftWrist', 'leftUpperArm', 0.035);
  add('rightUpperArm', 'rightShoulder', 'rightElbow', 'spine', 0.045);
  add('rightForearm', 'rightElbow', 'rightWrist', 'rightUpperArm', 0.035);
  add('leftThigh', 'leftHip', 'leftKnee', 'pelvis', 0.065);
  add('leftShin', 'leftKnee', 'leftAnkle', 'leftThigh', 0.05);
  add('rightThigh', 'rightHip', 'rightKnee', 'pelvis', 0.065);
  add('rightShin', 'rightKnee', 'rightAnkle', 'rightThigh', 0.05);
  const skeleton = new Skeleton(bones, joints);
  const profile = createSkinProfile(options.skin || {});
  const skinMaterial = options.surfaceOnly ? new Material({ name: 'surface-only-skin', albedo: profile.baseAlbedo, roughness: 0.5 }) : createSkinMaterial(options.skin || {});
  const meshes = [];
  const addPart = (name, a, b, r1, r2, boneName) => {
    const geometry = capsuleGeometry(j[a] || a, j[b] || b, r1 * scale, r2 * scale, 12, 5);
    const mesh = new Mesh(geometry, skinMaterial, { name, bones: [boneName] });
    meshes.push(mesh); return mesh;
  };
  addPart('torso', 'pelvis', 'neck', 0.14, 0.11, 'spine');
  addPart('neck', 'neck', 'head', 0.055, 0.06, 'neck');
  addPart('leftUpperArm', 'leftShoulder', 'leftElbow', 0.05, 0.04, 'leftUpperArm');
  addPart('leftForearm', 'leftElbow', 'leftWrist', 0.04, 0.03, 'leftForearm');
  addPart('rightUpperArm', 'rightShoulder', 'rightElbow', 0.05, 0.04, 'rightUpperArm');
  addPart('rightForearm', 'rightElbow', 'rightWrist', 0.04, 0.03, 'rightForearm');
  addPart('leftThigh', 'leftHip', 'leftKnee', 0.075, 0.06, 'leftThigh');
  addPart('leftShin', 'leftKnee', 'leftAnkle', 0.06, 0.045, 'leftShin');
  addPart('rightThigh', 'rightHip', 'rightKnee', 0.075, 0.06, 'rightThigh');
  addPart('rightShin', 'rightKnee', 'rightAnkle', 0.06, 0.045, 'rightShin');
  const headGeometry = sphereGeometry(0.14 * scale, 20, 28, p(0, 1.86, 0), V(0.9, 1.1, 0.92));
  const head = new Mesh(headGeometry, skinMaterial, { name: 'head', bones: ['head'] });
  meshes.push(head);
  const bindings = meshes.map(mesh => new SkinBinding(mesh, skeleton));
  const skeletonMeshes = [];
  if (options.showSkeleton) {
    const boneMaterial = new Material({ name: 'bone', albedo: [0.72, 0.66, 0.51], roughness: 0.55 });
    for (const b of bones.filter(x => x.name !== 'root')) {
      skeletonMeshes.push(new Mesh(capsuleGeometry(b.head, b.tail, b.radius * 0.45 * scale, b.radius * 0.35 * scale, 8, 2), boneMaterial, { name: `bone-${b.name}` }));
    }
    const jointMaterial = new Material({ name: 'joint', albedo: [0.8, 0.72, 0.58], roughness: 0.4 });
    for (const joint of joints) skeletonMeshes.push(new Mesh(sphereGeometry(0.035 * scale, 10, 14, joint.position), jointMaterial, { name: `joint-${joint.name}` }));
  }
  return { skeleton, joints, bones, meshes, bindings, skeletonMeshes, profile, skinMaterial };
}

export function poseCharacter(character, pose = {}) {
  for (const [name, rotation] of Object.entries(pose)) {
    if (rotation instanceof Quat) character.skeleton.setRotation(name, rotation);
    else if (Array.isArray(rotation)) character.skeleton.setRotation(name, Quat.fromEuler(...rotation));
  }
  const matrices = character.skeleton.poseMatrices();
  return character.bindings.map(binding => {
    const geometry = binding.skin(matrices);
    return new Mesh(geometry, binding.mesh.material, { name: binding.mesh.name, clip: binding.mesh.clip });
  });
}

export function proceduralGait(character, phase, options = {}) {
  const amount = options.amount ?? 0.45;
  const a = phase * Math.PI * 2;
  const pose = {
    leftThigh: Quat.fromAxisAngle(V(1, 0, 0), Math.sin(a) * amount),
    rightThigh: Quat.fromAxisAngle(V(1, 0, 0), -Math.sin(a) * amount),
    leftShin: Quat.fromAxisAngle(V(1, 0, 0), Math.max(0, -Math.sin(a)) * amount * 0.8),
    rightShin: Quat.fromAxisAngle(V(1, 0, 0), Math.max(0, Math.sin(a)) * amount * 0.8),
    leftUpperArm: Quat.fromAxisAngle(V(1, 0, 0), -Math.sin(a) * amount * 0.65),
    rightUpperArm: Quat.fromAxisAngle(V(1, 0, 0), Math.sin(a) * amount * 0.65),
  };
  return poseCharacter(character, pose);
}
