import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, Camera, Mesh, Material, Light, sphereGeometry } from '../src/core/scene.js';
import { V } from '../src/core/math.js';
import { renderStill } from '../src/render/engine.js';
import { Composer, effects } from '../src/render/composer.js';
import { createProceduralTextureSet, textureCatalog } from '../src/render/textures.js';
import { encodeGif } from '../src/render/gif.js';

function scene() {
  const s = new Scene({ camera: new Camera({ position: V(0,0,4), target: V(0,0,0) }) });
  s.add(new Mesh(sphereGeometry(1, 10, 16), new Material({ albedo: [.8,.2,.1], roughness: .4 })));
  s.addLight(new Light({ type: 'directional', direction: V(0,0,-1), intensity: 2 }));
  return s;
}

test('raster and path stills produce valid deterministic PNG buffers', () => {
  const a = renderStill(scene(), { width: 24, height: 12, samples: 1, mode: 'raster' });
  const b = renderStill(scene(), { width: 24, height: 12, samples: 1, mode: 'raster' });
  assert.deepEqual(a.rgb, b.rgb); assert.ok(a.png.length > 100);
  const p1 = renderStill(scene(), { width: 12, height: 6, samples: 1, mode: 'path' });
  const p2 = renderStill(scene(), { width: 12, height: 6, samples: 1, mode: 'path' });
  assert.deepEqual(p1.rgb, p2.rgb); assert.ok(p1.png.length > 50);
});

test('dependency-free GIF encoder writes a valid multi-frame stream', () => {
  const frames = [new Uint8Array(4 * 4 * 3).fill(255), new Uint8Array(4 * 4 * 3).fill(0)];
  const gif = encodeGif(frames, 4, 4);
  assert.equal(gif[0], 'G'.charCodeAt(0));
  assert.equal(gif[gif.length - 1], 0x3b);
  assert.ok(gif.length > 100);
});

test('CPU post effects and texture catalog are usable', () => {
  const composer = new Composer(8, 8, [effects.vignette(), effects.noise({ frame: 2 })]);
  const out = composer.finish(new Float32Array(8*8*3).fill(.2));
  assert.equal(out.length, 8*8*3);
  const set = createProceduralTextureSet({ types: ['albedo','normal','roughness'] });
  assert.equal(set.sample(.2,.3).albedo.length, 3);
  assert.ok(textureCatalog().length >= 25);
});
