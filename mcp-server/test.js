/* Quick check: starts the server on a temporary copy of a shared folder and calls every tool.
 * Run with: npm test */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oj-'));
const cfgFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'oj-cfg-')), 'config.json');
const t0 = Date.now() - 1000;
fs.writeFileSync(path.join(dir, 'planner.json'), JSON.stringify({
  items: [{ id: 'c1', title: 'Moederdag', start: '2099-05-01', end: '2099-05-10', date: null, channels: ['post'], status: 'planned', updated: t0 }],
  deleted: {}, todos: [{ id: 't1', title: 'Foto winkel', text: '', photo: 'data:image/jpeg;base64,AAAA', by: 'Ice', done: false, created: t0, updated: t0 }], todosDeleted: {},
}));
fs.writeFileSync(path.join(dir, 'captions.json'), JSON.stringify({ sets: [{ id: 'hs-local', name: 'Lokaal', tags: '#geleen', updated: 1 }], deleted: {} }));
fs.writeFileSync(path.join(dir, 'campaign-j1.meta.json'), JSON.stringify({ id: 'j1', name: 'Zomer', updated: t0, pages: [{ id: 'p1', name: 'Post', w: 2160, h: 2880, slices: 1, postDate: '2099-05-03', status: 'todo', thumb: 'x' }] }));

const port = 18000 + Math.floor(Math.random() * 1000);
const proc = spawn(process.execPath, ['server.js', '--folder', dir, '--port', String(port)], { cwd: path.dirname(new URL(import.meta.url).pathname), env: Object.assign({}, process.env, { OJ_CONFIG: cfgFile }), stdio: ['ignore', 'ignore', 'pipe'] });
let errText = ''; proc.stderr.on('data', (d) => { errText += d; });
await new Promise((r, j) => { const t = setInterval(() => { if (errText.includes('running')) { clearInterval(t); r(); } if (proc.exitCode != null) { clearInterval(t); j(new Error(errText)); } }, 50); });
const secret = JSON.parse(fs.readFileSync(cfgFile, 'utf8')).secret;

try {
  const bad = await fetch(`http://127.0.0.1:${port}/mcp/wrong`, { method: 'POST' });
  assert.equal(bad.status, 404, 'a wrong secret must be refused');

  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp/${secret}`)));
  const call = async (name, args = {}) => { const r = await client.callTool({ name, arguments: args }); if (r.isError) throw new Error(r.content[0].text); return JSON.parse(r.content[0].text); };

  const off = await client.callTool({ name: 'list_plan', arguments: {} });
  assert.ok(off.isError && off.content[0].text.includes('switched off'), 'tools must refuse until the switch in the tool is on');
  fs.writeFileSync(path.join(dir, 'ai-settings.json'), JSON.stringify({ chatgpt: true, updated: Date.now() }));

  const { tools } = await client.listTools();
  console.log('tools:', tools.map((t) => t.name).join(', '));

  const ov = await call('get_overview');
  assert.ok(ov.brand && ov.today);
  assert.equal(ov.openTodos[0].hasPhoto, true); assert.equal(ov.openTodos[0].photo, undefined);

  const c = await call('add_campaign', { title: 'Oogmeting week', start: '2099-06-01', channels: ['post', 'reel'], theme: 'expert' });
  assert.equal(c.end, '2099-06-14');
  const r = await call('add_reel', { title: 'Wist je dat', date: '2099-06-05', hook: 'Hoe vaak knipper jij?', shots: ['close-up oog'] });
  assert.equal(r.kind, 'reel');
  await call('update_plan_item', { id: r.id, date: '2099-06-06', script: { who: 'Ice' } });
  await call('delete_plan_item', { id: 'c1' });
  const plan = await call('list_plan', {});
  assert.deepEqual(plan.map((x) => x.title), ['Oogmeting week', 'Wist je dat']);
  assert.equal(plan[1].start, '2099-06-06'); assert.equal(plan[1].script.who, 'Ice'); assert.equal(plan[1].script.hook, 'Hoe vaak knipper jij?');

  const td = await call('add_todo', { title: 'Nieuwe merkfoto\'s' });
  await call('update_todo', { id: 't1', done: true });
  assert.equal((await call('list_todos')).length, 1);
  await call('save_hashtag_set', { name: 'Kids', tags: '#kinderbril' });
  assert.equal((await call('list_designs', { from: '2099-05-01' }))[0].campaign, 'Zomer');

  const bad2 = await client.callTool({ name: 'update_todo', arguments: { id: 'nope', done: true } });
  assert.ok(bad2.isError);

  // the file must still be in the format the browser expects, with the photo kept
  const file = JSON.parse(fs.readFileSync(path.join(dir, 'planner.json'), 'utf8'));
  assert.ok(file.deleted.c1 > t0);
  assert.equal(file.todos.find((x) => x.id === 't1').photo, 'data:image/jpeg;base64,AAAA');
  assert.ok(file.todos.find((x) => x.id === td.id).updated > t0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'captions.json'), 'utf8')).sets.length, 2);
  // design tools: without an open tool they explain what to do
  const noTool = await client.callTool({ name: 'render_page', arguments: {} });
  assert.ok(noTool.isError && noTool.content[0].text.includes('not open'), 'design tools must explain that the tool is not open');
  // a pretend browser: the tool tells where to find the bridge in mcp-bridge.json
  const br = JSON.parse(fs.readFileSync(path.join(dir, 'mcp-bridge.json'), 'utf8'));
  assert.equal(br.port, port);
  const base = `http://127.0.0.1:${port}/bridge/${br.token}`;
  assert.equal((await fetch(`http://127.0.0.1:${port}/bridge/wrong/next`)).status, 404);
  let browserSaw = null;
  const browser = (async () => {
    for (let i = 0; i < 2; i++) {
      const r = await fetch(`${base}/next`);
      assert.equal(r.headers.get('access-control-allow-origin'), '*');
      if (r.status === 204) continue;
      const job = await r.json(); browserSaw = job;
      const result = job.name === 'render_page' ? { page: 'Post', __image: 'data:image/jpeg;base64,/9j/AAAA' } : { error: 'nope' };
      await fetch(`${base}/result`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ id: job.id, result }) });
      return;
    }
  })();
  await new Promise((r) => setTimeout(r, 100)); // the browser is now waiting for a job
  const img = await client.callTool({ name: 'render_page', arguments: { maxSize: 800 } });
  await browser;
  assert.equal(browserSaw.args.maxSize, 800);
  assert.equal(img.content[0].type, 'image'); assert.equal(img.content[0].data, '/9j/AAAA');
  assert.equal(JSON.parse(img.content[1].text).page, 'Post');
  assert.ok(tools.some((t) => t.name === 'new_design' && t.inputSchema.properties.format.enum.includes('story')));

  fs.writeFileSync(path.join(dir, 'ai-settings.json'), JSON.stringify({ chatgpt: false, updated: Date.now() }));
  assert.ok((await client.callTool({ name: 'add_todo', arguments: { title: 'x' } })).isError, 'switching off must work right away');
  console.log('All checks passed');
  await client.close();
} finally { proc.kill(); }
