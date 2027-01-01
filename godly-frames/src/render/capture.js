/**
 * Dependency-free headless Chrome capture for deterministic DOM/timeline pages.
 *
 * This is deliberately separate from the CPU scene renderer. It uses Chrome's
 * HeadlessExperimental.beginFrame protocol when a headless shell is available;
 * callers that need ordinary Chrome can continue to use the Playwright adapter.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const BEGIN_FRAME_CHROME_ARGS = Object.freeze([
  '--deterministic-mode',
  '--enable-begin-frame-control',
  '--disable-new-content-rendering-timeout',
  '--run-all-compositor-stages-before-draw',
  '--disable-threaded-animation',
  '--disable-threaded-scrolling',
  '--disable-checker-imaging',
  '--disable-image-animation-resync',
  '--enable-surface-synchronization',
]);

// Keep rendering deterministic on the software/headless path. These are Chrome
// flags, not HyperFrames imports; Godly's browser command has no HF dependency.
const SOFTWARE_CHROME_ARGS = Object.freeze([
  '--disable-dev-shm-usage',
  '--enable-features=CanvasDrawElement',
  '--enable-webgl',
  '--ignore-gpu-blocklist',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--font-render-hinting=none',
  '--disable-lcd-text',
  '--force-color-profile=srgb',
  '--force-device-scale-factor=1',
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-media-suspend',
  '--disable-breakpad',
  '--disable-component-extensions-with-background-pages',
  '--disable-default-apps',
  '--disable-extensions',
  '--disable-hang-monitor',
  '--disable-ipc-flooding-protection',
  '--disable-popup-blocking',
  '--disable-sync',
  '--disable-component-update',
  '--disable-domain-reliability',
  '--disable-print-preview',
  '--no-pings',
  '--force-gpu-mem-available-mb=512',
  '--disk-cache-size=268435456',
  '--js-flags=--max-old-space-size=256',
  '--disable-features=AudioServiceOutOfProcess,IsolateOrigins,site-per-process,Translate,BackForwardCache,IntensiveWakeUpThrottling',
  '--autoplay-policy=no-user-gesture-required',
  '--disable-gpu-compositing',
  '--disable-gpu',
  '--disable-partial-raster',
]);

const DEFAULT_BROWSER_ARGS = Object.freeze([
  '--headless=new',
  '--hide-scrollbars',
  '--mute-audio',
  '--allow-pre-commit-input',
  '--disable-background-networking',
  '--disable-client-side-phishing-detection',
  '--disable-crash-reporter',
  '--disable-infobars',
  '--disable-prompt-on-repost',
  '--disable-search-engine-choice-screen',
  '--enable-automation',
  '--export-tagged-pdf',
  '--generate-pdf-document-outline',
  '--metrics-recording-only',
  '--no-first-run',
  '--password-store=basic',
  '--use-mock-keychain',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

const delay = ms => new Promise(resolvePromise => setTimeout(resolvePromise, ms));

class PipeCDP {
  constructor(child, timeoutMs) {
    this.child = child;
    this.timeoutMs = timeoutMs;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = Buffer.alloc(0);
    this.closed = false;
    this.onEvent = null;
    child.stdio[4].on('data', chunk => this.receive(chunk));
    child.stdio[4].on('close', () => this.fail(new Error('Chrome CDP pipe closed')));
    child.on('error', error => this.fail(error));
    child.on('exit', code => this.fail(new Error(`Chrome exited with code ${code}`)));
  }

  receive(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    let end;
    while ((end = this.buffer.indexOf(0)) !== -1) {
      const text = this.buffer.subarray(0, end).toString();
      this.buffer = this.buffer.subarray(end + 1);
      if (!text) continue;
      const message = JSON.parse(text);
      if (message.id && this.pending.has(message.id)) {
        const { resolvePromise, reject, timer } = this.pending.get(message.id);
        this.pending.delete(message.id);
        clearTimeout(timer);
        if (message.error) reject(new Error(`${message.error.message}: ${message.error.data || ''}`));
        else resolvePromise(message.result || {});
      } else if (message.method && this.onEvent) {
        this.onEvent(message);
      }
    }
  }

  fail(error) {
    if (this.closed) return;
    this.closed = true;
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    this.pending.clear();
  }

  send(method, params = {}, sessionId) {
    if (this.closed) return Promise.reject(new Error('Chrome CDP pipe is closed'));
    const id = this.nextId++;
    const message = { id, method, params };
    if (sessionId) message.sessionId = sessionId;
    return new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out after ${this.timeoutMs} ms`));
      }, this.timeoutMs);
      this.pending.set(id, { resolvePromise, reject, timer });
      try {
        this.child.stdio[3].write(JSON.stringify(message) + '\0');
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }
}

async function startStaticServer(root) {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      const path = resolve(root, `.${pathname}`);
      if (path !== root && !path.startsWith(root + sep)) {
        response.writeHead(403); response.end('Forbidden'); return;
      }
      const data = await readFile(path);
      response.writeHead(200, {
        'content-type': MIME_TYPES[extname(path)] || 'application/octet-stream',
        'cache-control': 'no-store',
      });
      response.end(data);
    } catch {
      response.writeHead(404); response.end('Not found');
    }
  });
  await new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolvePromise);
  });
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

async function waitForExit(child, timeoutMs = 2000) {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  let timer;
  await Promise.race([
    new Promise(resolvePromise => child.once('exit', resolvePromise)),
    new Promise(resolvePromise => { timer = setTimeout(resolvePromise, timeoutMs); }),
  ]);
  clearTimeout(timer);
  return child.exitCode !== null || child.signalCode !== null;
}

function pngBuffer(data, frame) {
  if (!data) throw new Error(`Frame ${frame} returned no screenshot data`);
  const png = Buffer.from(data, 'base64');
  if (png.length < 8 || png[0] !== 0x89 || png.toString('ascii', 1, 4) !== 'PNG') {
    throw new Error(`Frame ${frame} returned invalid PNG data`);
  }
  return png;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function prepareOutputDirectory(outputDirectory) {
  mkdirSync(outputDirectory, { recursive: true });
  for (const name of readdirSync(outputDirectory)) {
    if (/^frame_\d{6}\.png$/.test(name) || name === 'metrics.json' || name === 'manifest.json') {
      rmSync(join(outputDirectory, name), { force: true });
    }
  }
}

/**
 * Capture an HTML composition through its window.frame or window.__timelines
 * contract. The composition directory is served locally; no remote assets or
 * third-party browser automation package are required.
 */
