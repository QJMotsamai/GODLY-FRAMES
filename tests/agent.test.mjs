import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { RenderService } from '../src/agent/service.mjs';
import { startHttpServer } from '../src/agent/http.mjs';
import { startMcpServer } from '../src/agent/mcp.mjs';

const packageRoot = resolve(new URL('..', import.meta.url).pathname);
const scene = readFileSync(join(packageRoot, 'examples/scene.json'), 'utf8');
const temporaryRoots = [];
function workRoot() {
  const root = mkdtempSync(join(tmpdir(), 'godly-agent-test-'));
  temporaryRoots.push(root);
  return root;
}
function serviceAt(root, options = {}) {
  return new RenderService({ workRoot: root, nodePath: process.execPath, allowedRoots: [root], ...options });
}
function sceneRequest(extra = {}) {
  return { files: { 'scene.json': scene }, entry: 'scene.json', kind: 'scene', format: 'png', frames: 1, width: 16, height: 16, ...extra };
}

test.after(() => {
  for (const root of temporaryRoots) rmSync(root, { recursive: true, force: true });
});

test('agent request validation covers sources, traversal, and audio-only MP3', () => {
  const service = serviceAt(workRoot());
  const normalized = service.normalizeRequest(sceneRequest());
  assert.equal(normalized.frames, 1);
  assert.equal(normalized.kind, 'scene');
  const audio = service.normalizeRequest({ files: { 'tone.wav': { base64: 'AAEC' } }, audio: 'tone.wav', format: 'mp3' });
  assert.equal(audio.entry, null);
  assert.equal(audio.frames, 0);
  assert.throws(() => service.normalizeRequest({ repo_path: '/definitely-outside', entry: 'x.json', format: 'png' }), /outside/);
  assert.throws(() => service.normalizeRequest(sceneRequest({ entry: '../scene.json' })), /safe relative/);
  assert.throws(() => service.normalizeRequest({ files: { 'tone.wav': 'text' }, format: 'mp3' }), /audio input/);
});

test('persistent jobs produce a valid PNG ZIP artifact', async () => {
  const service = serviceAt(workRoot());
  const started = service.startRender(sceneRequest());
  assert.equal(started.job.status, 'running');
  const result = await started.promise;
  assert.equal(result.status, 'completed');
  assert.equal(result.filename, 'frames.zip');
  assert.ok(result.bytes > 100);
  assert.equal(service.getJob(started.id).status, 'completed');
  const artifact = service.getArtifact(started.id, result.filename);
  const bytes = readFileSync(artifact.path);
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.throws(() => service.getArtifact(started.id, '../secret'), /Invalid artifact/);
});

test('HTTP supports asynchronous jobs and hides local artifact paths', async () => {
  const service = serviceAt(workRoot());
  const { server, port } = await startHttpServer(service, { host: '127.0.0.1', port: 0 });
  const origin = `http://127.0.0.1:${port}`;
  try {
    const response = await fetch(`${origin}/api/render`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sceneRequest({ async: true })),
    });
    assert.equal(response.status, 202);
    const submitted = await response.json();
    assert.equal(submitted.status, 'running');
    assert.ok(submitted.url.startsWith(origin));
    assert.equal('artifact_path' in submitted, false);
    let job;
    for (let attempt = 0; attempt < 100; attempt++) {
      await new Promise(resolvePromise => setTimeout(resolvePromise, 25));
      job = await (await fetch(`${origin}/api/jobs/${submitted.id}`)).json();
      if (job.status !== 'running') break;
    }
    assert.equal(job.status, 'completed');
    assert.equal('artifact_path' in job, false);
    const download = await fetch(job.url);
    assert.equal(download.status, 200);
    assert.equal(download.headers.get('content-type'), 'application/zip');
    const bytes = Buffer.from(await download.arrayBuffer());
    assert.equal(bytes[0], 0x50);
    assert.equal(bytes[1], 0x4b);
  } finally {
    server.closeAllConnections?.();
    await new Promise(resolvePromise => server.close(resolvePromise));
  }
});

test('MCP stdio exposes tools, async jobs, and optional base64 artifacts', async () => {
  const root = workRoot();
  const artifactPath = join(root, 'artifact.bin');
  writeFileSync(artifactPath, Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  const service = {
    startRender: () => ({ id: 'job-1' }),
    getJob: () => ({ id: 'job-1', status: 'running' }),
    getArtifact: () => ({ path: artifactPath, filename: 'frames.zip', mimeType: 'application/zip', bytes: 4, url: '/api/artifacts/job-1/frames.zip' }),
  };
  const input = new PassThrough();
  const output = new PassThrough();
  let text = '';
  output.on('data', chunk => { text += chunk.toString(); });
  startMcpServer(service, { input, output });
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })}\n`);
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'render', arguments: { async: true } } })}\n`);
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_artifact', arguments: { job_id: 'job-1', filename: 'frames.zip', include_base64: true } } })}\n`);
  for (let attempt = 0; attempt < 100 && (text.match(/\n/g) || []).length < 4; attempt++) {
    await new Promise(resolvePromise => setTimeout(resolvePromise, 10));
  }
  const messages = text.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(messages.length, 4);
  assert.equal(messages[0].result.serverInfo.name, 'godly-frames-agent');
  assert.equal(messages[1].result.tools.length, 3);
  assert.equal(messages[2].result.structuredContent.status_url, '/api/jobs/job-1');
  assert.equal(messages[3].result.structuredContent.encoding, 'base64');
  assert.deepEqual(Buffer.from(messages[3].result.structuredContent.content, 'base64'), Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  input.end(); output.end();
});
