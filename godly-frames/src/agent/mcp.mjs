import { readFileSync } from 'node:fs';

const PROTOCOL_VERSION = '2024-11-05';

const renderSchema = {
  type: 'object',
  properties: {
    repo_url: { type: 'string', description: 'Git URL to clone; use instead of repo_path or files' },
    repo_path: { type: 'string', description: 'Local repository directory allowed by GODLY_ALLOWED_REPO_ROOTS' },
    files: {
      type: 'object',
      description: 'Optional object mapping safe relative paths to text or {base64: "..."} contents',
      additionalProperties: true,
    },
    entry: { type: 'string', description: 'HTML composition or scene JSON/JavaScript entry point; optional for audio-only MP3' },
    kind: { type: 'string', enum: ['html', 'scene'] },
    format: { type: 'string', enum: ['mp4', 'gif', 'mp3', 'png'], default: 'mp4' },
    fps: { type: 'number', default: 10 },
    duration: { type: 'number', default: 1 },
    frames: { type: 'number' },
    width: { type: 'number', default: 320 },
    height: { type: 'number', default: 180 },
    mode: { type: 'string', enum: ['raster', 'path'], default: 'raster' },
    audio: { type: 'string', description: 'Required audio input for MP3; optionally mux audio into MP4' },
    async: { type: 'boolean', description: 'Return a job immediately instead of waiting for completion' },
  },
  required: ['format'],
};

function toolResult(value, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    structuredContent: value,
    ...(isError ? { isError: true } : {}),
  };
}

/** Start a newline-delimited JSON-RPC MCP stdio server. */
export function startMcpServer(service, options = {}) {
  const input = options.input || process.stdin;
  const output = options.output || process.stdout;
  let buffer = '';
  let queue = Promise.resolve();
  const send = message => { output.write(`${JSON.stringify(message)}\n`); };
  const handle = async message => {
    const id = message.id;
    try {
      if (message.method === 'initialize') {
        if (id !== undefined) send({ jsonrpc: '2.0', id, result: {
          protocolVersion: message.params?.protocolVersion || PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: { name: 'godly-frames-agent', version: '1.0.0' },
        } });
        return;
      }
      if (message.method === 'notifications/initialized' || message.method === 'notifications/cancelled') return;
      if (message.method === 'ping') { if (id !== undefined) send({ jsonrpc: '2.0', id, result: {} }); return; }
      if (message.method === 'tools/list') {
        if (id !== undefined) send({ jsonrpc: '2.0', id, result: { tools: [
          { name: 'render', description: 'Render a Godly scene or HTML composition and return a downloadable artifact', inputSchema: renderSchema },
          { name: 'get_artifact', description: 'Get metadata, a download URL, or base64 bytes for a completed artifact', inputSchema: {
            type: 'object',
            properties: {
              job_id: { type: 'string' }, filename: { type: 'string' },
              include_base64: { type: 'boolean', description: 'Include artifact bytes as base64 for stdio-only clients' },
            },
            required: ['job_id', 'filename'],
          } },
          { name: 'get_job', description: 'Get the status of a render job', inputSchema: {
            type: 'object', properties: { job_id: { type: 'string' } }, required: ['job_id'],
          } },
        ] } }); return;
      }
      if (message.method === 'tools/call') {
        const name = message.params?.name;
        const args = message.params?.arguments || {};
        try {
          let result;
          if (name === 'render') {
            if (args.async === true) {
              const { id: jobId } = service.startRender(args);
              result = { ...service.getJob(jobId), status_url: `/api/jobs/${encodeURIComponent(jobId)}` };
            } else {
              const rendered = await service.render(args);
              const { artifact_path, ...publicResult } = rendered;
              result = publicResult;
            }
          } else if (name === 'get_artifact') {
            const artifact = service.getArtifact(args.job_id, args.filename);
            const { path, ...publicArtifact } = artifact;
            result = publicArtifact;
            if (args.include_base64 === true) {
              const bytes = readFileSync(path);
              result = { ...publicArtifact, encoding: 'base64', content: bytes.toString('base64') };
            }
          } else if (name === 'get_job') result = service.getJob(args.job_id);
          else throw new Error(`Unknown tool: ${name}`);
          if (id !== undefined) send({ jsonrpc: '2.0', id, result: toolResult(result) });
        } catch (error) {
          if (id !== undefined) send({ jsonrpc: '2.0', id, result: toolResult({ error: String(error.message || error) }, true) });
        }
        return;
      }
      if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${message.method}` } });
    } catch (error) {
      if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32603, message: String(error.message || error) } });
    }
  };
  input.setEncoding('utf8');
  input.on('data', chunk => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).trim(); buffer = buffer.slice(newline + 1);
      if (!line) continue;
      queue = queue.then(async () => {
        let message;
        try { message = JSON.parse(line); }
        catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); return; }
        await handle(message);
      });
    }
  });
  return { input, output, whenIdle: () => queue };
}
