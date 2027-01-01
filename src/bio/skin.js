/**
 * Procedural human skin, pigmentation, vascular and micro-relief models.
 *
 * The optical coefficients are artist-friendly RGB approximations, not a
 * spectral medical device. Melatonin is a circadian input; it is not treated
 * as a skin pigment. Hemoglobin and melanin drive the visible colour model.
 */
import { V, clamp, saturate, mix, fbm3, ridged3, worley3, perlin3, PI, TAU } from '../core/math.js';
import { Material, Geometry, Mesh, sphereGeometry } from '../core/scene.js';
import { hashString, sampleRng } from '../core/rng.js';

export const SKIN_TONES = Object.freeze({
  fair:      { melanin: 0.08, albedo: [0.72, 0.50, 0.39] },
  light:     { melanin: 0.16, albedo: [0.62, 0.40, 0.29] },
  medium:    { melanin: 0.30, albedo: [0.48, 0.29, 0.19] },
  tan:       { melanin: 0.44, albedo: [0.36, 0.21, 0.13] },
  brown:     { melanin: 0.62, albedo: [0.25, 0.14, 0.09] },
  deep:      { melanin: 0.82, albedo: [0.13, 0.075, 0.052] },
});

export function createSkinProfile(options = {}) {
  const tone = typeof options.tone === 'string' ? (SKIN_TONES[options.tone] || SKIN_TONES.medium) : null;
  return {
    tone: options.tone || 'medium',
    melanin: clamp(options.melanin ?? tone?.melanin ?? 0.3, 0, 1),
    hemoglobin: clamp(options.hemoglobin ?? 0.45, 0, 1),
    capillaryRefill: clamp(options.capillaryRefill ?? 1, 0, 1),
    melatonin: clamp(options.melatonin ?? 0.5, 0, 1),
    hydration: clamp(options.hydration ?? 0.65, 0, 1),
    age: Math.max(0, options.age ?? 30),
    surfaceOnly: options.surfaceOnly ?? false,
    sssRadius: options.sssRadius || [1.0, 0.22, 0.10],
    veinDensity: clamp(options.veinDensity ?? 0.35, 0, 1),
    frictionRidges: options.frictionRidges ?? true,
    seed: options.seed ?? 1,
    baseAlbedo: options.albedo || tone?.albedo || [0.48, 0.29, 0.19],
    ...options,
  };
}

/** Approximate RGB absorption for oxy/deoxy hemoglobin in the visible band. */
export function hemoglobinAbsorption(oxygenation = 0.8, concentration = 1) {
  const oxy = [0.018, 0.055, 0.16];
  const deoxy = [0.055, 0.10, 0.19];
  return [0, 1, 2].map(i => (oxy[i] * oxygenation + deoxy[i] * (1 - oxygenation)) * concentration);
}

/** Circadian melatonin modulation is intentionally separate from melanin. */
export function melatoninTint(profile, timeOfDay = 18) {
  const night = saturate((Math.cos((timeOfDay - 18) / 24 * TAU) + 1) / 2);
  const amount = profile.melatonin * night * 0.035;
  return [1 - amount * 0.2, 1 - amount * 0.1, 1 + amount * 0.35];
}

export function capillaryRefillCurve(profile, secondsSincePress = 0, pressure = 1) {
  // Two-phase artist control: rapid initial refill followed by a slower recovery.
  const t = Math.max(0, secondsSincePress);
  const recovery = 1 - Math.exp(-t / Math.max(0.08, 1.4 * (1.25 - profile.capillaryRefill * 0.25)));
  const delayed = 1 - Math.exp(-t / Math.max(0.1, 3.8));
  const value = mix(recovery, delayed, clamp(pressure) * 0.35);
  return { refill: saturate(value), erythema: Math.exp(-t / 0.7) * pressure * profile.hemoglobin };
}

