import test from 'node:test';
import assert from 'node:assert/strict';
import { MagiAdapter } from '../src/adapters/magi.js';
import { BakuAdapter } from '../src/adapters/baku.js';
import { DreamTexturesAdapter } from '../src/adapters/dream-textures.js';
import { Face3DAdapter } from '../src/adapters/face-3d.js';
import { createComposition, seekComposition } from '../src/adapters/deterministic.js';

test('optional adapters fail closed and CPU fallbacks work', async () => {
  const magi = new MagiAdapter();
  const chunks = magi.chunkSchedule(48, 24, 2); assert.equal(chunks.length, 1);
  const fallback = await magi.generate('test', { frames: 3 }); assert.equal(fallback.length, 3);
  const baku = new BakuAdapter(); await assert.rejects(() => baku.run([]), /disabled/);
  const textures = new DreamTexturesAdapter(); assert.ok(textures.generate().sample(.2,.3));
  const face = new Face3DAdapter().build(); assert.ok(face.character.meshes.length > 0);
  const timeline = createComposition('adapter-test', 2, 30); timeline.to('x',[0,1],[0,1]);
  assert.equal(seekComposition('adapter-test', .5).x, .5);
});
