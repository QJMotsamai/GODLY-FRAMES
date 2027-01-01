/**
 * Typed scene schema and validator for Godly Frames.
 *
 * Validates the JSON scene document consumed by `sceneFromJSON` before any
 * pixel is rendered. Issues are returned in a portable shape so agents can
 * fix scenes without human interpretation:
 *
 *   { severity, code, path, message, suggested_fix }
 *
 * This mirrors the "errors with fixes" contract of typed-scene renderers
 * while staying dependency-free and JSON-native.
 */

export const SCHEMA_VERSION = 2;

const CAMERA_KEYS = ['position', 'target', 'up', 'fov', 'aperture', 'focusDistance', 'near', 'far'];
const MESH_TYPES = ['sphere', 'plane', 'box', 'capsule'];
const LIGHT_TYPES = ['point', 'area', 'directional', 'spot', 'env'];
const MATERIAL_NUMBER_RANGES = {
  metallic: [0, 1], roughness: [0, 1], transmission: [0, 1], ior: [1, 3],
  dispersion: [0, 1], sssWeight: [0, 1], coat: [0, 1], coatRoughness: [0, 1], sheen: [0, 1],
};

function issue(severity, code, path, message, suggested_fix) {
  const out = { severity, code, path, message };
  if (suggested_fix) out.suggested_fix = suggested_fix;
  return out;
}

function isNumber(v) { return typeof v === 'number' && Number.isFinite(v); }
function isVec(v, n = 3) { return Array.isArray(v) && v.length === n && v.every(isNumber); }

// Helpers read obj[key] but report issues at `path` (defaults to key), so
// nested documents get fully-qualified diagnostic paths.

function checkVec(data, key, out, { required = false, n = 3, min = -Infinity, max = Infinity, path = key } = {}) {
  const v = data[key];
  if (v === undefined) {
    if (required) out.push(issue('error', 'GF-E1003', path, `Missing required ${n}-component vector`, `Add "${path}": [${Array(n).fill(0).join(', ')}]`));
    return;
  }
  if (!isVec(v, n)) {
    out.push(issue('error', 'GF-E1004', path, `Expected an array of ${n} finite numbers, got ${JSON.stringify(v)}`,
      `Set "${path}" to an array like [${Array(n).fill(isNumber(v) ? v : 0).join(', ')}]`));
    return;
  }
  if (v.some(x => x < min || x > max)) {
    out.push(issue('error', 'GF-E1005', path, `Components must be within [${min}, ${max}]`, `Clamp every component of "${path}" into [${min}, ${max}]`));
  }
}

function checkNumber(obj, key, out, { required = false, min = -Infinity, max = Infinity, integer = false, fallback = undefined, path = key } = {}) {
  const v = obj[key];
  if (v === undefined) {
    if (required) out.push(issue('error', 'GF-E1002', path, 'Missing required number', `Add "${path}": ${fallback ?? 0}`));
    return;
  }
  if (!isNumber(v) || (integer && !Number.isInteger(v))) {
    out.push(issue('error', 'GF-E1006', path, `Expected ${integer ? 'an integer' : 'a finite number'}, got ${JSON.stringify(v)}`,
      `Set "${path}" to ${fallback ?? (integer ? 1 : 0)}`));
    return;
  }
  if (v < min || v > max) {
    out.push(issue('error', 'GF-E1007', path, `Value ${v} outside allowed range [${min}, ${max}]`, `Set "${path}" inside [${min}, ${max}], e.g. ${Math.min(Math.max(v, min), max)}`));
  }
}

function checkString(obj, key, out, { required = false, allowed = null, path = key } = {}) {
  const v = obj[key];
  if (v === undefined) {
    if (required) out.push(issue('error', 'GF-E1001', path, 'Missing required string', `Add "${path}"`));
    return;
  }
  if (typeof v !== 'string') {
    out.push(issue('error', 'GF-E1008', path, `Expected a string, got ${typeof v}`, `Set "${path}" to a string`));
    return;
  }
  if (allowed && !allowed.includes(v)) {
    out.push(issue('error', 'GF-E1009', path, `Unknown value "${v}". Allowed: ${allowed.join(', ')}`,
      `Replace "${v}" with one of: ${allowed.join(', ')}`));
  }
}

function checkKeys(obj, allowedKeys, path, out) {
  for (const key of Object.keys(obj)) {
    if (!allowedKeys.includes(key)) {
      out.push(issue('warning', 'GF-W2001', `${path}.${key}`, `Unknown field "${key}" is ignored by the renderer`,
        `Remove "${key}" or fix its spelling. Known fields: ${allowedKeys.join(', ')}`));
    }
  }
}

