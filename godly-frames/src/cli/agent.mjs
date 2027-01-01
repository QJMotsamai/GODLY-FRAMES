#!/usr/bin/env node
import { RenderService } from '../agent/service.mjs';
import { startHttpServer } from '../agent/http.mjs';
import { startMcpServer } from '../agent/mcp.mjs';

const mode = process.argv[2] || 'http';
const service = new RenderService();

if (mode === 'http') {
  const { port, host } = await startHttpServer(service);
  console.log(`Godly Frames Agent API listening on http://${host}:${port}`);
  console.log('POST /api/render · GET /api/health · GET /api/artifacts/:job/:file');
} else if (mode === 'mcp') {
  startMcpServer(service);
  console.error('Godly Frames Agent MCP server listening on stdio');
} else {
  console.error('Usage: node src/cli/agent.mjs [http|mcp]');
  process.exitCode = 1;
}
