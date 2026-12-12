#!/usr/bin/env node
/* Optiek Janssen MCP server
 * ------------------------------------------------------------
 * A small program that runs on a computer that has the shared folder (for example the shop PC
 * with OneDrive). It lets an AI assistant such as ChatGPT or Claude read and change the planner,
 * the to-do list and the hashtag sets, by reading and writing the same files the tool uses.
 *
 *   node server.js --folder "C:\Users\...\OneDrive\Optiek Janssen\Campagnes"   first time
 *   node server.js                                                            after that
 *   node server.js --stdio                                                    for Claude Desktop
 *
 * The first run saves the folder, a port and a secret in config.json next to this file.
 * The address ChatGPT uses contains that secret (/mcp/<secret>), so only someone who knows the
 * full address can use it. Treat that address like a password.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Store } from './store.js';
import { registerTools } from './tools.js';
import { Bridge, cors } from './bridge.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const CONFIG = process.env.OJ_CONFIG || path.join(here, 'config.json'); // OJ_CONFIG: only used by the self-test
const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const stdio = args.includes('--stdio');
// In stdio mode the MCP messages go over stdout, so everything else must go to stderr.
const log = (...a) => console.error(...a);

let config = {};
try { config = JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch (_) { /* first run */ }
if (arg('--folder')) config.folder = arg('--folder');
if (arg('--port')) config.port = Number(arg('--port'));
if (process.env.OJ_FOLDER) config.folder = process.env.OJ_FOLDER;
config.port = config.port || 8787;
config.secret = config.secret || crypto.randomBytes(24).toString('base64url');
config.bridgeToken = config.bridgeToken || crypto.randomBytes(18).toString('base64url'); // separate password for the browser bridge
if (!config.folder) {
  log('\nWhich shared folder should I use? Start me once like this:\n');
  log('  node server.js --folder "C:\\Users\\you\\OneDrive\\Optiek Janssen\\Campagnes"\n');
  log('(the same folder you chose in the tool under ☰ → Share between computers)\n');
  process.exit(1);
}
fs.writeFileSync(CONFIG, JSON.stringify(config, null, 2));

const store = new Store(config.folder);
try { await store.check(); } catch (e) { log('\n' + e.message + '\n'); process.exit(1); }

// Tell the tool in the browser where to find the bridge. It reads this file from the shared folder.
const bridge = new Bridge();
try { await store.writeJSON('mcp-bridge.json', { port: config.port, token: config.bridgeToken, updated: Date.now() }); } catch (e) { log('Could not write mcp-bridge.json:', e.message); }

function makeServer() {
  const server = new McpServer(
    { name: 'optiek-janssen-campaigns', version: '1.0.0' },
    { instructions: 'Tools for the Optiek Janssen campaign tool (an optician in Geleen, NL). Call get_overview first. Social media copy is in Dutch unless asked otherwise. Dates are YYYY-MM-DD. Changes show up in the tool within about 20 seconds.' },
  );
  registerTools(server, store, bridge);
  return server;
}

const route = `/mcp/${config.secret}`, bridgeRoute = `/bridge/${config.bridgeToken}`;
async function readBody(req) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 50e6) throw new Error('too big'); chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}
const httpServer = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('Optiek Janssen MCP server is running.'); }
  // the bridge to the tool in the browser
  if (url.pathname.startsWith(bridgeRoute + '/')) {
    if (req.method === 'OPTIONS') { res.writeHead(204, cors()); return res.end(); }
    if (url.pathname === bridgeRoute + '/next' && req.method === 'GET') return bridge.next(res);
    if (url.pathname === bridgeRoute + '/result' && req.method === 'POST') {
      try { bridge.result(JSON.parse(await readBody(req))); } catch (_) { /* ignore broken answers */ }
      res.writeHead(204, cors()); return res.end();
    }
  }
  if (stdio || url.pathname !== route) { res.writeHead(404); return res.end(); }
  // "Stateless": every request gets a fresh server object. Nothing is kept in memory between
  // requests, which keeps it simple and lets it survive restarts without ChatGPT noticing.
  const server = makeServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { transport.close(); server.close(); });
  try {
    let body;
    if (req.method === 'POST') { const t = await readBody(req); body = JSON.parse(t || 'null'); }
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (e) {
    log('Request failed:', e.message);
    if (!res.headersSent) { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32700, message: 'Bad request' }, id: null })); }
  }
});
httpServer.on('error', (e) => log(e.code === 'EADDRINUSE' ? `Port ${config.port} is already in use (is the helper already running?). Design tools need it.` : e.message));
httpServer.listen(config.port, '127.0.0.1', () => {
  if (stdio) return;
  log('\n  Optiek Janssen MCP server is running');
  log(`  Shared folder: ${config.folder}`);
  log(`  Local address: http://localhost:${config.port}${route}`);
  log('\n  For ChatGPT, start the tunnel (see README) and use:');
  log(`  https://<your-tunnel-address>${route}`);
  log('\n  For design tools, keep the campaign tool open in the browser on this computer.');
  log('  Keep this window open. Close it (or press Ctrl+C) to stop.\n');
});

if (stdio) {
  await makeServer().connect(new StdioServerTransport());
  log(`Optiek Janssen MCP server (stdio) using ${config.folder}`);
}