export async function captureHtmlSequence(options) {
  const composition = resolve(options.composition || '');
  const outputDirectory = resolve(options.outputDirectory || 'out/capture');
  const width = options.width || 320;
  const height = options.height || 180;
  const fps = options.fps || 10;
  const duration = options.duration || 1;
  const frameCount = options.frames || Math.round(fps * duration);
  const executablePath = options.executablePath || process.env.GODLY_BROWSER_PATH || process.env.CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH;
  if (!executablePath) throw new Error('Supply --browser or set GODLY_BROWSER_PATH to a Chrome headless shell');
  if (!Number.isFinite(frameCount) || frameCount < 1) throw new Error('frames must be a positive number');
  const tempRoot = options.tempRoot || process.env.GODLY_TMPDIR || process.env.TMPDIR || tmpdir();
  mkdirSync(tempRoot, { recursive: true });
  prepareOutputDirectory(outputDirectory);
  const profile = mkdtempSync(join(tempRoot, 'godly-capture-'));
  const root = resolve(options.serveRoot || dirname(composition));
  const compositionRelative = relative(root, composition);
  if (!compositionRelative || compositionRelative === '..' || compositionRelative.startsWith(`..${sep}`) || isAbsolute(compositionRelative)) {
    throw new Error('Composition must be inside the served repository root');
  }
  const compositionUrl = compositionRelative.split(sep).map(encodeURIComponent).join('/');
  const { server, origin } = await startStaticServer(root);
  const args = [
    ...DEFAULT_BROWSER_ARGS,
    ...SOFTWARE_CHROME_ARGS,
    ...BEGIN_FRAME_CHROME_ARGS,
    `--window-size=${width},${height}`,
    `--user-data-dir=${profile}`,
    '--remote-debugging-pipe',
    ...(options.noSandbox ? ['--no-sandbox'] : []),
    'about:blank',
  ];
  const child = spawn(executablePath, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  let browserOutput = '';
  child.stderr.on('data', chunk => { browserOutput = (browserOutput + chunk.toString()).slice(-4000); });
  const cdp = new PipeCDP(child, options.protocolTimeoutMs || 15000);
  const started = performance.now();
  const frameTimings = [];
  const errors = [];
  let sessionId;
  let browserCloseRequested = false;
  try {
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    ({ sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true }));
    cdp.onEvent = message => {
      if (message.method === 'Runtime.exceptionThrown') {
        errors.push(message.params?.exceptionDetails?.text || 'Browser exception');
      }
    };
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
    await cdp.send('Page.navigate', { url: `${origin}/${compositionUrl}` }, sessionId);
    let contract = false;
    for (let attempt = 0; attempt < 500; attempt++) {
      const result = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          if (typeof window.frame === 'function') return 'frame';
          const root = document.querySelector('[data-composition-id]');
          const id = root?.dataset.compositionId;
          return id && window.__timelines?.[id] ? 'timeline' : false;
        })()`,
        returnByValue: true,
      }, sessionId);
      if (result.result?.value) { contract = result.result.value; break; }
      await delay(10);
    }
    if (!contract) throw new Error(`Composition did not expose window.frame or a registered timeline: ${browserOutput}`);
    await cdp.send('Runtime.evaluate', { expression: 'document.fonts.ready', awaitPromise: true, returnByValue: true }, sessionId);
    await cdp.send('HeadlessExperimental.enable', {}, sessionId);
    const interval = 1000 / fps;
    await cdp.send('HeadlessExperimental.beginFrame', { frameTimeTicks: 0, interval, noDisplayUpdates: true }, sessionId);
    prepareOutputDirectory(outputDirectory);
    for (let frame = 0; frame < frameCount; frame++) {
      const time = frame / fps;
      const frameStarted = performance.now();
      const seekStarted = performance.now();
      const expression = contract === 'frame'
        ? `window.frame(${JSON.stringify(time)}, ${frame})`
        : `(() => {
            const root = document.querySelector('[data-composition-id]');
            const timeline = root && window.__timelines?.[root.dataset.compositionId];
            if (!timeline) throw new Error('Missing composition timeline');
            timeline.seek(${JSON.stringify(time)}, false);
          })()`;
      const seek = await cdp.send('Runtime.evaluate', { expression, returnByValue: true }, sessionId);
      if (seek.exceptionDetails) throw new Error(seek.exceptionDetails.exception?.description || seek.exceptionDetails.text || 'Timeline seek failed');
      const seekMs = performance.now() - seekStarted;
      const screenshotStarted = performance.now();
      const result = await cdp.send('HeadlessExperimental.beginFrame', {
        frameTimeTicks: frame * interval,
        interval,
        screenshot: { format: 'png', optimizeForSpeed: true },
        noDisplayUpdates: false,
      }, sessionId);
      const screenshotMs = performance.now() - screenshotStarted;
      const png = pngBuffer(result.screenshotData, frame);
      const writeStarted = performance.now();
      writeFileSync(join(outputDirectory, `frame_${String(frame + 1).padStart(6, '0')}.png`), png);
      const writeMs = performance.now() - writeStarted;
      frameTimings.push({ frame, seekMs, screenshotMs, writeMs, loopMs: seekMs + screenshotMs, totalMs: performance.now() - frameStarted });
    }
    await cdp.send('Browser.close').catch(() => {});
    browserCloseRequested = true;
    await waitForExit(child);
    const totalMs = performance.now() - started;
    const sum = key => frameTimings.reduce((total, frame) => total + frame[key], 0);
    const mean = key => sum(key) / frameCount;
    const metrics = {
      engine: 'godly-frames-cdp', composition: basename(composition),
      capture: 'HeadlessExperimental.beginFrame PNG', frames: frameCount, width, height, fps,
      durationSeconds: duration, totalMs, captureMs: sum('totalMs'),
      captureLoopMs: sum('seekMs') + sum('screenshotMs'), seekMs: sum('seekMs'),
      screenshotMs: sum('screenshotMs'), writeMs: sum('writeMs'), meanSeekMs: mean('seekMs'),
      meanScreenshotMs: mean('screenshotMs'), meanWriteMs: mean('writeMs'), meanLoopMs: mean('loopMs'),
      medianLoopMs: median(frameTimings.map(frame => frame.loopMs)), frameTimings, errors,
      output: outputDirectory, tempRoot,
    };
    writeFileSync(join(outputDirectory, 'metrics.json'), JSON.stringify(metrics, null, 2));
    writeFileSync(join(outputDirectory, 'manifest.json'), JSON.stringify({
      source: composition, fps, duration, frames: frameCount, width, height,
      outputDirectory, capture: metrics.capture,
    }, null, 2));
    if (errors.length) throw new Error(`Browser reported ${errors.length} exception(s)`);
    return metrics;
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      if (!browserCloseRequested) child.kill('SIGKILL');
      else await waitForExit(child, 500);
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }
    for (const stream of child.stdio) stream?.destroy();
    child.stderr?.destroy();
    child.unref();
    server.closeAllConnections?.();
    await new Promise(resolvePromise => server.close(resolvePromise));
    rmSync(profile, { recursive: true, force: true });
  }
}