/** Domain-warped fingerprint ridges and valley relief. */
export function fingerprintField(u, v, seed = 1, frequency = 95) {
  const s = hashString(String(seed)) % 1000;
  const warp = fbm3(u * 5 + s, v * 5, seed * 0.013, 3) * 0.22;
  const angle = 0.35 * Math.sin(v * 8 + seed) + warp;
  const x = u * Math.cos(angle) - v * Math.sin(angle);
  const y = u * Math.sin(angle) + v * Math.cos(angle);
  const whorl = Math.hypot(x - 0.5, (y - 0.5) * 1.25);
  const ridge = Math.sin((whorl * 1.8 + x * 0.8 + warp * 4) * frequency + perlin3(u * 8, v * 8, seed) * 2);
  const fine = perlin3(u * 180, v * 180, seed * 0.01) * 0.08;
  return saturate(0.5 + ridge * 0.42 + fine);
}

export function fingerprintTexture(options = {}) {
  const profile = createSkinProfile(options);
  return (u, v, p = V(0, 0, 0)) => {
    const ridge = fingerprintField(u, v, profile.seed, options.frequency || 95);
    const pore = worley3(u * 65, v * 65, p.z * 20 + profile.seed, 0.8)[0];
    const height = ridge * 0.7 + (1 - pore) * 0.18;
    const albedoScale = 0.88 + ridge * 0.12;
    return {
      height,
      albedo: profile.baseAlbedo.map(c => c * albedoScale),
      roughness: 0.42 + (1 - ridge) * 0.18,
      normal: V((ridge - 0.5) * 0.12, (perlin3(u * 100, v * 100, 2) ) * 0.08, 1).norm(),
    };
  };
}

/** Branch-like vascular map sampled in UV or object space. */
export function veinMapping(density = 0.35, seed = 1) {
  const branches = [
    { a: 0.08, b: 0.92, slope: 0.28, phase: 0.2 },
    { a: 0.18, b: 0.84, slope: -0.38, phase: 1.7 },
    { a: 0.05, b: 0.72, slope: 0.72, phase: 3.1 },
    { a: 0.32, b: 0.98, slope: -0.12, phase: 4.4 },
  ];
  return (u, v, p = V(0, 0, 0)) => {
    let mask = 0;
    for (let i = 0; i < branches.length; i++) {
      const b = branches[i];
      const center = b.a + (v - 0.5) * b.slope + Math.sin(v * 9 + b.phase + seed) * 0.025;
      const d = Math.abs(u - center);
      const width = 0.006 + 0.009 * (0.5 + 0.5 * Math.sin(v * 17 + i));
      mask = Math.max(mask, saturate(1 - d / width));
      const branch = Math.abs(u - (center + (v - b.a) * (i % 2 ? 0.22 : -0.18)));
      mask = Math.max(mask, saturate(1 - branch / (width * 0.55)) * 0.45);
    }
    const noise = fbm3(u * 18 + seed, v * 18, p.z * 4, 3) * 0.12;
    return saturate(mask * density + noise * density);
  };
}

