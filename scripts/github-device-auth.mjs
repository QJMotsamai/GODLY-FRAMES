#!/usr/bin/env node
/**
 * GitHub device-login authorization for pushing GODLY-FRAMES.
 *
 * Uses GitHub's public device-flow OAuth client (the same one GitHub CLI uses),
 * so there is nothing to register first. Run:
 *
 *   node scripts/github-device-auth.mjs --push
 *
 * It prints a short user code and https://github.com/login/device. Paste the
 * code there; this process polls until you approve, stores the token in
 * `$GH_CONFIG_DIR/hosts.yml` (mode 0600, where `gh` reads it), and pushes HEAD
 * without ever putting the token in the repository or the remote URL.
 *
 * Alternatives:
 *   --client-id <id>          use your own OAuth App / GitHub App client id
 *   --device-code <code>      poll a device code already requested
 *   --store-only              store GH_TOKEN / GITHUB_TOKEN and optionally --push
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

// GitHub CLI's public OAuth App client id (an OAuth App, not a GitHub App):
// its device-flow tokens carry classic OAuth scopes and can push over HTTPS.
// Copilot's `Iv1.b507a08c87ecfe98` is a GitHub App whose `ghu_` tokens ignore
// scopes and are rejected for git pushes.
const DEFAULT_CLIENT_ID = '178c6fc778ccc68e1d6a';
const SCOPES = 'repo read:org gist';
const DEVICE_ENDPOINT = 'https://github.com/login/device/code';
const TOKEN_ENDPOINT = 'https://github.com/login/oauth/access_token';
function resolveConfigDir() {
  if (process.env.GH_CONFIG_DIR) return resolve(process.env.GH_CONFIG_DIR);
  const standard = resolve(homedir(), '.config', 'gh');
  try {
    const parent = dirname(standard);
    if (existsSync(parent) && !statSync(parent).isDirectory()) {
      // Some sandboxes mount ~/.config as a file; use a private directory instead.
      return resolve(homedir(), '.godly-gh');
    }
  } catch { /* fall through to standard path */ }
  return standard;
}
const CONFIG_DIR = resolveConfigDir();
const HOSTS_FILE = resolve(CONFIG_DIR, 'hosts.yml');

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) opts[key] = true;
      else { opts[key] = next; i++; }
    } else opts._.push(a);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const repoRoot = resolve(opts._[0] || process.cwd());
const clientId = opts['client-id'] || process.env.GODLY_GITHUB_CLIENT_ID || DEFAULT_CLIENT_ID;

function git(args, extra = []) {
  return execFileSync('git', [...extra, ...args], {
    cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function remoteToHttps(url) {
  const m = String(url || '').match(/github\.com[:/]([^/]+)\/([^/.]+)(?:\.git)?$/i);
  if (!m) throw new Error(`origin is not a GitHub remote: ${url}`);
  return { owner: m[1], repo: m[2], https: `https://github.com/${m[1]}/${m[2]}.git` };
}

function writeHosts(token, login) {
  mkdirSync(CONFIG_DIR, { recursive: true });
  const existing = existsSync(HOSTS_FILE) ? readFileSync(HOSTS_FILE, 'utf8') : '';
  const cleaned = existing
    .split('\n')
    .filter(line => !/^\s*oauth_token:\s*gh[pousr_]/.test(line))
    .join('\n')
    .replace(/\n{2,}/g, '\n')
    .trimEnd();
  const block = [
    'github.com:',
    `    oauth_token: ${token}`,
    `    user: ${login}`,
    '    git_protocol: https',
  ].join('\n');
  writeFileSync(HOSTS_FILE, cleaned ? `${cleaned}\n${block}\n` : `${block}\n`, { mode: 0o600 });
  return HOSTS_FILE;
}

async function githubJson(path, init = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'godly-frames-device-auth',
      ...(init.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`GitHub ${path}: ${res.status} ${body.message || ''}`);
  return body;
}

function pollForToken(deviceCode, interval, expiresIn) {
  const deadline = Date.now() + expiresIn * 1000;
  return new Promise((resolvePromise, reject) => {
    const tick = async () => {
      try {
        const res = await fetch(TOKEN_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            client_id: clientId,
            device_code: deviceCode,
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          }),
        });
        const body = await res.json();
        if (body.access_token) return resolvePromise(body.access_token);
        if (body.error === 'authorization_pending') {
          if (Date.now() > deadline) return reject(new Error('device code expired before authorization'));
          return setTimeout(tick, interval * 1000);
        }
        if (body.error === 'slow_down') return setTimeout(tick, (interval + 5) * 1000);
        return reject(new Error(`token endpoint: ${body.error} ${body.error_description || ''}`));
      } catch (error) { return reject(error); }
    };
    tick();
  });
}

