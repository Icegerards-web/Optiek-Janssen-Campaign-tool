/* The shared folder, seen from outside the browser
 * ------------------------------------------------------------
 * The campaign tool already writes its planner, to-do list and hashtag sets as plain JSON files
 * into the shared folder (OneDrive / Google Drive / Dropbox). This file reads and changes those
 * same files, following the same rules the browser uses:
 *
 *   - every item has an "updated" time stamp; when two versions meet, the newest wins
 *   - a deleted item is remembered under "deleted" (id -> time), so other computers delete it too
 *
 * So when ChatGPT adds a campaign here, the tool in the browser sees a new item with a fresh time
 * stamp on its next check (every 20 seconds) and simply takes it over. Nothing in the browser
 * had to change for that to work.
 *
 * Writing is done "safely": first to a temporary file, then renamed over the real one. A rename is
 * one single step for the computer, so the browser never reads a half-written file.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

export const CHANNELS = {
  post: 'Instagram / Facebook post',
  story: 'Story (Instagram / Facebook)',
  carousel: 'Carousel post',
  reel: 'Reel / TikTok cover',
  google: 'Google Business post',
  a5: 'Flyer A5',
  a4: 'Poster A4 (shop window)',
};
export const STATUSES = ['idea', 'planned', 'designing', 'ready', 'posted'];
export const THEMES = {
  humor: 'Humor & sketches',
  family: 'The family (70 years)',
  only: 'Only here (exclusive brands)',
  customers: 'Customers',
  expert: 'Expertise',
  sale: 'Sale & holidays',
};
const COLORS = ['#0062A4', '#3F86D4', '#E0A458', '#9A6A33', '#2e9d63', '#c0392b', '#8e44ad', '#5b6577'];

export const BRAND = {
  shop: 'Optiek Janssen, an optician in Geleen (South Limburg, NL). Family business for 70 years, three generations, with eyewear brands you won\'t find elsewhere in the region.',
  audience: 'Mostly 18 to 35, from Geleen, Sittard and surroundings.',
  goal: 'Make people curious and get them to book an eye test.',
  tone: 'Dutch, personal, light, informal "je" form, no advertising speak, at most 1 emoji.',
  location: 'Optiek Janssen, Geleen',
  website: 'www.optiekjanssen.nl',
  colors: { logoBlue: '#0062A4', headlineBlue: '#235A96', lightBlue: '#3F86D4', gold: '#E0A458', bronze: '#9A6A33', cream: '#FBF7F1' },
  callsToAction: [
    'Maak een afspraak via de link in onze bio',
    'Plan je oogmeting via www.optiekjanssen.nl',
    'Kom langs in onze winkel in Geleen',
    'Stuur ons een DM met je vraag',
    'Tag iemand die dit moet zien',
    'Bewaar deze post voor later',
  ],
};

const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => iso(new Date());
export const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return iso(new Date(y, m - 1, d + n)); };
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export class Store {
  constructor(folder) {
    this.folder = folder;
    this.queue = Promise.resolve(); // one change at a time, so two quick requests can't overwrite each other
  }

  file(name) { return path.join(this.folder, name); }

  async readJSON(name, fallback) {
    try { return JSON.parse(await fs.readFile(this.file(name), 'utf8')); } catch (e) {
      if (e.code === 'ENOENT') return fallback;
      throw new Error(`Could not read ${name}: ${e.message}`);
    }
  }

  async writeJSON(name, data) {
    const tmp = this.file(`.${name}.${process.pid}.tmp`);
    await fs.writeFile(tmp, JSON.stringify(data));
    await fs.rename(tmp, this.file(name));
  }

  // Read a file, let `fn` change it, write it back. Runs one at a time.
  change(name, fallback, fn) {
    const run = this.queue.then(async () => {
      const data = await this.readJSON(name, fallback);
      const result = await fn(data);
      await this.writeJSON(name, data);
      return result;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  async check() {
    const st = await fs.stat(this.folder).catch(() => null);
    if (!st || !st.isDirectory()) throw new Error(`The shared folder "${this.folder}" was not found. Check the path in config.json.`);
  }

  /* ---------- the on/off switch ----------
   * The tool's ☰ menu → AI → "ChatGPT connection" writes ai-settings.json into the shared folder.
   * It's read again before every tool call, so switching it off works right away. Off (or no file
   * yet) means every tool refuses. */
  async allowed() {
    const s = await this.readJSON('ai-settings.json', null).catch(() => null);
    return !!(s && s.chatgpt);
  }

  /* ---------- planner.json: campaigns, Reels and the to-do list ---------- */
  emptyPlanner() { return { items: [], deleted: {}, todos: [], todosDeleted: {} }; }
  async planner() {
    const p = await this.readJSON('planner.json', this.emptyPlanner());
    return Object.assign(this.emptyPlanner(), p);
  }

  async listPlan({ from, to, includePosted = true } = {}) {
    const { items } = await this.planner();
    return items
      .filter((c) => (!from || c.end >= from) && (!to || c.start <= to) && (includePosted || c.status !== 'posted'))
      .sort((a, b) => (a.start < b.start ? -1 : 1));
  }

  addCampaign(o) {
    return this.change('planner.json', this.emptyPlanner(), (p) => {
      p.items = p.items || [];
      const start = o.start || today();
      const c = {
        id: uid('c'), title: o.title || 'New campaign', start, end: o.end || addDays(start, 13), date: o.date || null,
        channels: o.channels?.length ? o.channels : ['post', 'story'], status: o.status || 'idea',
        color: COLORS[p.items.length % COLORS.length], headline: o.headline || '', notes: o.notes || '',
        tpl: 'question', suggestion: null, theme: o.theme || null, updated: Date.now(),
      };
      if (c.end < c.start) c.end = c.start;
      p.items.push(c);
      return c;
    });
  }

  addReel(o) {
    return this.change('planner.json', this.emptyPlanner(), (p) => {
      p.items = p.items || [];
      const d = o.date || today();
      const c = {
        id: uid('c'), title: o.title || 'Reel', start: d, end: d, date: d, channels: ['reel'], status: o.status || 'idea',
        color: COLORS[p.items.length % COLORS.length], headline: o.headline || '', notes: o.notes || '', tpl: 'r-cover',
        suggestion: null, theme: o.theme || null, kind: 'reel',
        script: { hook: o.hook || '', shots: o.shots?.length ? o.shots : ['', '', ''], close: o.close || 'Maak een afspraak via www.optiekjanssen.nl', who: o.who || '', filmed: false },
        updated: Date.now(),
      };
      p.items.push(c);
      return c;
    });
  }

  updatePlanItem(id, changes) {
    return this.change('planner.json', this.emptyPlanner(), (p) => {
      const c = (p.items || []).find((x) => x.id === id);
      if (!c) throw new Error(`No campaign or Reel with id "${id}". Use list_plan to see the ids.`);
      const { script, ...rest } = changes;
      for (const [k, v] of Object.entries(rest)) if (v !== undefined) c[k] = v;
      if (script && c.kind === 'reel') c.script = Object.assign({}, c.script, Object.fromEntries(Object.entries(script).filter(([, v]) => v !== undefined)));
      if (c.kind === 'reel' && rest.date) { c.start = c.end = rest.date; }
      if (c.end < c.start) c.end = c.start;
      c.updated = Date.now();
      return c;
    });
  }

  deletePlanItem(id) {
    return this.change('planner.json', this.emptyPlanner(), (p) => {
      const c = (p.items || []).find((x) => x.id === id);
      if (!c) throw new Error(`No campaign or Reel with id "${id}".`);
      p.items = p.items.filter((x) => x.id !== id);
      p.deleted = p.deleted || {}; p.deleted[id] = Date.now();
      return c;
    });
  }

  async listTodos({ includeDone = false } = {}) {
    const { todos } = await this.planner();
    return todos.filter((t) => includeDone || !t.done).map(todoOut);
  }

  addTodo(o) {
    return this.change('planner.json', this.emptyPlanner(), (p) => {
      p.todos = p.todos || [];
      const t = { id: uid('t'), title: (o.title || '').slice(0, 120), text: o.text || '', photo: null, by: o.by || 'ChatGPT', done: false, created: Date.now(), updated: Date.now() };
      p.todos.unshift(t);
      return todoOut(t);
    });
  }

  updateTodo(id, changes) {
    return this.change('planner.json', this.emptyPlanner(), (p) => {
      const t = (p.todos || []).find((x) => x.id === id);
      if (!t) throw new Error(`No to-do item with id "${id}". Use list_todos to see the ids.`);
      if (changes.title !== undefined) t.title = changes.title;
      if (changes.text !== undefined) t.text = changes.text;
      if (changes.done !== undefined) { t.done = changes.done; t.doneAt = changes.done ? Date.now() : null; }
      t.updated = Date.now();
      return todoOut(t);
    });
  }

  /* ---------- captions.json: hashtag sets ---------- */
  async hashtagSets() {
    const c = await this.readJSON('captions.json', { sets: [], deleted: {} });
    return (c.sets || []).map(({ id, name, tags }) => ({ id, name, tags }));
  }

  saveHashtagSet({ id, name, tags }) {
    return this.change('captions.json', { sets: [], deleted: {} }, (c) => {
      c.sets = c.sets || [];
      let s = id && c.sets.find((x) => x.id === id);
      if (!s) { s = { id: id || uid('hs') }; c.sets.push(s); }
      if (name !== undefined) s.name = name;
      if (tags !== undefined) s.tags = tags;
      s.updated = Date.now();
      return { id: s.id, name: s.name, tags: s.tags };
    });
  }

  /* ---------- campaign-*.meta.json: the designs (read only) ---------- */
  // The designs themselves (with photos) are big files that only the browser edits. Their small
  // summaries are enough to answer "what is planned and what is finished?".
  async designs({ from, to } = {}) {
    const names = (await fs.readdir(this.folder)).filter((n) => /^campaign-.+\.meta\.json$/.test(n));
    const out = [];
    for (const n of names) {
      const id = n.slice(9, -10);
      if (await fs.stat(this.file(`campaign-${id}.deleted`)).catch(() => null)) continue;
      const m = await this.readJSON(n, null); if (!m) continue;
      for (const pg of m.pages || []) {
        if ((from || to) && !pg.postDate) continue;
        if (from && pg.postDate < from) continue;
        if (to && pg.postDate > to) continue;
        out.push({
          campaign: m.name, campaignId: m.id, pageId: pg.id, page: pg.name, size: `${pg.w}x${pg.h}`, slides: pg.slices || 1,
          postDate: pg.postDate || null, status: pg.status || 'todo', theme: pg.theme || null, reel: pg.reel || null, planItemId: pg.campaignId || null,
        });
      }
    }
    return out.sort((a, b) => ((a.postDate || '9') < (b.postDate || '9') ? -1 : 1));
  }
}

// Pictures in to-do items are stored as long text; ChatGPT doesn't need to see those.
function todoOut(t) {
  const { photo, ...rest } = t;
  return Object.assign(rest, { hasPhoto: !!photo });
}