export function createSkinMaterial(options = {}) {
  const profile = createSkinProfile(options);
  const veins = veinMapping(profile.veinDensity, profile.seed);
  const normalMap = (u, v, p) => {
    const e = 0.002;
    const h = (x, y) => {
      const pore = worley3(x * 90, y * 90, p.z * 30 + profile.seed, 0.75)[0];
      const ridge = profile.frictionRidges ? fingerprintField(x, y, profile.seed, 80) : 0.5;
      return (1 - pore) * 0.16 + ridge * 0.12 + fbm3(x * 25, y * 25, p.z * 10, 3) * 0.035;
    };
    const dx = (h(u + e, v) - h(u - e, v)) / (2 * e);
    const dy = (h(u, v + e) - h(u, v - e)) / (2 * e);
    return V(-dx * 0.0015, -dy * 0.0015, 1).norm();
  };
  const texture = (u, v, p = V(0, 0, 0)) => {
    const micro = fbm3(u * 32 + profile.seed, v * 32, p.z * 16, 4);
    const pore = worley3(u * 75, v * 75, p.z * 20 + profile.seed, 0.8)[0];
    const vein = veins(u, v, p);
    const refill = profile.capillaryRefill;
    const melanin = profile.melanin;
    const base = profile.baseAlbedo;
    const pigment = 1 - melanin * 0.52;
    const albedo = base.map((c, k) => {
      const vascular = vein * (k === 2 ? 0.20 : k === 1 ? 0.08 : -0.025);
      const red = refill * profile.hemoglobin * 0.10;
      return clamp(c * pigment + micro * 0.018 + vascular + red * (k === 0 ? 1 : k === 1 ? 0.25 : 0.1), 0.005, 1);
    });
    return {
      albedo,
      roughness: clamp(0.48 + (1 - profile.hydration) * 0.25 + micro * 0.06 + (1 - pore) * 0.05, 0.05, 1),
      height: (1 - pore) * 0.2 + micro * 0.08,
      sss: profile.surfaceOnly ? 0 : profile.sssWeight ?? (profile.surfaceOnly ? 0 : 0.32),
      normal: normalMap(u, v, p),
    };
  };
  return new Material({
    name: 'procedural-skin',
    albedo: profile.baseAlbedo,
    roughness: 0.48,
    ior: 1.4,
    sssRadius: profile.sssRadius,
    sssWeight: profile.surfaceOnly ? 0 : 0.32,
    absorption: hemoglobinAbsorption(0.75, 0.3 + profile.hemoglobin * 0.4),
    texture,
    normalMap,
    bumpScale: 0.018,
    doubleSided: false,
    skinProfile: profile,
  });
}

/** Procedural iris with radial fibers, collarette, pupil and limbal ring. */
export function proceduralIris(options = {}) {
  const seed = options.seed ?? 7;
  const radius = options.radius ?? 0.115;
  const color = options.color || [0.12, 0.28, 0.24];
  const geometry = sphereGeometry(radius, 20, 48, V(0, 0, 0), V(1, 1, 0.16));
  const texture = (u, v) => {
    const x = (u - 0.5) * 2, y = (v - 0.5) * 2;
    const r = Math.hypot(x, y), a = Math.atan2(y, x);
    const fiber = perlin3(Math.cos(a) * 18 + seed, Math.sin(a) * 18, r * 28) * 0.5 + 0.5;
    const radial = perlin3(r * 35, a * 3, seed) * 0.5 + 0.5;
    const pupil = saturate((r - 0.28) / 0.08);
    const limbal = saturate((r - 0.78) / 0.2);
    const collarette = Math.exp(-(((r - 0.48) / 0.08) ** 2));
    const shade = (0.55 + fiber * 0.35 + radial * 0.15) * pupil * (1 - limbal * 0.65) + collarette * 0.12;
    return { albedo: color.map(c => clamp(c * shade + fiber * 0.025, 0, 1)), roughness: 0.28, height: fiber * 0.1 };
  };
  const material = new Material({ name: 'procedural-iris', albedo: color, roughness: 0.28, ior: 1.376, transmission: 0.08, texture });
  return { geometry, material, mesh: new Mesh(geometry, material, { name: 'iris' }) };
}

export function irisWithPupil(options = {}) {
  const iris = proceduralIris(options);
  const pupilGeometry = sphereGeometry((options.radius ?? 0.115) * 0.28, 12, 24, V(0, 0, 0.018), V(1, 1, 0.08));
  const pupilMaterial = new Material({ name: 'pupil', albedo: [0.002, 0.002, 0.002], roughness: 0.2 });
  return { ...iris, pupil: new Mesh(pupilGeometry, pupilMaterial, { name: 'pupil' }) };
}

export function skinLayerStack(profile = createSkinProfile()) {
  return [
    { name: 'stratum corneum', thickness: 0.02, role: 'friction ridges, pores, barrier' },
    { name: 'epidermis', thickness: 0.08, role: 'melanin and basal pigmentation' },
    { name: 'dermis', thickness: 0.7, role: 'collagen, veins, hemoglobin, SSS' },
    { name: 'hypodermis', thickness: 2.0, role: 'soft contact and light falloff' },
  ].map(layer => ({ ...layer, profile, melatonin: profile.melatonin }));
}