/** Validate one material object. */
function validateMaterial(material, path, out) {
  if (material === null || typeof material !== 'object' || Array.isArray(material)) {
    out.push(issue('error', 'GF-E1010', path, 'Material must be an object', 'Replace with an object like { "albedo": [0.8, 0.8, 0.8], "roughness": 0.5 }'));
    return;
  }
  checkVec(material, 'albedo', out, { n: 3, min: 0, max: 1, path: `${path}.albedo` });
  checkVec(material, 'emission', out, { n: 3, min: 0, path: `${path}.emission` });
  checkVec(material, 'absorption', out, { n: 3, min: 0, path: `${path}.absorption` });
  checkVec(material, 'sssRadius', out, { n: 3, min: 0, path: `${path}.sssRadius` });
  for (const [key, [min, max]] of Object.entries(MATERIAL_NUMBER_RANGES)) {
    checkNumber(material, key, out, { min, max, fallback: 0.5, path: `${path}.${key}` });
  }
  const known = ['name', 'albedo', 'emission', 'metallic', 'roughness', 'ior', 'transmission', 'dispersion',
    'sssRadius', 'sssWeight', 'coat', 'coatRoughness', 'sheen', 'absorption', 'doubleSided'];
  checkKeys(material, known, path, out);
}

/** Validate the full JSON scene document (same shape `sceneFromJSON` consumes). */
export function validateSceneJSON(data, { allowUnknownTopLevel = false } = {}) {
  const out = [];
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return [issue('error', 'GF-E0001', '$', 'Scene document must be a JSON object', 'Wrap the scene in { "camera": ..., "meshes": [...], "lights": [...] }')];
  }

  // Camera
  if (data.camera !== undefined) {
    if (data.camera === null || typeof data.camera !== 'object' || Array.isArray(data.camera)) {
      out.push(issue('error', 'GF-E1010', 'camera', 'Camera must be an object', 'Set "camera" to { "position": [0, 1, 4], "target": [0, 1, 0], "fov": 45 }'));
    } else {
      checkVec(data.camera, 'position', out, { path: 'camera.position' });
      checkVec(data.camera, 'target', out, { path: 'camera.target' });
      checkVec(data.camera, 'up', out, { path: 'camera.up' });
      checkNumber(data.camera, 'fov', out, { min: 1, max: 179, fallback: 45, path: 'camera.fov' });
      checkNumber(data.camera, 'aperture', out, { min: 0, max: 1, fallback: 0, path: 'camera.aperture' });
      checkNumber(data.camera, 'focusDistance', out, { min: 0.001, max: 10000, fallback: 5, path: 'camera.focusDistance' });
      checkKeys(data.camera, CAMERA_KEYS, 'camera', out);
    }
  }

  // Background / env
  checkVec(data, 'background', out, { n: 3, min: 0, max: 1 });
  checkNumber(data, 'envIntensity', out, { min: 0, max: 10, fallback: 0.08 });
  checkNumber(data, 'seed', out, { min: 0, max: 4294967295, integer: true, fallback: 0 });

  // Lights
  if (data.lights !== undefined) {
    if (!Array.isArray(data.lights)) {
      out.push(issue('error', 'GF-E1011', 'lights', '"lights" must be an array', 'Set "lights": [] or list light objects'));
    } else {
      data.lights.forEach((light, i) => {
        const p = `lights[${i}]`;
        if (light === null || typeof light !== 'object' || Array.isArray(light)) {
          out.push(issue('error', 'GF-E1010', p, 'Light must be an object', `Replace lights[${i}] with { "type": "area", "position": [0, 3, 0], "intensity": 10 }`));
          return;
        }
        checkString(light, 'type', out, { allowed: LIGHT_TYPES, path: `${p}.type` });
        checkVec(light, 'position', out, { path: `${p}.position` });
        checkVec(light, 'color', out, { min: 0, path: `${p}.color` });
        checkVec(light, 'direction', out, { path: `${p}.direction` });
        checkNumber(light, 'intensity', out, { min: 0, fallback: 10, path: `${p}.intensity` });
        checkNumber(light, 'radius', out, { min: 0, fallback: 0.5, path: `${p}.radius` });
        checkNumber(light, 'cone', out, { min: 0, fallback: 0.52, path: `${p}.cone` });
        checkKeys(light, ['type', 'position', 'color', 'intensity', 'radius', 'target', 'cone', 'direction'], p, out);
      });
    }
  }

  // Meshes
  if (data.meshes === undefined) {
    out.push(issue('warning', 'GF-W2002', 'meshes', 'Scene has no "meshes" array; nothing will render', 'Add at least one mesh, e.g. { "type": "sphere", "center": [0, 1, 0] }'));
  } else if (!Array.isArray(data.meshes)) {
    out.push(issue('error', 'GF-E1011', 'meshes', '"meshes" must be an array', 'Set "meshes": [ ... ]'));
  } else {
    data.meshes.forEach((mesh, i) => {
      const p = `meshes[${i}]`;
      if (mesh === null || typeof mesh !== 'object' || Array.isArray(mesh)) {
        out.push(issue('error', 'GF-E1010', p, 'Mesh must be an object', `Replace meshes[${i}] with { "type": "sphere", "center": [0, 1, 0] }`));
        return;
      }
      checkString(mesh, 'type', out, { required: true, allowed: MESH_TYPES, path: `${p}.type` });
      checkString(mesh, 'name', out, { path: `${p}.name` });
      switch (mesh.type) {
        case 'sphere':
          checkNumber(mesh, 'radius', out, { min: 0.0001, fallback: 1, path: `${p}.radius` });
          checkVec(mesh, 'center', out, { path: `${p}.center` });
          checkVec(mesh, 'scale', out, { min: 0.0001, path: `${p}.scale` });
          checkNumber(mesh, 'lat', out, { min: 3, max: 1024, integer: true, fallback: 20, path: `${p}.lat` });
          checkNumber(mesh, 'lon', out, { min: 3, max: 1024, integer: true, fallback: 28, path: `${p}.lon` });
          break;
        case 'plane':
          checkNumber(mesh, 'width', out, { min: 0.0001, fallback: 10, path: `${p}.width` });
          checkNumber(mesh, 'depth', out, { min: 0.0001, fallback: 10, path: `${p}.depth` });
          checkNumber(mesh, 'y', out, { fallback: 0, path: `${p}.y` });
          checkNumber(mesh, 'subdiv', out, { min: 1, max: 512, integer: true, fallback: 1, path: `${p}.subdiv` });
          break;
        case 'box':
          checkNumber(mesh, 'width', out, { min: 0.0001, fallback: 1, path: `${p}.width` });
          checkNumber(mesh, 'height', out, { min: 0.0001, fallback: 1, path: `${p}.height` });
          checkNumber(mesh, 'depth', out, { min: 0.0001, fallback: 1, path: `${p}.depth` });
          checkVec(mesh, 'center', out, { path: `${p}.center` });
          break;
        case 'capsule':
          checkVec(mesh, 'a', out, { path: `${p}.a` });
          checkVec(mesh, 'b', out, { path: `${p}.b` });
          checkNumber(mesh, 'radius', out, { min: 0.0001, fallback: 0.25, path: `${p}.radius` });
          checkNumber(mesh, 'radius2', out, { min: 0.0001, fallback: 0.25, path: `${p}.radius2` });
          break;
        default: break; // unknown type already flagged by checkString
      }
      if (mesh.material !== undefined) validateMaterial(mesh.material, `${p}.material`, out);
      if (mesh.clip !== undefined) validateClip(mesh.clip, `${p}.clip`, out);
      checkKeys(mesh, ['type', 'name', 'material', 'clip', 'radius', 'radius2', 'center', 'scale', 'lat', 'lon',
        'width', 'depth', 'height', 'y', 'subdiv', 'a', 'b'], p, out);
    });
  }

  if (!allowUnknownTopLevel) {
    checkKeys(data, ['camera', 'background', 'envIntensity', 'seed', 'lights', 'meshes', 'fps', 'duration', 'width', 'height', 'id'], '$', out);
  }
  return out;
}

