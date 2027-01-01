import { createReadStream } from 'node:fs';
import { createServer } from 'node:http';

function json(response, status, value) {
  const body = JSON.stringify(value, null, 2);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  response.end(body);
}

async function bodyJson(request, maximumBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maximumBytes) {
      const error = new Error(`Request body exceeds ${maximumBytes} bytes`);
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { const error = new Error('Request body must be valid JSON'); error.statusCode = 400; throw error; }
}

function requestOrigin(request) {
  const host = request.headers.host;
  if (!host) return null;
  const protocol = String(request.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  return `${protocol}://${host}`;
}

function publicResult(service, request, result) {
  const { artifact_path, ...publicResult } = result;
  if (publicResult.url?.startsWith('/')) {
    const base = service.publicBaseUrl || requestOrigin(request);
    if (base) publicResult.url = new URL(publicResult.url, base).toString();
  }
  return publicResult;
}

function publicHealth(service) {
  const { workRoot, ffmpeg, ...health } = service.health();
  return { ...health, ffmpegConfigured: Boolean(ffmpeg) };
}

const INDEX = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Godly Frames Agent API</title>
<style>body{font:16px system-ui,sans-serif;max-width:800px;margin:40px auto;padding:0 20px;color:#182033;background:#f7f8fc}code,pre{background:#e9ecf5;padding:3px 6px;border-radius:5px}pre{padding:16px;overflow:auto}a{color:#3154b8}</style></head>
<body><h1>Godly Frames Agent API</h1><p>This server exposes the local renderer through a platform-neutral HTTP API. It can also be started in MCP stdio mode.</p>
<p><a href="/api/health">Health and capabilities</a></p><h2>Render and wait</h2><pre>POST /api/render
{
  "repo_path": "/allowed/path/to/repo",
  "entry": "examples/motion-graphic.mjs",
  "format": "mp4",
  "fps": 10,
  "duration": 1,
  "width": 320,
  "height": 180
}</pre><h2>Submit an asynchronous job</h2><p>Add <code>"async": true</code> to receive HTTP 202 and a job URL. Poll <code>GET /api/jobs/:id</code> until the status is completed or failed.</p><p>Use <code>repo_url</code> for a Git URL or <code>files</code> for relative paths and text/base64 contents. Formats: <code>mp4</code>, <code>gif</code>, <code>mp3</code>, and <code>png</code> (ZIP). MP3 requires an <code>audio</code> input file and does not require a visual entry.</p><p>Completed jobs return a download <code>url</code>. Set <code>GODLY_PUBLIC_BASE_URL</code> to the public HTTPS origin when deploying behind a chat backend.</p></body></html>`;

export async function startHttpServer(service, options = {}) {
  const maximumBytes = Number(options.maximumBodyBytes || process.env.GODLY_MAX_BODY_BYTES || 100 * 1024 * 1024);
  const apiKey = options.apiKey || process.env.GODLY_AGENT_API_KEY || null;
  const authorized = request => !apiKey
    || request.headers.authorization === `Bearer ${apiKey}`
    || request.headers['x-api-key'] === apiKey;
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      if (request.method === 'GET' && url.pathname === '/') {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); response.end(INDEX); return;
      }
      if (request.method === 'GET' && url.pathname === '/api/health') { json(response, 200, publicHealth(service)); return; }
      const isRender = request.method === 'POST' && ['/api/render', '/api/jobs'].includes(url.pathname);
      const isJob = request.method === 'GET' && url.pathname.match(/^\/api\/jobs\/([^/]+)$/);
      const isArtifact = request.method === 'GET' && url.pathname.match(/^\/api\/artifacts\/([^/]+)\/([^/]+)$/);
      if ((isRender || isJob || isArtifact) && !authorized(request)) {
        json(response, 401, { error: 'Unauthorized' }); return;
      }
      if (isRender) {
        const input = await bodyJson(request, maximumBytes);
        if (input.async === true) {
          const { id } = service.startRender(input);
          json(response, 202, publicResult(service, request, { id, status: 'running', url: `/api/jobs/${encodeURIComponent(id)}` }));
          return;
        }
        const result = await service.render(input);
        json(response, 200, publicResult(service, request, result)); return;
      }
      if (isJob) {
        const result = service.getJob(decodeURIComponent(isJob[1]));
        json(response, 200, publicResult(service, request, result)); return;
      }
      if (isArtifact) {
        const artifact = service.getArtifact(decodeURIComponent(isArtifact[1]), decodeURIComponent(isArtifact[2]));
        response.writeHead(200, {
          'content-type': artifact.mimeType,
          'content-length': artifact.bytes,
          'content-disposition': `attachment; filename="${artifact.filename.replaceAll('"', '')}"`,
          'cache-control': 'no-store',
        });
        const stream = createReadStream(artifact.path);
        stream.on('error', () => response.destroy());
        stream.pipe(response); return;
      }
      json(response, 404, { error: 'Not found' });
    } catch (error) {
      if (!response.headersSent) json(response, error.statusCode || 500, {
        error: String(error.message || error), ...(error.jobId ? { job_id: error.jobId } : {}),
      });
      else response.end();
    }
  });
  const port = Number(options.port ?? process.env.PORT ?? 8124);
  const host = options.host || process.env.HOST || '0.0.0.0';
  await new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolvePromise);
  });
  return { server, port: server.address().port, host };
}
