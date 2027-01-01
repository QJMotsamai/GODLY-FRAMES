/**
 * Texture study and procedural PBR channel library.
 * Channels follow common PBR conventions: albedo/basecolor, normal, roughness,
 * metalness, height/displacement, AO, emissive, subsurface, opacity, specular,
 * gloss, clearcoat, sheen, transmission, IOR, thickness, anisotropy, tangent,
 * UV, triplanar and packed ORM. Raw textures can be supplied without a GPU.
 */
import { V, clamp, saturate, mix, fbm3, perlin3, worley3, ridged3, srgbToLinear, TAU } from '../core/math.js';
import { Material } from '../core/scene.js';
import { hashString } from '../core/rng.js';

export const TEXTURE_TYPES = Object.freeze([
  'albedo', 'basecolor', 'normal', 'roughness', 'metalness', 'height', 'displacement',
  'ao', 'emissive', 'subsurface', 'opacity', 'specular', 'gloss', 'clearcoat', 'sheen',
  'transmission', 'ior', 'thickness', 'anisotropy', 'tangent', 'uv', 'triplanar',
  'orm', 'photographic', 'fingerprint', 'veins', 'iris', 'fabric', 'wood', 'water',
]);

export class Texture2D {
  constructor(data, width, height, options = {}) {
    this.data = data instanceof Float32Array ? data : Float32Array.from(data);
    this.width = width; this.height = height;
    this.channels = options.channels || (this.data.length / (width * height));
    this.wrap = options.wrap || 'repeat';
    this.colorSpace = options.colorSpace || 'linear';
    this.mipmaps = options.mipmaps || null;
  }
  fetch(x, y, channel = 0) {
    let ix = Math.floor(x), iy = Math.floor(y);
    if (this.wrap === 'repeat') { ix = ((ix % this.width) + this.width) % this.width; iy = ((iy % this.height) + this.height) % this.height; }
    else { ix = clamp(ix, 0, this.width - 1); iy = clamp(iy, 0, this.height - 1); }
    const index = (iy * this.width + ix) * this.channels + channel;
    let value = this.data[index] ?? 0;
    if (this.colorSpace === 'srgb') value = srgbToLinear(value);
    return value;
  }
  sample(u, v, channel = 0) {
    const x = u * this.width - 0.5, y = v * this.height - 0.5;
    const x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0;
    const a = this.fetch(x0, y0, channel), b = this.fetch(x0 + 1, y0, channel);
    const c = this.fetch(x0, y0 + 1, channel), d = this.fetch(x0 + 1, y0 + 1, channel);
    return mix(mix(a, b, tx), mix(c, d, tx), ty);
  }
}

function noiseChannel(type, u, v, p, options) {
  const seed = options.seed ?? 1;
  const scale = options.scale ?? 12;
  const x = u * scale + seed * 0.17, y = v * scale, z = (p?.z || 0) * scale * 0.25;
  const n = fbm3(x, y, z, options.octaves || 4) * 0.5 + 0.5;
  const fine = perlin3(u * scale * 8, v * scale * 8, seed) * 0.5 + 0.5;
  switch (type) {
    case 'albedo': case 'basecolor': case 'photographic': {
      const palette = options.palette || [[0.08, 0.1, 0.12], [0.55, 0.48, 0.38], [0.9, 0.86, 0.75]];
      const t = saturate(n * 0.8 + fine * 0.2) * (palette.length - 1);
      const i = Math.min(palette.length - 2, Math.floor(t)), f = t - i;
      return palette[i].map((c, k) => mix(c, palette[i + 1][k], f));
    }
    case 'normal': {
      const e = 0.003;
      const h = (a, b) => fbm3(a * scale, b * scale, z, 4);
      const dx = (h(u + e, v) - h(u - e, v)) / (2 * e);
      const dy = (h(u, v + e) - h(u, v - e)) / (2 * e);
      return V(-dx * (options.strength || 0.02), -dy * (options.strength || 0.02), 1).norm().toArray().map(x => x * 0.5 + 0.5);
    }
    case 'roughness': return clamp((options.roughness ?? 0.5) + n * 0.25 - 0.125, 0.02, 1);
    case 'gloss': return clamp(1 - ((options.roughness ?? 0.5) + n * 0.25 - 0.125), 0, 1);
    case 'metalness': return saturate((options.metalness ?? 0) + (n - 0.5) * 0.2);
    case 'height': case 'displacement': return saturate(n * 0.7 + fine * 0.3);
    case 'ao': return clamp(0.65 + n * 0.35, 0, 1);
    case 'emissive': return [n * n, fine * n, (1 - n) * n].map(x => x * (options.intensity || 1));
    case 'subsurface': return clamp((options.subsurface ?? 0.3) * (0.7 + n * 0.3), 0, 1);
    case 'opacity': return clamp(options.opacity ?? n, 0, 1);
    case 'specular': return clamp((options.specular ?? 0.5) + n * 0.1, 0, 1);
    case 'clearcoat': return clamp(options.clearcoat ?? n * 0.5, 0, 1);
    case 'sheen': return clamp(options.sheen ?? n * 0.4, 0, 1);
    case 'transmission': return clamp(options.transmission ?? n * 0.5, 0, 1);
    case 'ior': return (options.ior ?? 1.5) + (n - 0.5) * 0.03;
    case 'thickness': return clamp(options.thickness ?? n, 0.001, 10);
    case 'anisotropy': return clamp(options.anisotropy ?? n, 0, 1);
    case 'tangent': return V(Math.cos(n * TAU), Math.sin(n * TAU), 0).toArray().map(x => x * 0.5 + 0.5);
    case 'uv': return [u, v, n];
    case 'triplanar': return [Math.abs((p?.x || u) ), Math.abs((p?.y || v)), Math.abs((p?.z || n))].map(x => saturate(x));
    case 'orm': return [clamp(0.65 + n * 0.35), clamp((options.roughness ?? 0.5) + n * 0.25 - 0.125), saturate(options.metalness ?? 0)];
    case 'fabric': {
      const weave = (Math.sin(u * scale * 12) * Math.sin(v * scale * 12)) * 0.5 + 0.5;
      return [n * 0.4 + weave * 0.6, n * 0.4 + weave * 0.5, n * 0.4 + weave * 0.4];
    }
    case 'wood': {
      const rings = Math.sin((u * 3 + fbm3(x * 0.3, y * 0.3, z, 3) * 2) * 35) * 0.5 + 0.5;
      return [0.25 + rings * 0.35, 0.12 + rings * 0.2, 0.045 + rings * 0.08];
    }
    case 'water': return [0.03 + n * 0.04, 0.16 + n * 0.12, 0.22 + n * 0.18];
    default: return n;
  }
}

