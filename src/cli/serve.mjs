#!/usr/bin/env node
/** Small static preview server; binds to all interfaces for container previews. */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const root = resolve(process.argv[2] || '.');
const port = Number(process.env.PORT || process.argv[3] || 8080);
const types = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.json':'application/json', '.png':'image/png', '.css':'text/css', '.md':'text/markdown' };
createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const path = resolve(root, `.${pathname === '/' ? '/examples/preview.html' : pathname}`);
    if (!path.startsWith(root + sep) && path !== root) { res.writeHead(403); res.end('Forbidden'); return; }
    const data = await readFile(path);
    res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream', 'access-control-allow-origin': '*' });
    res.end(data);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(port, '0.0.0.0', () => console.log(`Godly Frames preview: http://0.0.0.0:${port}/`));
