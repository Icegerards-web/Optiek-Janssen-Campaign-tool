/* The "buttons" ChatGPT gets
 * ------------------------------------------------------------
 * MCP (Model Context Protocol) is a standard way to give an AI assistant a list of tools. Each tool
 * has a name, a description in plain words, and a list of inputs. The assistant reads the
 * descriptions, decides by itself when a tool helps, and calls it; this server does the work and
 * answers with the result as text. The descriptions below are therefore written for the AI.
 */
import { z } from 'zod';
import { createRequire } from 'node:module';
import { BRAND, CHANNELS, STATUSES, THEMES, today, addDays, isDate } from './store.js';

const date = z.string().refine(isDate, 'Use the form YYYY-MM-DD');
const channel = z.enum(Object.keys(CHANNELS));
const status = z.enum(STATUSES);
const theme = z.enum(Object.keys(THEMES));

const ok = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 1) }] });
const fail = (e) => ({ isError: true, content: [{ type: 'text', text: String(e.message || e) }] });


const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const DELETE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

const OFF = 'The ChatGPT connection is switched off in the campaign tool. To switch it on: open the tool, ☰ menu → AI → tick "ChatGPT connection (MCP)". Tell the user this; do not retry.';

// The design tools are described once, in the tool's own js/design-tools.js (the chat window in the
// tool uses the same list). Their inputs are written as "JSON Schema"; this turns them into the zod
// format the MCP library wants.
function toZod(s) {
  let z0;
  if (s.enum) z0 = z.enum(s.enum.map(String));
  else if (s.type === 'string') z0 = z.string();
  else if (s.type === 'integer') { z0 = z.number().int(); if (s.minimum != null) z0 = z0.min(s.minimum); if (s.maximum != null) z0 = z0.max(s.maximum); }
  else if (s.type === 'number') z0 = z.number();
  else if (s.type === 'boolean') z0 = z.boolean();
  else if (s.type === 'array') z0 = z.array(toZod(s.items || {}));
  else if (s.type === 'object') z0 = z.object(shape(s));
  else z0 = z.any();
  if (s.enum && s.type === 'integer') z0 = z.union(s.enum.map((v) => z.literal(v)));
  return s.description ? z0.describe(s.description) : z0;
}
function shape(s) {
  const req = new Set(s.required || []);
  return Object.fromEntries(Object.entries(s.properties || {}).map(([k, v]) => [k, req.has(k) ? toZod(v) : toZod(v).optional()]));
}
let DESIGN_TOOLS = [];
try { DESIGN_TOOLS = createRequire(import.meta.url)('../js/design-tools.js'); } catch (e) { console.error('Design tools not found (keep mcp-server inside the tool folder):', e.message); }
export { DESIGN_TOOLS };