export function proceduralChannel(type, options = {}) {
  return (u, v, p = V(0, 0, 0)) => noiseChannel(type, u, v, p, options);
}

export class TextureSet {
  constructor(channels = {}, options = {}) {
    this.channels = channels;
    this.options = options;
    this.seed = options.seed ?? 1;
  }
  get(name) { return this.channels[name]; }
  sample(u, v, p = V(0, 0, 0)) {
    const out = {};
    for (const [name, channel] of Object.entries(this.channels)) {
      out[name] = typeof channel === 'function' ? channel(u, v, p) : channel;
    }
    return out;
  }
  toMaterial(options = {}) {
    const texture = (u, v, p) => {
      const s = this.sample(u, v, p);
      return {
        albedo: s.albedo || s.basecolor || options.albedo || [0.8, 0.8, 0.8],
        roughness: s.roughness ?? options.roughness ?? 0.5,
        metallic: s.metalness ?? options.metallic ?? 0,
        height: s.height ?? s.displacement ?? 0,
        normal: s.normal ? V(...(Array.isArray(s.normal) ? s.normal.map(x => x * 2 - 1) : [s.normal.x, s.normal.y, s.normal.z])).norm() : null,
        sss: s.subsurface ?? options.sssWeight ?? 0,
        transmission: s.transmission ?? options.transmission ?? 0,
        ior: s.ior ?? options.ior ?? 1.5,
        dispersion: s.dispersion ?? options.dispersion ?? 0,
        absorption: s.absorption ?? options.absorption ?? [0, 0, 0],
        emission: s.emissive ?? options.emission ?? [0, 0, 0],
      };
    };
    return new Material({ name: options.name || 'procedural-pbr', texture, ...options });
  }
}

export function createProceduralTextureSet(options = {}) {
  const types = options.types || ['albedo', 'normal', 'roughness', 'metalness', 'height', 'ao', 'subsurface'];
  const channels = {};
  for (const type of types) channels[type] = proceduralChannel(type, options);
  if (options.fingerprint) channels.fingerprint = proceduralChannel('fingerprint', options);
  if (options.veins) channels.veins = proceduralChannel('veins', options);
  return new TextureSet(channels, options);
}

/** Build a raw texture from a callback; useful for baking CPU textures. */
export function bakeTexture(width, height, callback, options = {}) {
  const channels = options.channels || 3;
  const data = new Float32Array(width * height * channels);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const value = callback((x + 0.5) / width, (y + 0.5) / height, V(x / width, y / height, 0));
    const array = Array.isArray(value) ? value : [value];
    for (let c = 0; c < channels; c++) data[(y * width + x) * channels + c] = array[c] ?? array[0] ?? 0;
  }
  return new Texture2D(data, width, height, { channels, ...options });
}

export function textureCatalog() {
  return TEXTURE_TYPES.map(name => ({ name, description: {
    albedo: 'Diffuse base colour in linear space', basecolor: 'PBR alias for albedo',
    normal: 'Tangent-space surface normal', roughness: 'Microfacet roughness',
    metalness: 'Conductor versus dielectric blend', height: 'Scalar relief / displacement',
    displacement: 'Vertex or parallax displacement', ao: 'Ambient occlusion',
    emissive: 'Self illumination', subsurface: 'Subsurface scattering weight',
    opacity: 'Alpha / transparency', specular: 'Dielectric specular level',
    gloss: 'Inverse roughness', clearcoat: 'Secondary coat layer', sheen: 'Fabric edge scattering',
    transmission: 'Refraction / transmission', ior: 'Index of refraction', thickness: 'Volume thickness',
    anisotropy: 'Directional highlight', tangent: 'Surface tangent frame', uv: 'Texture coordinates',
    triplanar: 'Object-space projection', orm: 'Packed AO/roughness/metalness', photographic: 'Scanned/photo-like colour',
    fingerprint: 'Friction ridge relief', veins: 'Vascular colour map', iris: 'Radial iris fibers',
    fabric: 'Woven microstructure', wood: 'Growth rings', water: 'Water albedo',
  }[name] || 'Procedural texture channel' }));
}
