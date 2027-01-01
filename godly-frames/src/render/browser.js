/** Browser canvas preview using the same deterministic CPU rasterizer. */
import { Rasterizer } from './rasterizer.js';
import { saturate, linearToSrgb } from '../core/math.js';

export function renderToCanvas(canvas, scene, options = {}) {
  const width = options.width || canvas.width, height = options.height || canvas.height;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  scene.seek(options.time || 0);
  const raster = new Rasterizer(width, height, { background: scene.background });
  raster.render(scene, { mode: options.rasterMode || 'lit', wireframe: options.wireframe });
  const source = raster.color, pixels = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, p = 0; i < source.length; i += 3, p += 4) {
    for (let k = 0; k < 3; k++) pixels[p+k] = Math.round(saturate(linearToSrgb(saturate(source[i+k]))) * 255);
    pixels[p+3] = 255;
  }
  canvas.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0);
  return raster;
}

export function installPreview(canvas, sceneFactory, options = {}) {
  const fps = options.fps || 30, duration = options.duration || 5;
  const render = (time, frame = Math.round(time * fps)) => renderToCanvas(canvas, sceneFactory(time, frame), { ...options, time, width: options.width || canvas.width, height: options.height || canvas.height });
  globalThis.frame = render;
  globalThis.__godlyPreview = { fps, duration, render };
  render(0, 0);
  return render;
}