function validateClip(clip, path, out) {
  if (clip === null || typeof clip !== 'object' || Array.isArray(clip)) {
    out.push(issue('error', 'GF-E1010', path, 'Clip must be an object', 'Set "clip": { "start": 0, "duration": 2 }'));
    return;
  }
  checkNumber(clip, 'start', out, { fallback: 0, path: `${path}.start` });
  checkNumber(clip, 'duration', out, { min: 0, fallback: 2, path: `${path}.duration` });
  checkNumber(clip, 'trackIndex', out, { min: 0, integer: true, fallback: 0, path: `${path}.trackIndex` });
  checkKeys(clip, ['start', 'duration', 'trackIndex'], path, out);
}

/** Format issues into a single-line summary string, e.g. `meshes[0].type: unknown value "cube" (fix: ...)` */
export function formatIssues(issues) {
  return issues.map(i => {
    const fix = i.suggested_fix ? ` (fix: ${i.suggested_fix})` : '';
    return `${i.severity.toUpperCase()} ${i.code} ${i.path}: ${i.message}${fix}`;
  });
}

/**
 * Typed-scene authoring entry point: validate now, throw early with the
 * first error formatted for humans. Returns the input unchanged so callers
 * can keep using it as plain JSON.
 */
export function defineScene(data) {
  const issues = validateSceneJSON(data);
  const errors = issues.filter(i => i.severity === 'error');
  if (errors.length) {
    const first = errors[0];
    const detail = formatIssues(errors).join('\n  ');
    const error = new Error(`defineScene(): ${errors.length} schema error(s)\n  ${detail}`);
    error.issues = issues;
    error.code = first.code;
    error.path = first.path;
    error.suggested_fix = first.suggested_fix;
    throw error;
  }
  return data;
}

/** True when the document passes validation with no errors (warnings allowed). */
export function sceneIsValid(data) {
  return validateSceneJSON(data).every(i => i.severity !== 'error');
}
