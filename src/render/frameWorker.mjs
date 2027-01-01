/**
 * Frame-render worker for the parallel parity harness.
 * Each worker renders a frame completely independently: scene state is
 * rebuilt from scratch and every random stream is keyed by
 * (frame, streamId, sampleIndex), so scheduling cannot affect output.
 */

import { parentPort } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { renderStill } from './engine.js';
import { sceneFromJSON } from '../director/director.js';

async function buildScene(msg, time, frame) {
  if (msg.json !== undefined) return sceneFromJSON(msg.json).seek(time);
  const module = await import(pathToFileURL(msg.module).href);
  if (typeof module.createScene === 'function') return module.createScene({ time, frame }).seek(time);
  if (module.default?.createScene === 'function') return module.default.createScene({ time, frame }).seek(time);
  const scene = module.scene || module.default;
  if (!scene) throw new Error(`frameWorker: ${msg.module} must export createScene(), scene, or default`);
  return scene.seek(time);
}

parentPort.on('message', async msg => {
  try {
    const time = msg.frame / msg.fps;
    const scene = await buildScene(msg, time, msg.frame);
    const result = renderStill(scene, { ...msg.render, time, frame: msg.frame });
    const hash = createHash('sha256')
      .update(Buffer.from(result.rgb.buffer, result.rgb.byteOffset, result.rgb.byteLength))
      .digest('hex');
    parentPort.postMessage({ ok: true, frame: msg.frame, hash, bytes: result.png.length });
  } catch (error) {
    parentPort.postMessage({ ok: false, frame: msg.frame, error: String(error && error.message || error) });
  }
});
