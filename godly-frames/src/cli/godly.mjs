#!/usr/bin/env node
/** Godly Frames command line: still, render, check and doctor. */
import { pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const command = args.shift() || 'doctor';
const options = {};
const positional = [];
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg.startsWith('--')) {
    const key = arg.slice(2);
    const value = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
    options[key] = value;
  } else positional.push(arg);
}
const number = (key, fallback) => options[key] === undefined ? fallback : Number(options[key]);
const bool = key => options[key] === true || options[key] === 'true';

async function loadScene(source) {
  if (!source) throw new Error('Supply a scene module or JSON file');
  const path = resolve(source);
  if (path.endsWith('.json')) {
    const { sceneFromJSON } = await import('../director/director.js');
    return sceneFromJSON(JSON.parse(readFileSync(path, 'utf8')));
  }
  const module = await import(pathToFileURL(path).href);
  if (typeof module.createScene === 'function') return module.createScene({ time: number('time', 0) });
  if (module.default?.createScene) return module.default.createScene({ time: number('time', 0) });
  if (module.scene) return module.scene;
  if (module.default) return module.default;
  throw new Error(`Scene module ${source} must export createScene(), scene, or default`);
}

async function main() {
  if (command === 'doctor') {
    const { textureCatalog } = await import('../render/textures.js');
    const ffmpeg = spawnSync('which', ['ffmpeg'], { encoding: 'utf8' }).stdout.trim();
    console.log(JSON.stringify({
      name: 'Godly Frames', node: process.version, platform: process.platform,
      cpu: true, gpuRequired: false, ffmpeg: ffmpeg || null,
      textures: textureCatalog().length,
      optionalAdapters: ['react-postprocessing', 'claude-animation-skills', 'motion-design-skill', 'face-3d-skill', 'dream-textures', 'baku', 'MAGI-1'],
      magiNote: 'MAGI-1 weights are not bundled; full model inference/training requires compatible hardware. CPU fallback is procedural.',
    }, null, 2));
    return;
  }
  if (command === 'check') {
    const scene = await loadScene(positional[0]);
    scene.seek(number('time', 0));
    const triangles = scene.bake().length;
    console.log(JSON.stringify({ ok: true, scene: positional[0], meshes: scene.meshes.length, lights: scene.lights.length, triangles }, null, 2));
    return;
  }
  if (command === 'still') {
    const { renderStill } = await import('../render/engine.js');
    const scene = await loadScene(positional[0]);
    const output = resolve(options.out || 'out/still.png');
    const result = renderStill(scene, {
      time: number('time', 0), frame: number('frame', 0), width: number('width', 320), height: number('height', 180),
      samples: number('samples', 8), mode: options.mode || 'path', maxBounces: number('bounces', 5),
      exposure: number('exposure', 1), toneMapping: options.tone || 'agx', effects: [],
    });
    mkdirSync(dirname(output), { recursive: true }); writeFileSync(output, result.png);
    console.log(`Wrote ${output} (${result.width}x${result.height})`);
    return;
  }
  if (command === 'capture') {
    const { captureHtmlSequence } = await import('../render/capture.js');
    const source = positional[0];
    if (!source) throw new Error('Supply an HTML composition to capture');
    const fps = number('fps', 10), duration = number('duration', 1);
    const result = await captureHtmlSequence({
      composition: resolve(source),
      outputDirectory: resolve(options.out || 'out/capture'),
      width: number('width', 320), height: number('height', 180),
      fps, duration, frames: number('frames', Math.round(fps * duration)),
      executablePath: options.browser || process.env.GODLY_BROWSER_PATH || process.env.CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH,
      tempRoot: options.temp || process.env.GODLY_TMPDIR || process.env.TMPDIR,
      serveRoot: options['serve-root'] ? resolve(options['serve-root']) : undefined,
      noSandbox: bool('no-sandbox') || process.env.GODLY_NO_SANDBOX === '1',
      protocolTimeoutMs: number('protocol-timeout', 15000),
    });
    const { frameTimings, ...summary } = result;
    console.log(JSON.stringify(summary, null, 2));
    return;
  }
  if (command === 'render') {
    const { renderSequence, renderGifSequence } = await import('../render/engine.js');
    const source = positional[0];
    const path = resolve(source);
    const isJSON = path.endsWith('.json');
    const module = isJSON ? null : await import(pathToFileURL(path).href);
    const { sceneFromJSON } = isJSON ? await import('../director/director.js') : {};
    const factory = isJSON
      ? (time) => sceneFromJSON(JSON.parse(readFileSync(path, 'utf8'))).seek(time)
      : (time, frame) => {
          if (typeof module.createScene === 'function') return module.createScene({ time, frame }).seek(time);
          if (module.default?.createScene) return module.default.createScene({ time, frame }).seek(time);
          const scene = module.scene || module.default;
          if (!scene) throw new Error('Scene module must export createScene(), scene, or default');
          return scene.seek(time);
        };
    const fps = number('fps', 30), duration = number('duration', 2), frames = number('frames', Math.round(fps * duration));
    const outputDirectory = resolve(options.out || 'out/frames');
    const width = number('width', 160), height = number('height', 90);
    const renderOptions = {
      fps, duration, frames, outputDirectory, width, height,
      samples: number('samples', 2), mode: options.mode || 'raster', maxBounces: number('bounces', 4),
      exposure: number('exposure', 1), toneMapping: options.tone || 'agx',
    };
    const wantsGif = options.gif !== undefined;
    const gifPath = wantsGif ? resolve(typeof options.gif === 'string' ? options.gif : 'out/godly-frames.gif') : null;
    const rendered = wantsGif
      ? renderGifSequence(factory, { ...renderOptions, outputPath: gifPath })
      : { results: renderSequence(factory, renderOptions) };
    const results = rendered.results;
    const manifest = { source, fps, duration, frames: results.length, width, height, outputDirectory, gif: gifPath };
    writeFileSync(`${outputDirectory}/manifest.json`, JSON.stringify(manifest, null, 2));
    let video = null;
    const ffmpeg = spawnSync('which', ['ffmpeg'], { encoding: 'utf8' }).stdout.trim();
    const wantsVideo = options.video !== undefined || bool('encode-video');
    if (ffmpeg && wantsVideo) {
      video = resolve(typeof options.video === 'string' ? options.video : 'out/godly-frames.mp4'); mkdirSync(dirname(video), { recursive: true });
      await new Promise((resolvePromise, reject) => {
        const child = spawn(ffmpeg, ['-y', '-framerate', String(fps), '-i', `${outputDirectory}/frame-%05d.png`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video], { stdio: 'inherit' });
        child.on('error', reject); child.on('close', code => code === 0 ? resolvePromise() : reject(new Error(`ffmpeg exited ${code}`)));
      });
    }
    console.log(JSON.stringify({ ...manifest, video, note: video ? null : 'PNG sequence written. Use --gif for a dependency-free GIF or install ffmpeg and rerun with --video for MP4.' }, null, 2));
    return;
  }
  throw new Error(`Unknown command: ${command}`);
}

main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
