import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const FORMATS = new Set(['mp4', 'gif', 'mp3', 'png']);
const MIME_TYPES = {
  mp4: 'video/mp4', gif: 'image/gif', mp3: 'audio/mpeg', png: 'application/zip',
};
const MAX_BODY_FILES = 100;
const MAX_TEXT_FILE_BYTES = 1000000;
const MAX_BINARY_FILE_BYTES = 8000000;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Create a ZIP using stored (already compressed) PNG entries; no zip binary needed. */
function zipFiles(directory) {
  const names = readdirSync(directory).filter(name => statSync(join(directory, name)).isFile()).sort();
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const name of names) {
    const data = readFileSync(join(directory, name));
    const nameBytes = Buffer.from(name);
    const checksum = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBytes, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

function badRequest(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function positiveNumber(value, name, fallback, maximum = Number.MAX_SAFE_INTEGER) {
  const result = value === undefined ? fallback : Number(value);
  if (!Number.isFinite(result) || result <= 0 || result > maximum) {
    throw badRequest(`${name} must be greater than 0 and no more than ${maximum}`);
  }
  return result;
}

function safeRelative(value, name = 'path') {
  if (typeof value !== 'string' || !value.trim()) throw badRequest(`${name} is required`);
  const normalized = value.replaceAll('\\', '/');
  if (
    normalized.includes('\0') || isAbsolute(normalized) || /^[a-zA-Z]:\//.test(normalized)
    || normalized.split('/').some(part => part === '..' || part === '')
  ) {
    throw badRequest(`${name} must be a safe relative path`);
  }
  return normalized;
}

function inside(root, candidate) {
  const rel = relative(root, candidate);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

function realInside(root, candidate) {
  if (!inside(root, candidate)) throw badRequest(`Path is outside the allowed repository root: ${candidate}`);
  if (!existsSync(candidate)) throw badRequest(`Path does not exist: ${candidate}`);
  const realRoot = realpathSync(root);
  const realCandidate = realpathSync(candidate);
  if (!inside(realRoot, realCandidate)) throw badRequest('Path resolves outside the allowed repository root');
  return realCandidate;
}

function fileBuffer(name, contents) {
  if (typeof contents === 'string') {
    if (Buffer.byteLength(contents) > MAX_TEXT_FILE_BYTES) throw badRequest(`contents of ${name} exceed 1 MB`);
    return Buffer.from(contents);
  }
  if (contents && typeof contents === 'object' && !Array.isArray(contents)) {
    const encoded = contents.base64 ?? (contents.encoding === 'base64' ? contents.data : undefined);
    if (typeof encoded === 'string') {
      const data = Buffer.from(encoded, 'base64');
      if (data.length > MAX_BINARY_FILE_BYTES) throw badRequest(`binary file ${name} exceeds 8 MB`);
      return data;
    }
  }
  throw badRequest(`contents of ${name} must be text or an object with base64 data`);
}

function run(command, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timeoutMs = options.timeoutMs || 300000;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      reject(new Error(`${command} timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on('data', chunk => { if (stdout.length < 1000000) stdout += chunk.toString(); });
    child.stderr.on('data', chunk => { if (stderr.length < 1000000) stderr += chunk.toString(); });
    child.on('error', error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`Could not start ${command}: ${error.message}`));
    });
    child.on('close', code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) resolvePromise({ stdout, stderr });
      else reject(new Error(`${command} exited ${code}: ${(stderr || stdout).trim().slice(-3000)}`));
    });
  });
}

/** Platform-neutral rendering service shared by the HTTP and MCP adapters. */
export class RenderService {
  constructor(options = {}) {
    const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
    this.godlyRoot = resolve(options.godlyRoot || packageRoot);
    this.cliPath = join(this.godlyRoot, 'src/cli/godly.mjs');
    this.nodePath = options.nodePath || process.execPath;
    this.ffmpegPath = options.ffmpegPath || process.env.GODLY_FFMPEG_PATH || process.env.FFMPEG_PATH || 'ffmpeg';
    this.browserPath = options.browserPath || process.env.GODLY_BROWSER_PATH || process.env.CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH || null;
    this.workRoot = resolve(options.workRoot || process.env.GODLY_WORK_DIR || join(tmpdir(), 'godly-agent'));
    const roots = options.allowedRoots || (process.env.GODLY_ALLOWED_REPO_ROOTS
      ? process.env.GODLY_ALLOWED_REPO_ROOTS.split(delimiter).filter(Boolean)
      : [this.workRoot]);
    this.allowedRoots = roots.map(root => resolve(root));
    this.publicBaseUrl = options.publicBaseUrl || process.env.GODLY_PUBLIC_BASE_URL || null;
    this.noSandbox = options.noSandbox ?? process.env.GODLY_NO_SANDBOX === '1';
    this.jobsRoot = join(this.workRoot, 'jobs');
    mkdirSync(this.jobsRoot, { recursive: true });
  }

  health() {
    return {
      ok: true,
      service: 'godly-frames-agent',
      node: process.version,
      formats: [...FORMATS],
      asyncJobs: true,
      browserConfigured: Boolean(this.browserPath),
      ffmpeg: this.ffmpegPath,
      publicBaseUrl: this.publicBaseUrl,
      workRoot: this.workRoot,
    };
  }

  artifactUrl(jobId, filename) {
    const path = `/api/artifacts/${encodeURIComponent(jobId)}/${encodeURIComponent(filename)}`;
    return this.publicBaseUrl ? new URL(path, this.publicBaseUrl).toString() : path;
  }

  normalizeRequest(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw badRequest('Request body must be an object');
    const format = String(input.format || 'mp4').toLowerCase();
    if (!FORMATS.has(format)) throw badRequest(`format must be one of: ${[...FORMATS].join(', ')}`);
    const entryValue = input.entry ?? input.composition ?? input.scene ?? null;
    if (entryValue !== null && typeof entryValue !== 'string') throw badRequest('entry must be a string');
    const entry = entryValue?.trim() || null;
    if (!entry && format !== 'mp3') throw badRequest('entry is required except for audio-only MP3 renders');
    if (entry && !isAbsolute(entry)) safeRelative(entry, 'entry');
    const kind = entry ? (input.kind || (['.html', '.htm'].includes(extname(entry).toLowerCase()) ? 'html' : 'scene')) : null;
    if (kind && !['html', 'scene'].includes(kind)) throw badRequest('kind must be html or scene');
    if (!entry && input.kind) throw badRequest('kind requires an entry');
    const fps = positiveNumber(input.fps, 'fps', 10, 240);
    const duration = positiveNumber(input.duration, 'duration', 1, 3600);
    const frames = format === 'mp3' ? 0 : positiveNumber(input.frames, 'frames', Math.round(fps * duration), 3600);
    if (format !== 'mp3' && !Number.isInteger(frames)) throw badRequest('frames must be an integer');
    const width = positiveNumber(input.width, 'width', 320, 4096);
    const height = positiveNumber(input.height, 'height', 180, 4096);
    if (format !== 'mp3' && (!Number.isInteger(width) || !Number.isInteger(height))) throw badRequest('width and height must be integers');
    const mode = input.mode || 'raster';
    if (!['raster', 'path'].includes(mode)) throw badRequest('mode must be raster or path');
    const repoUrl = input.repo_url || input.repoUrl || null;
    const repoPath = input.repo_path || input.repoPath || null;
    const files = input.files || null;
    if (repoUrl && (repoPath || files)) throw badRequest('Use only one of repo_url, repo_path, or files');
    if (repoPath && files) throw badRequest('Use only one of repo_path or files');
    if (!repoUrl && !repoPath && !files) throw badRequest('Supply repo_url, repo_path, or files');
    if (repoUrl) {
      if (typeof repoUrl !== 'string') throw badRequest('repo_url must be a string');
      let parsed;
      try { parsed = new URL(repoUrl); } catch { throw badRequest('repo_url must be a valid URL'); }
      if (!['https:', 'http:', 'git:', 'ssh:'].includes(parsed.protocol)) throw badRequest('repo_url must use https, http, git, or ssh');
    }
    if (repoPath) {
      if (typeof repoPath !== 'string') throw badRequest('repo_path must be a string');
      const requested = resolve(repoPath);
      if (!this.allowedRoots.some(root => inside(root, requested))) {
        throw badRequest('repo_path is outside GODLY_ALLOWED_REPO_ROOTS');
      }
    }
    if (files) {
      if (typeof files !== 'object' || Array.isArray(files)) throw badRequest('files must be an object of relative paths to contents');
      const names = Object.keys(files);
      if (!names.length || names.length > MAX_BODY_FILES) throw badRequest(`files must contain 1–${MAX_BODY_FILES} files`);
      for (const [name, contents] of Object.entries(files)) {
        safeRelative(name, 'file name');
        fileBuffer(name, contents);
      }
    }
    const audio = input.audio || null;
    if (audio !== null && typeof audio !== 'string') throw badRequest('audio must be a repository-relative path');
    if (audio && !isAbsolute(audio)) safeRelative(audio, 'audio');
    if (format === 'mp3' && !audio) throw badRequest('MP3 requires an audio input file; Godly does not synthesize audio');
    return {
      format, entry, kind, fps, duration, frames, width, height, mode,
      repoUrl, repoPath, files, audio,
    };
  }

  /** Create a persistent job and start rendering without blocking the caller. */
  startRender(input) {
    const request = this.normalizeRequest(input);
    const id = randomUUID();
    const jobRoot = join(this.jobsRoot, id);
    const repoDir = join(jobRoot, 'repo');
    const framesDir = join(jobRoot, 'frames');
    const artifactsDir = join(jobRoot, 'artifacts');
    const tempDir = join(jobRoot, 'tmp');
    mkdirSync(repoDir, { recursive: true });
    mkdirSync(framesDir, { recursive: true });
    mkdirSync(artifactsDir, { recursive: true });
    mkdirSync(tempDir, { recursive: true });
    const job = { id, status: 'running', format: request.format, entry: request.entry, createdAt: new Date().toISOString() };
    const writeJob = () => writeFileSync(join(jobRoot, 'job.json'), JSON.stringify(job, null, 2));
    writeJob();

    const execute = async () => {
      try {
        let sourceRoot;
        if (request.repoUrl) {
          rmSync(repoDir, { recursive: true, force: true });
          await run('git', ['clone', '--depth', '1', '--', request.repoUrl, repoDir], {
            cwd: jobRoot, env: { GIT_TERMINAL_PROMPT: '0' },
          });
          sourceRoot = realpathSync(repoDir);
        } else if (request.repoPath) {
          const requested = resolve(request.repoPath);
          const allowedRoot = this.allowedRoots.find(root => inside(root, requested));
          if (!allowedRoot) throw badRequest('repo_path is outside GODLY_ALLOWED_REPO_ROOTS');
          sourceRoot = realInside(allowedRoot, requested);
        } else {
          for (const [name, contents] of Object.entries(request.files)) {
            const destination = resolve(repoDir, safeRelative(name, 'file name'));
            if (!inside(repoDir, destination)) throw badRequest('Invalid file path');
            mkdirSync(dirname(destination), { recursive: true });
            writeFileSync(destination, fileBuffer(name, contents));
          }
          sourceRoot = realpathSync(repoDir);
        }
        let audioPath = null;
        if (request.audio) {
          audioPath = isAbsolute(request.audio)
            ? realInside(sourceRoot, resolve(request.audio))
            : realInside(sourceRoot, resolve(sourceRoot, safeRelative(request.audio, 'audio')));
        }
        if (request.format === 'mp3') {
          await run(this.ffmpegPath, ['-y', '-i', audioPath, '-vn', '-c:a', 'libmp3lame', '-q:a', '4', join(artifactsDir, 'render.mp3')]);
        } else {
          const entryPath = isAbsolute(request.entry)
            ? realInside(sourceRoot, resolve(request.entry))
            : realInside(sourceRoot, resolve(sourceRoot, safeRelative(request.entry, 'entry')));
          if (request.kind === 'html' && !this.browserPath) {
            throw badRequest('HTML capture requires GODLY_BROWSER_PATH or --browser configuration');
          }
          if (request.kind === 'html') {
            const args = [
              this.cliPath, 'capture', entryPath, '--out', framesDir,
              '--fps', String(request.fps), '--duration', String(request.duration), '--frames', String(request.frames),
              '--width', String(request.width), '--height', String(request.height), '--temp', tempDir,
              '--serve-root', sourceRoot,
            ];
            args.push('--browser', this.browserPath);
            if (this.noSandbox) args.push('--no-sandbox');
            await run(this.nodePath, args, { cwd: sourceRoot, env: { TMPDIR: tempDir } });
          } else {
            await run(this.nodePath, [
              this.cliPath, 'render', entryPath, '--out', framesDir,
              '--fps', String(request.fps), '--duration', String(request.duration), '--frames', String(request.frames),
              '--width', String(request.width), '--height', String(request.height), '--mode', request.mode,
            ], { cwd: sourceRoot });
          }
          const pngs = readdirSync(framesDir).filter(name => name.endsWith('.png')).sort();
          if (pngs.length !== request.frames) {
            throw new Error(`Renderer produced ${pngs.length} PNG frames; expected ${request.frames}`);
          }
          const filename = request.format === 'png' ? 'frames.zip' : `render.${request.format}`;
          const output = join(artifactsDir, filename);
          if (request.format === 'png') {
            writeFileSync(output, zipFiles(framesDir));
          } else {
            const args = ['-y', '-framerate', String(request.fps), '-pattern_type', 'glob', '-i', join(framesDir, '*.png')];
            if (request.format === 'mp4' && audioPath) args.push('-i', audioPath);
            if (request.format === 'mp4') args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart');
            if (request.format === 'gif') args.push('-loop', '0');
            if (request.format === 'mp4' && audioPath) args.push('-c:a', 'aac', '-shortest');
            args.push(output);
            await run(this.ffmpegPath, args);
          }
        }
        const filename = request.format === 'png' ? 'frames.zip' : `render.${request.format}`;
        const output = join(artifactsDir, filename);
        const bytes = statSync(output).size;
        if (!bytes) throw new Error('Renderer produced an empty artifact');
        Object.assign(job, {
          status: 'completed', filename, bytes, mimeType: MIME_TYPES[request.format],
          url: this.artifactUrl(id, filename), completedAt: new Date().toISOString(),
        });
        writeJob();
        return { ...job, artifact_path: output, frames: request.frames };
      } catch (error) {
        job.status = 'failed';
        job.error = String(error.message || error);
        writeJob();
        error.jobId = id;
        throw error;
      }
    };

    const promise = execute();
    // Async HTTP callers poll the persisted job; prevent an unhandled rejection
    // when nobody awaits the promise directly.
    promise.catch(() => {});
    return { id, job, promise };
  }

  async render(input) {
    const { promise } = this.startRender(input);
    return promise;
  }

  getJob(id) {
    if (typeof id !== 'string' || !/^[a-f0-9-]+$/i.test(id)) throw badRequest('Invalid job id');
    const path = join(this.jobsRoot, id, 'job.json');
    if (!existsSync(path)) {
      const error = new Error('Job not found'); error.statusCode = 404; throw error;
    }
    const job = JSON.parse(readFileSync(path, 'utf8'));
    if (job.filename) job.url = this.artifactUrl(id, job.filename);
    return job;
  }

  getArtifact(jobId, filename) {
    const job = this.getJob(jobId);
    if (
      typeof filename !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(filename)
      || filename.includes('..') || filename !== job.filename
    ) {
      throw badRequest('Invalid artifact filename');
    }
    const artifactsDir = join(this.jobsRoot, jobId, 'artifacts');
    const path = resolve(artifactsDir, filename);
    if (job.status !== 'completed' || !inside(artifactsDir, path) || !existsSync(path) || !statSync(path).isFile()) {
      const error = new Error('Artifact not found'); error.statusCode = 404; throw error;
    }
    const realArtifactsDir = realpathSync(artifactsDir);
    if (!inside(realArtifactsDir, realpathSync(path))) {
      const error = new Error('Artifact not found'); error.statusCode = 404; throw error;
    }
    const extension = extname(filename).toLowerCase();
    const mimeType = extension === '.mp4' ? MIME_TYPES.mp4 : extension === '.gif' ? MIME_TYPES.gif : extension === '.mp3' ? MIME_TYPES.mp3 : 'application/zip';
    return { path, filename, mimeType, bytes: statSync(path).size, url: this.artifactUrl(jobId, filename) };
  }
}