function pushHead(token) {
  const auth = Buffer.from(`x-access-token:${token}`).toString('base64');
  try {
    return git(['push', 'origin', 'HEAD'], ['-c', `http.extraheader=AUTHORIZATION: basic ${auth}`]);
  } catch (error) {
    const redacted = String(error.stderr || error.message).replaceAll(auth, '[REDACTED]');
    throw new Error(`git push failed: ${redacted.trim()}`);
  }
}

async function tokenScopes(token) {
  const res = await fetch('https://api.github.com/user', {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'godly-frames-device-auth' },
  });
  return res.headers.get('x-oauth-scopes');
}

async function main() {
  const remote = remoteToHttps(git(['remote', 'get-url', 'origin']).trim());
  console.log(JSON.stringify({ repository: `${remote.owner}/${remote.repo}`, remote: remote.https }));

  let token;
  if (opts['store-only']) {
    token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
    if (!token) throw new Error('--store-only needs GH_TOKEN (or GITHUB_TOKEN)');
  } else {
    let device;
    if (opts['device-code']) {
      device = {
        device_code: opts['device-code'],
        interval: Number(opts.interval || 5),
        expires_in: Number(opts['expires-in'] || 900),
        user_code: opts['user-code'] || '(already displayed)',
        verification_uri: 'https://github.com/login/device',
      };
    } else {
      const body = new URLSearchParams({ client_id: clientId, scope: SCOPES });
      const res = await fetch(DEVICE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body,
      });
      if (!res.ok) throw new Error(`device code request failed: ${res.status} ${await res.text()}`);
      device = await res.json();
    }
    console.log([
      '',
      '====================================================',
      `  Open  ${device.verification_uri}`,
      `  Paste code  ${device.user_code}`,
      `  Expires in  ${Math.round(device.expires_in / 60)} minutes`,
      '====================================================',
      '',
    ].join('\n'));
    if (opts['request-only']) {
      console.log(`Then run:  node scripts/github-device-auth.mjs --device-code ${device.device_code} --interval ${device.interval || 5} --expires-in ${device.expires_in}${opts.push ? ' --push' : ''}`);
      return;
    }
    console.log('Waiting for authorization...');
    token = await pollForToken(device.device_code, device.interval || 5, device.expires_in);
  }

  const user = await githubJson('/user', { headers: { Authorization: `Bearer ${token}` } });
  const scopes = await tokenScopes(token);
  if (scopes !== null && !/\b(repo|public_repo)\b/.test(scopes)) {
    throw new Error(`token has no repository scope (x-oauth-scopes: "${scopes}"); re-authorize with a device-flow OAuth App that grants repo`);
  }
  const hostsFile = writeHosts(token, user.login);
  console.log(JSON.stringify({ ok: true, login: user.login, scopes, hostsFile }, null, 2));

  if (opts.push) {
    console.log(pushHead(token).trimEnd() || 'push complete');
    console.log(JSON.stringify({ ok: true, pushed: 'HEAD', remote: remote.https }));
  } else {
    console.log(`Push with:  git -C ${repoRoot} push origin HEAD`);
  }
}

main().catch(error => {
  console.error(`github-device-auth: ${error.message}`);
  if (process.env.DEBUG) console.error(error.stack);
  process.exitCode = 1;
});