export function registerTools(server, store, bridge) {
  const wrap = (fn) => async (args) => {
    try {
      if (!(await store.allowed())) return fail(new Error(OFF));
      return ok(await fn(args || {}));
    } catch (e) { return fail(e); }
  };
  server.registerTool('get_overview', {
    title: 'Overview of the campaign tool',
    description: 'Start here. Returns today\'s date, the Optiek Janssen brand guide (tone, audience, colours, calls to action), the allowed channels/themes/statuses, the hashtag sets, and what is coming up in the next 14 days (campaigns, Reels, dated designs and open to-dos).',
    inputSchema: {},
    annotations: READ,
  }, wrap(async () => {
    const t = today(), soon = addDays(t, 14);
    const [plan, designs, todos, hashtagSets] = await Promise.all([
      store.listPlan({ from: t, to: soon, includePosted: false }), store.designs({ from: t, to: soon }), store.listTodos(), store.hashtagSets(),
    ]);
    return { today: t, brand: BRAND, channels: CHANNELS, themes: THEMES, statuses: STATUSES, hashtagSets, next14days: { plan, designs }, openTodos: todos };
  }));

  server.registerTool('list_plan', {
    title: 'List campaigns and Reels in the planner',
    description: 'Lists the campaigns and Reels in the Planner calendar, sorted by start date. Optionally only those overlapping a date range.',
    inputSchema: { from: date.optional(), to: date.optional(), includePosted: z.boolean().optional().describe('Also show items with status "posted" (default true)') },
    annotations: READ,
  }, wrap((a) => store.listPlan(a)));

  server.registerTool('add_campaign', {
    title: 'Add a campaign to the planner',
    description: 'Adds a campaign to the Planner calendar. It appears in the tool within about 20 seconds. The designs themselves are made later in the tool with "Create the designs".',
    inputSchema: {
      title: z.string().min(1).max(80),
      start: date.describe('First day of the campaign'),
      end: date.optional().describe('Last day (default: start + 13 days)'),
      date: date.optional().describe('The key day, e.g. Mother\'s Day itself'),
      channels: z.array(channel).optional().describe('Where it will be posted (default post + story)'),
      headline: z.string().max(120).optional().describe('Headline for the designs, usually Dutch and in capitals. Use \\n for a line break.'),
      notes: z.string().max(2000).optional().describe('The idea, in a few sentences'),
      status: status.optional(),
      theme: theme.optional(),
    },
    annotations: WRITE,
  }, wrap((a) => store.addCampaign(a)));

  server.registerTool('add_reel', {
    title: 'Plan a Reel with a script',
    description: 'Adds a Reel (short vertical video) on one day in the Planner, with a filming script: a hook (first 2 seconds), shots, a closing line and who is in it.',
    inputSchema: {
      title: z.string().min(1).max(80),
      date,
      hook: z.string().max(200).optional().describe('What people see/hear in the first 2 seconds'),
      shots: z.array(z.string().max(300)).max(10).optional().describe('One line per shot'),
      close: z.string().max(200).optional().describe('Closing line / call to action'),
      who: z.string().max(100).optional().describe('Who is in it or films it'),
      notes: z.string().max(2000).optional(),
      theme: theme.optional(),
      status: status.optional(),
    },
    annotations: WRITE,
  }, wrap((a) => store.addReel(a)));

  server.registerTool('update_plan_item', {
    title: 'Change a campaign or Reel',
    description: 'Changes fields of an existing campaign or Reel in the Planner (use list_plan for the id). Only the fields you give are changed.',
    inputSchema: {
      id: z.string(),
      title: z.string().max(80).optional(), start: date.optional(), end: date.optional(), date: date.optional(),
      channels: z.array(channel).optional(), headline: z.string().max(120).optional(), notes: z.string().max(2000).optional(),
      status: status.optional(), theme: theme.optional(),
      script: z.object({ hook: z.string().optional(), shots: z.array(z.string()).optional(), close: z.string().optional(), who: z.string().optional(), filmed: z.boolean().optional() }).optional().describe('Only for Reels'),
    },
    annotations: WRITE,
  }, wrap(({ id, ...rest }) => store.updatePlanItem(id, rest)));

  server.registerTool('delete_plan_item', {
    title: 'Delete a campaign or Reel',
    description: 'Removes a campaign or Reel from the Planner on every computer. Designs already made for it are kept. Only do this when the user clearly asks.',
    inputSchema: { id: z.string() },
    annotations: DELETE,
  }, wrap(({ id }) => store.deletePlanItem(id)));

  server.registerTool('list_designs', {
    title: 'List the designs (posts, stories, flyers)',
    description: 'Lists the pages of all designs in the tool with their planned post date, status (todo/ready/posted) and theme. Read only: designs are edited in the tool itself.',
    inputSchema: { from: date.optional(), to: date.optional() },
    annotations: READ,
  }, wrap((a) => store.designs(a)));

  server.registerTool('list_todos', {
    title: 'List the team to-do list',
    description: 'Lists the ideas and tasks on the Planner\'s to-do list.',
    inputSchema: { includeDone: z.boolean().optional() },
    annotations: READ,
  }, wrap((a) => store.listTodos(a)));

  server.registerTool('add_todo', {
    title: 'Add to the to-do list',
    description: 'Adds an idea or task to the team to-do list in the Planner.',
    inputSchema: { title: z.string().min(1).max(120), text: z.string().max(2000).optional(), by: z.string().max(40).optional().describe('Name shown under "Added by" (default ChatGPT)') },
    annotations: WRITE,
  }, wrap((a) => store.addTodo(a)));

  server.registerTool('update_todo', {
    title: 'Change or tick off a to-do',
    description: 'Changes the name or description of a to-do item, or ticks it off (done: true).',
    inputSchema: { id: z.string(), title: z.string().max(120).optional(), text: z.string().max(2000).optional(), done: z.boolean().optional() },
    annotations: WRITE,
  }, wrap(({ id, ...rest }) => store.updateTodo(id, rest)));

  server.registerTool('save_hashtag_set', {
    title: 'Create or change a hashtag set',
    description: 'Creates a new hashtag set for the Caption panel, or changes one (give its id from get_overview). Tags are one string separated by spaces, each starting with #.',
    inputSchema: { id: z.string().optional(), name: z.string().max(40).optional(), tags: z.string().max(500).optional() },
    annotations: WRITE,
  }, wrap((a) => store.saveHashtagSet(a)));

  // Design tools: passed on to the open tool in the browser through the bridge
  for (const d of DESIGN_TOOLS) {
    const readOnly = /^(get|list|render)_/.test(d.name);
    server.registerTool(d.name, {
      title: d.name.replace(/_/g, ' '),
      description: d.description + ' (Works while the campaign tool is open on the computer that runs the helper.)',
      inputSchema: shape(d.params),
      annotations: readOnly ? READ : d.name === 'delete_element' ? DELETE : WRITE,
    }, async (args) => {
      try {
        if (!(await store.allowed())) return fail(new Error(OFF));
        if (!bridge) throw new Error('Design tools are not available in this mode.');
        const out = await bridge.call(d.name, args);
        if (out && out.error) return fail(new Error(out.error));
        const { __image, ...rest } = out && !Array.isArray(out) ? out : { list: out };
        const data = Array.isArray(out) ? out : rest;
        const content = [];
        const m = typeof __image === 'string' && __image.match(/^data:(image\/[a-z]+);base64,(.+)$/);
        if (m) content.push({ type: 'image', mimeType: m[1], data: m[2] });
        content.push({ type: 'text', text: JSON.stringify(data, null, 1) });
        return { content };
      } catch (e) { return fail(e); }
    });
  }
}
