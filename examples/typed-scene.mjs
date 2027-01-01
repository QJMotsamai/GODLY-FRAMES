/**
 * Typed scene authoring with defineScene — validation happens before any
 * pixel is rendered, with codes, paths and ready-made fixes.
 *
 *   node src/cli/godly.mjs validate examples/typed-scene.json
 *   node --input-type=module -e "import('./examples/typed-scene.mjs').then(m => console.log(m.scene.meshes.length, 'meshes, seed', m.scene.seed))"
 */
import { defineScene } from '../src/core/schema.js';

export const scene = defineScene({
  id: 'typed-studio',
  fps: 30,
  duration: 4,
  width: 1920,
  height: 1080,
  seed: 7,
  camera: { position: [0, 1.4, 5], target: [0, 1, 0], fov: 42, aperture: 0.02, focusDistance: 5 },
  background: [0.008, 0.012, 0.02],
  lights: [
    { type: 'area', position: [-2.5, 3, 3], intensity: 22, radius: 0.7, color: [1, 0.88, 0.76] },
    { type: 'point', position: [3, 1.5, -2], intensity: 8, color: [0.4, 0.6, 1] },
  ],
  meshes: [
    {
      type: 'sphere', radius: 0.85, center: [0, 1, 0],
      material: { albedo: [0.78, 0.32, 0.16], roughness: 0.32, coat: 0.4 },
      clip: { start: 0, duration: 4 },
    },
    {
      type: 'box', width: 1.3, height: 1.3, depth: 1.3, center: [1.8, 0.65, -0.6],
      material: { albedo: [0.86, 0.86, 0.9], roughness: 0.18, metallic: 0.92 },
    },
    {
      type: 'plane', width: 14, depth: 14, y: 0,
      material: { albedo: [0.07, 0.08, 0.09], roughness: 0.82 },
    },
  ],
});

// Streaming edits (Motion SDK pattern): every accepted RFC 6902 patch leaves
// a renderable scene — schema-invalid patches are rejected atomically.
export const patches = [
  { op: 'replace', path: '/meshes/0/material/roughness', value: 0.5 },
  { op: 'add', path: '/meshes/-', value: { type: 'sphere', radius: 0.4, center: [-1.7, 0.4, 0.6], material: { albedo: [0.9, 0.75, 0.3], roughness: 0.4 } } },
];

export default { scene, patches };
