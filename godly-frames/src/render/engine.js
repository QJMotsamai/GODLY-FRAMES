/** High-level deterministic still and sequence rendering API. */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { PathTracer } from '../core/pathtracer.js';
import { Rasterizer } from './rasterizer.js';
import { Composer, effects } from './composer.js';
import { encodePng } from './png.js';
import { encodeGif } from './gif.js';

export function renderStill(scene, options = {}) {
  scene.seek(options.time || 0);
  const width = options.width || 320, height = options.height || 180;
  const mode = options.mode || 'path';
  let linear, depth;
  if (mode === 'raster') {
    const raster = new Rasterizer(width, height, { background: scene.background });
    linear = raster.render(scene, { mode: options.rasterMode || 'lit', wireframe: options.wireframe });
    depth = raster.depth;
  } else {
    const tracer = new PathTracer(scene, {
      width, height, frame: options.frame || 0, samples: options.samples || 8,
      maxBounces: options.maxBounces || 5, useCaustics: options.useCaustics ?? false,
      causticPhotons: options.causticPhotons || 0, volumetric: options.volumetric,
      aov: options.aov || false, seed: options.seed || 0,
    });
    linear = tracer.render();
    depth = tracer.aovBuffers?.depth;
  }
  const composer = new Composer(width, height, options.effects || []);
  const rgb = composer.finish(linear, { exposure: options.exposure || 1, toneMapping: options.toneMapping || 'agx' });
  return { rgb, width, height, linear, depth, png: encodePng(rgb, width, height) };
}

export function saveStill(scene, outputPath, options = {}) {
  const result = renderStill(scene, options);
  mkdirSync(dirname(resolve(outputPath)), { recursive: true });
  writeFileSync(outputPath, result.png);
  return result;
}

export function renderSequence(sceneFactory, options = {}) {
  const fps = options.fps || 30, duration = options.duration || 5;
  const frames = options.frames || Math.round(fps * duration);
  const outputDirectory = options.outputDirectory;
  if (outputDirectory) mkdirSync(outputDirectory, { recursive: true });
  const results = [];
  for (let frame = 0; frame < frames; frame++) {
    const time = frame / fps;
    const scene = typeof sceneFactory === 'function' ? sceneFactory(time, frame) : sceneFactory;
    const result = renderStill(scene, { ...options, time, frame });
    if (outputDirectory) {
      const path = `${outputDirectory}/frame-${String(frame).padStart(5, '0')}.png`;
      writeFileSync(path, result.png);
    }
    results.push({ frame, time, path: outputDirectory ? `${outputDirectory}/frame-${String(frame).padStart(5, '0')}.png` : null, width: result.width, height: result.height });
    if (options.onFrame) options.onFrame(results.at(-1), result);
  }
  return results;
}

export function renderGifSequence(sceneFactory, options = {}) {
  const frames = [];
  const results = renderSequence(sceneFactory, {
    ...options,
    onFrame: (meta, result) => {
      frames.push(result.rgb);
      if (options.onFrame) options.onFrame(meta, result);
    },
  });
  const gif = encodeGif(frames, options.width || 320, options.height || 180, { delay: 1000 / (options.fps || 30), loop: options.loop ?? 0 });
  if (options.outputPath) {
    mkdirSync(dirname(resolve(options.outputPath)), { recursive: true });
    writeFileSync(options.outputPath, gif);
  }
  return { gif, results };
}

export { effects };
