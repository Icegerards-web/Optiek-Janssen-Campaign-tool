/* AI assistant (chat window inside the tool)
 * ------------------------------------------------------------
 * A chat panel on the right where you can ask an AI to plan campaigns, write captions, add
 * to-dos and so on, and it does it directly in the tool.
 *
 * How it works:
 *   1. You type a message. The tool sends it to the AI you chose (OpenAI or Google Gemini),
 *      together with a list of "tools" it may use: add_campaign, set_caption, and so on. Each tool
 *      is a name, a description and the inputs it needs.
 *   2. The AI answers either with text, or with "please run tool X with these inputs".
 *   3. The tool runs it here in your browser (exactly as if you clicked the buttons), and sends the
 *      result back. The AI can then call another tool or write its answer. That loop repeats until
 *      it answers with text.
 *
 * The API key
 *   An API is separate from a ChatGPT Plus / Gemini Pro subscription. OpenAI's is paid per use
 *   (key from platform.openai.com); Gemini has a free tier (key from aistudio.google.com).
 *   The key is only kept in this browser (localStorage) and only sent to that company. Nothing else leaves the computer, except what you type and what the AI asks for
 *   through the tools (for example the list of planned campaigns).
 */
'use strict';
const Chat = (() => {
  /* Two AI providers. Each has its own key and model, both stored only in this browser. */
  const PROVIDERS = {
    openai: {
      name: 'OpenAI (ChatGPT)', keyHint: 'sk-…',
      // Cheaper "everyday" models first. The list from your account decides what's really available.
      preferred: ['gpt-6.2-sol', 'gpt-6-luna', 'gpt-5.6-luna', 'gpt-5.4-mini', 'gpt-5-mini', 'gpt-4.1-mini', 'gpt-4o-mini'],
    },
    gemini: {
      name: 'Google Gemini', keyHint: 'AIza…',
      // Flash models are fast and on Google's free tier
      preferred: ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3-flash', 'gemini-2.5-flash'],
    },
  };
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || sessionStorage.getItem(k) || ''; localStorage.setItem(k, v); } catch (_) { return ''; } return v; };
  let provider = store('oj-ai-provider') || 'openai';
  if (!PROVIDERS[provider]) provider = 'openai';
  const keyName = () => `oj-${provider}-key`, modelName = () => `oj-${provider}-model`;
  let key = '', model = '', models = [];
  const loadProvider = () => { key = store(keyName()); model = store(modelName()); models = []; resetChat(); };
  // Conversation memory: OpenAI keeps it on its side (we only keep the id of the last answer),
  // for Gemini we keep the whole conversation here and send it each time.
  let lastId = null, contents = [];
  function resetChat() { lastId = null; contents = []; }
  let busy = false, panel = null, log = null, input = null, seePage = null;
  loadProvider();

  /* Keys in the shared folder (OneDrive)
   * With "Use on all computers" ticked, the key is also written to ai-keys.json in the shared folder,
   * so every computer connected to that folder can use it without typing it again. The tool reads
   * that file when you open the chat. The chosen AI and model travel along.
   * Good to know: anyone who can open the shared folder (also on the OneDrive website, or someone
   * it's shared with) can read the key there. That folder is never put on GitHub. */
  const KEYS_FILE = 'ai-keys.json';
  let sharedKeys = null; // what's in the shared folder, once read
  const sharedOn = () => !!(window.Shared && Shared.connected());
  async function loadSharedKeys(follow = true) {
    if (!sharedOn()) return false;
    const s = await Shared.readSetting(KEYS_FILE).catch(() => null);
    if (!s || !s.keys) return false;
    sharedKeys = s;
    // No key on this computer for the chosen AI? Then follow the AI that has a key in the shared folder.
    if (follow && !key && !s.keys[provider]?.key && PROVIDERS[s.provider] && s.keys[s.provider]?.key) { provider = s.provider; store('oj-ai-provider', provider); loadProvider(); }
    const k = s.keys[provider];
    if (k?.key && !key) { key = k.key; if (!model && k.model) model = k.model; models = []; }
    return !!key;
  }
  async function saveSharedKey(k, m) {
    const s = (await Shared.readSetting(KEYS_FILE).catch(() => null)) || { keys: {} };
    s.keys = s.keys || {};
    if (k) s.keys[provider] = { key: k, model: m || '' }; else delete s.keys[provider];
    s.provider = k ? provider : Object.keys(s.keys)[0] || null;
    s.updated = Date.now();
    await Shared.writeSetting(KEYS_FILE, s);
    sharedKeys = s;
  }
  const keyIsShared = () => !!(sharedKeys?.keys?.[provider]?.key && sharedKeys.keys[provider].key === key);

  /* ---------- the tools the AI may use ---------- */
  const S = (props, required = []) => ({ type: 'object', properties: props, required, additionalProperties: false });
  const str = (description) => ({ type: 'string', description });
  const date = (description = 'YYYY-MM-DD') => ({ type: 'string', description });
  const chans = { type: 'array', items: { type: 'string', enum: ['post', 'story', 'carousel', 'reel', 'google', 'a5', 'a4'] } };
  const statusE = { type: 'string', enum: ['idea', 'planned', 'designing', 'ready', 'posted'] };
  const themeE = () => ({ type: 'string', enum: THEMES.map((x) => x.k) });
  const trimTodo = (t) => { const { photo, ...r } = t; return Object.assign(r, { hasPhoto: !!photo }); };
  const todayS = () => new Date().toISOString().slice(0, 10);

  const TOOLS = {
    get_overview: {
      d: 'Today\'s date, the themes, hashtag sets, and what is planned in the next 14 days.',
      p: S({}),
      run: () => {
        const t = todayS(), soon = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
        return {
          today: t, themes: THEMES.map((x) => ({ id: x.k, name: x.t })), hashtagSets: Captions.ai.sets(), callsToAction: Captions.ai.CTAS,
          plan: Planner.all().filter((c) => c.end >= t && c.start <= soon && c.status !== 'posted'),
          designs: Projects.posts().filter((x) => x.page.postDate >= t && x.page.postDate <= soon).map(designOut),
          openTodos: Planner.ai.todos().filter((x) => !x.done).map(trimTodo),
        };
      },
    },
    list_plan: {
      d: 'All campaigns and Reels in the Planner, optionally only those overlapping from..to.',
      p: S({ from: date(), to: date() }),
      run: (a) => Planner.all().filter((c) => (!a.from || c.end >= a.from) && (!a.to || c.start <= a.to)).sort((x, y) => (x.start < y.start ? -1 : 1)),
    },
    add_campaign: {
      d: 'Add a campaign to the Planner calendar.',
      p: S({ title: str('Short name'), start: date(), end: date('Last day (default start + 13 days)'), date: date('The key day, if any'), channels: chans, headline: str('Dutch headline for the designs, \\n for a new line'), notes: str('The idea'), status: statusE, theme: themeE() }, ['title', 'start']),
      run: (a) => Planner.ai.addCampaign(clean(a)),
    },
    add_reel: {
      d: 'Plan a Reel (short vertical video) on one day, with a filming script.',
      p: S({ title: str('Short name'), date: date(), hook: str('First 2 seconds'), shots: { type: 'array', items: { type: 'string' } }, close: str('Closing line'), who: str('Who is in it'), notes: str(''), theme: themeE() }, ['title', 'date']),
      run: (a) => { const { hook, shots, close, who, ...r } = clean(a); return Planner.ai.addReel(Object.assign(r, { script: clean({ hook, shots, close, who }) })); },
    },
    update_plan_item: {
      d: 'Change fields of a campaign or Reel (id from list_plan). Only given fields change.',
      p: S({ id: str(''), title: str(''), start: date(), end: date(), date: date(), channels: chans, headline: str(''), notes: str(''), status: statusE, theme: themeE(), script: S({ hook: str(''), shots: { type: 'array', items: { type: 'string' } }, close: str(''), who: str(''), filmed: { type: 'boolean' } }) }, ['id']),
      run: ({ id, ...a }) => Planner.ai.update(id, clean(a)) || { error: 'No item with that id' },
    },
    delete_plan_item: {
      d: 'Delete a campaign or Reel from the Planner. The user is asked to confirm.',
      p: S({ id: str('') }, ['id']),
      run: ({ id }) => {
        const c = Planner.find(id); if (!c) return { error: 'No item with that id' };
        if (!confirm(T('The assistant wants to delete this from the planner:') + `\n\n${c.title}`)) return { error: 'The user said no' };
        Planner.ai.remove(id); return { deleted: c.title };
      },
    },
    list_designs: {
      d: 'All designed pages (posts, stories, flyers) with their post date, status and theme.',
      p: S({ from: date(), to: date() }),
      run: (a) => Projects.index.flatMap((pr) => pr.pages.map((page) => ({ proj: pr, page })))
        .filter((x) => (!a.from || (x.page.postDate && x.page.postDate >= a.from)) && (!a.to || (x.page.postDate && x.page.postDate <= a.to))).map(designOut),
    },
    list_todos: { d: 'The team to-do list.', p: S({ includeDone: { type: 'boolean' } }), run: (a) => Planner.ai.todos().filter((x) => a.includeDone || !x.done).map(trimTodo) },
    add_todo: { d: 'Add an idea or task to the to-do list.', p: S({ title: str(''), text: str('') }, ['title']), run: (a) => trimTodo(Planner.ai.addTodo(Object.assign(clean(a), { by: 'AI' }))) },
    update_todo: { d: 'Change or tick off a to-do.', p: S({ id: str(''), title: str(''), text: str(''), done: { type: 'boolean' } }, ['id']), run: ({ id, ...a }) => { const t = Planner.ai.updateTodo(id, clean(a)); return t ? trimTodo(t) : { error: 'No to-do with that id' }; } },
    save_hashtag_set: { d: 'Create (no id) or change a hashtag set. tags: one string, space separated, each starting with #.', p: S({ id: str(''), name: str(''), tags: str('') }), run: (a) => Captions.ai.saveSet(clean(a)) },
    set_caption: {
      d: 'Fill in the caption of the open page. hook = first line (max 125 characters, makes people tap "more"), body = 2-4 short sentences, cta = call to action, tagSets = ids of hashtag sets to switch on, extraTags = extra hashtags, alt = image description. Only given fields change.',
      p: S({ hook: str(''), body: str(''), cta: str(''), tagSets: { type: 'array', items: { type: 'string' } }, extraTags: str(''), alt: str('') }),
      run: (a) => {
        const p = cur(); if (!p) return { error: 'No page open' };
        const c = Captions.ai.post(p), x = clean(a);
        for (const k of ['hook', 'body', 'cta', 'extraTags', 'alt']) if (x[k] !== undefined) c[k] = x[k];
        if (x.tagSets) c.tags = x.tagSets;
        commit(); renderAll();
        return { ok: true, caption: Captions.ai.captionText(p) };
      },
    },
  };
  const clean = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const designOut = ({ proj, page }) => ({ campaignId: proj.id, pageId: page.id, campaign: proj.name, page: page.name, size: `${page.w}x${page.h}`, postDate: page.postDate || null, status: page.status || 'todo', theme: page.theme || null, reel: page.reel || null });

  /* ---------- design tools (described in js/design-tools.js) ----------
   * These work on the Design screen exactly like the buttons do: they use the same functions
   * (newProject, applyTemplate, placePhoto, renderPage, …), so undo, saving and the shared folder
   * all keep working as usual. */
  const SIZES = {
    post: [2160, 2880, 'Instagram post'], square: [1080, 1080, 'Square post'], portrait: [1080, 1350, 'Instagram post (4:5)'], story: [1080, 1920, 'Story'],
    carousel: [2160, 2880, 'Carousel'], reel: [1080, 1920, 'Reel'], google: [1200, 900, 'Google Business post'], facebook: [1200, 630, 'Facebook post'],
    a6: [1240, 1748, 'A6 flyer'], a5: [1748, 2480, 'A5 flyer'], a4: [2480, 3508, 'A4 poster'], a3: [3508, 4961, 'A3 poster'],
  };
  const r0 = (n) => Math.round(n);
  const colorOf = (e) => (e.type === 'text' || e.type === 'shape' ? (e.fill?.color || (e.fill?.stops ? 'gradient' : null)) : e.type === 'wave' ? e.fill : null);
  function elOut(e) {
    const o = { id: e.id, type: e.type, name: elName(e), x: r0(e.x), y: r0(e.y), w: r0(e.w), h: r0(e.h) };
    if (e.type === 'text') Object.assign(o, { text: e.text, role: e.role || null, font: e.font, weight: e.weight, size: r0(e.size), align: e.align, color: colorOf(e) });
    if (e.type === 'image') Object.assign(o, { photo: e.imgId ? (e.imgId.startsWith('__logo') ? 'logo' : e.imgId) : 'EMPTY FRAME' });
    if (e.type === 'shape') Object.assign(o, { shape: e.shape, color: colorOf(e) });
    if (e.type === 'wave') Object.assign(o, { side: e.side });
    return o;
  }
  function pageOut() {
    const p = cur(); if (!p) return { error: 'No page open' };
    return {
      campaignId: state.id, campaign: state.name, pageIndex: state.current, pages: state.pages.length, pageId: p.id, page: p.name, width: p.w, height: p.h,
      slides: p.slices || 1, reel: p.reel || null, background: p.bg, theme: p.theme || null, postDate: p.postDate || null, status: p.status || 'todo',
      elements: p.elements.map(elOut), caption: Captions.ai.post(p),
    };
  }
  const allTemplates = () => [
    ...(window.MyTemplates ? MyTemplates.all() : TEMPLATES).map((t) => ({ id: t.id, name: T(t.name), kind: t.custom ? 'mine' : 'page' })),
    ...CAROUSEL_TEMPLATES.map((t) => ({ id: t.id, name: T(t.name), kind: 'carousel' })),
    ...REEL_TEMPLATES.map((t) => ({ id: t.id, name: T(t.name), kind: 'reel ' + t.reelPart })),
  ];
  function useTemplate(id) {
    const p = cur();
    if (p.slices > 1) {
      const t = CAROUSEL_TEMPLATES.find((x) => x.id === id); if (!t) throw new Error('Use a carousel template (c-…) on a carousel');
      p.elements = t.build(slideW(p), p.h, p.slices); commit(); renderAll(); return;
    }
    const t = findTemplate(id); if (!t || CAROUSEL_TEMPLATES.includes(t)) throw new Error('Unknown template id. Use list_templates.');
    applyTemplate(t, true);
  }
  function setHeadline(text) {
    const p = cur(); const texts = p.elements.filter((e) => e.type === 'text');
    const h = texts.find((e) => e.role === 'headline') || texts.sort((a, b) => b.size - a.size)[0];
    if (!h) return false;
    h.text = text; if (typeof fitTextToWidth === 'function') fitTextToWidth(h); return true;
  }
  const findEl = (id) => { const e = cur()?.elements.find((x) => x.id === id); if (!e) throw new Error('No element with that id on this page. Use get_current_page.'); return e; };
  function picture(page, max, type = 'image/jpeg') {
    const k = Math.min(1, max / Math.max(page.w, page.h));
    const c = document.createElement('canvas'); c.width = Math.round(page.w * k); c.height = Math.round(page.h * k);
    renderPage(c.getContext('2d'), page, k);
    return c.toDataURL(type, 0.85);
  }
  // Wait until the photos of the page are loaded, so a picture of it isn't missing them
  async function photosReady() {
    for (let i = 0; i < 40 && !Projects.imagesReady(cur()); i++) await new Promise((r) => setTimeout(r, 100));
  }
  const DESIGN = {
    list_templates: () => allTemplates(),
    async new_design(a) {
      const f = SIZES[a.format]; if (!f) throw new Error('Unknown format');
      const [w, h, label] = f;
      await newProject({ w, h, t: label, name: a.name || label, carousel: a.format === 'carousel' ? clamp(a.slides || 4, 2, 10) : undefined, reel: a.format === 'reel', headline: a.headline, postDate: a.postDate });
      if (a.template) useTemplate(a.template);
      if (a.headline && a.format !== 'reel') setHeadline(a.headline);
      if (a.theme) cur().theme = a.theme;
      commit(); renderAll(); await Projects.saveCurrent();
      return pageOut();
    },
    async open_design({ campaignId, pageId }) {
      const pr = Projects.entry(campaignId); if (!pr) throw new Error('No design with that campaignId. Use list_designs.');
      await openPage(campaignId, pageId || pr.pages[0]?.id);
      return pageOut();
    },
    add_page(a) {
      const f = SIZES[a.format]; if (!f || a.format === 'carousel' || a.format === 'reel') throw new Error('Use a single-page format here');
      const [w, h, label] = f;
      if (a.copyCurrent !== false) addPageAsFormat(w, h, `${cur().name} (${T(label)})`);
      else {
        const np = Object.assign(newPage(w, h, a.template || 'frame'), { name: T(label), campaignId: cur().campaignId });
        state.pages.splice(state.current + 1, 0, np); state.current++; selId = null; fitZoomIfSizeChanged(); commit(); renderAll();
      }
      return pageOut();
    },
    apply_template({ template }) { useTemplate(template); return pageOut(); },
    get_current_page: () => pageOut(),
    set_page_text({ id, text }) {
      const e = findEl(id); if (e.type !== 'text') throw new Error('That element is not a text');
      e.text = text; commit(); renderAll(); return elOut(e);
    },
    add_text(a) {
      const p = cur(), sw = slideW(p);
      const e = mkText(a.text, clean({ x: a.x ?? sw * 0.08, y: a.y ?? p.h * 0.1, w: a.w ?? sw * 0.84, size: a.size ?? Math.round(Math.min(sw, p.h) * 0.08), font: a.font, weight: a.weight, align: a.align }));
      if (a.color) e.fill = { type: 'solid', color: a.color };
      addElement(e); renderAll(); return elOut(e);
    },
    update_element(a) {
      const e = findEl(a.id);
      for (const k of ['x', 'y', 'w', 'h', 'size', 'font', 'weight', 'align', 'opacity', 'rot']) if (a[k] !== undefined && a[k] !== null) e[k] = a[k];
      if (a.color) { if (e.type === 'wave') e.fill = a.color; else e.fill = { type: 'solid', color: a.color }; }
      commit(); renderAll(); return elOut(e);
    },
    delete_element({ id }) {
      const e = findEl(id); cur().elements = cur().elements.filter((x) => x !== e);
      if (selId === id) selId = null; commit(); renderAll(); return { deleted: elOut(e) };
    },
    set_page_info(a) {
      const p = cur();
      if (a.name) p.name = a.name; if (a.background) p.bg = a.background; if (a.postDate !== undefined) p.postDate = a.postDate || null;
      if (a.status) p.status = a.status; if (a.theme) p.theme = a.theme;
      commit(); renderAll(); Projects.saveCurrent(); return pageOut();
    },
    list_photos: () => ({
      inbox: window.Inbox ? Inbox.ai.list() : [],
      inThisDesign: Object.keys(images).filter((id) => !id.startsWith('__')).map((id) => ({ photoId: id, onPage: cur().elements.some((e) => e.imgId === id) })),
    }),
    async place_photo(a) {
      let info;
      if (a.inboxFile) { info = window.Inbox && await Inbox.ai.use(a.inboxFile); if (!info) throw new Error('No photo with that name in the inbox. Use list_photos.'); }
      else if (a.photoId) { if (!images[a.photoId]) throw new Error('No photo with that id. Use list_photos.'); const im = getImg(a.photoId) || await loadImage(images[a.photoId]); info = { id: a.photoId, w: im.naturalWidth, h: im.naturalHeight }; }
      else throw new Error('Give inboxFile or photoId');
      const target = a.frameId ? findEl(a.frameId) : photoTarget();
      placePhoto(info, target); renderAll(); await photosReady();
      return pageOut();
    },
    async render_page(a) {
      await photosReady();
      const p = cur();
      return { page: p.name, width: p.w, height: p.h, __image: picture(p, a.maxSize || 1000) };
    },
    async export_page() {
      if (!(window.Shared && Shared.connected())) throw new Error('Exporting needs the shared folder to be connected in the tool.');
      await photosReady();
      const p = cur(), scale = exportScale(p, 1);
      if (!fitsOneCanvas(p, scale)) throw new Error('This page is too big to export from here. Use Export in the tool.');
      const blob = await pageBlob(p, scale, 'png');
      const name = `${safeName(state.name)}_${state.current + 1}_${safeName(p.name)}_${Math.round(p.w * scale)}x${Math.round(p.h * scale)}.png`;
      await Shared.writeFile('Exports', name, blob);
      p.exported = true; commit();
      return { saved: `Exports/${name}`, __image: picture(p, 600) };
    },
  };
  for (const d of window.DESIGN_TOOLS || []) TOOLS[d.name] = { d: d.description, p: d.params, run: DESIGN[d.name], image: !!d.image };

  const toolList = () => Object.entries(TOOLS).map(([name, t]) => ({ type: 'function', name, description: t.d, parameters: t.p, strict: false }));

  const instructions = () => [
    'You are the assistant inside the Optiek Janssen campaign tool. Optiek Janssen is an optician in Geleen (South Limburg, NL): a family business for 70 years, three generations, with eyewear brands you won\'t find elsewhere in the region.',
    'The tool makes social media posts, stories, Reels and flyers in the house style, and has a Planner calendar and a team to-do list. You can read and change those with your tools. Use them instead of telling the user to click around.',
    'Social media copy: Dutch, personal, light, informal "je" form, no advertising speak, at most 1 emoji. Audience mostly 18-35 from Geleen, Sittard and surroundings. Goal: curiosity and eye-test appointments. Website www.optiekjanssen.nl.',
    'Designs: start with get_current_page (or new_design / list_templates). Positions and sizes are in pixels of the real page. Keep headlines short and in the house style. After changing a design, call render_page once to look at it and fix what looks wrong (text off the page, overlapping, too small).',
    `Today is ${todayS()}. Answer in the language the user writes in (usually Dutch). Keep answers short. After changing something, say in one line what you did.`,
  ].join('\n');

  /* ---------- talking to the AI ---------- */
  // Every request gets a time limit, and the Stop button can cancel it. Without this, a request that
  // never gets an answer (bad connection, a firewall, a very slow model) leaves the chat on
  // "Thinking…" forever.
  const TIMEOUT = 90; // seconds per request
  let stopper = null;
  async function call(url, opts, which) {
    const ctl = new AbortController(); stopper = ctl;
    const timer = setTimeout(() => ctl.abort('timeout'), TIMEOUT * 1000);
    let r;
    try { r = await fetch(url, Object.assign({}, opts, { signal: ctl.signal })); } catch (e) {
      if (ctl.signal.aborted) throw new Error(ctl.signal.reason === 'timeout' ? T(`No answer within ${TIMEOUT} seconds. Try again, or choose a faster model under ⚙.`) : T('Stopped.'));
      throw new Error(T('Could not reach the AI. Check the internet connection.') + ` (${e.message})`);
    } finally { clearTimeout(timer); }
    const j = await r.json().catch(() => ({}));
    console.debug('[AI]', which, r.status, url.replace(/key=[^&]+/, 'key=…'), j); // F12 → Console shows what came back
    if (!r.ok) {
      const msg = j.error?.message || `HTTP ${r.status}`;
      if (r.status === 401 || r.status === 403 || /api key not valid|API_KEY_INVALID/i.test(msg)) throw new Error(T('The API key was not accepted. Check it under ⚙.'));
      if (r.status === 429) throw new Error(T(which === 'gemini' ? 'Google says: too many questions for now (free limit). Wait a minute and try again.' : 'OpenAI says: limit reached or no credit left.') + ` (${msg})`);
      throw new Error(msg);
    }
    return j;
  }
  // OpenAI: "Responses" API
  const OAI = 'https://api.openai.com/v1';
  const openai = (path, body) => call(OAI + path, {
    method: body ? 'POST' : 'GET',
    headers: Object.assign({ Authorization: `Bearer ${key}` }, body ? { 'Content-Type': 'application/json' } : {}),
    body: body ? JSON.stringify(body) : undefined,
  }, 'openai');
  // Gemini: Google's own "generateContent" API. The key goes in a header, not in the address.
  const GAPI = 'https://generativelanguage.googleapis.com/v1beta';
  const gemini = (path, body) => call(GAPI + path, {
    method: body ? 'POST' : 'GET',
    headers: Object.assign({ 'x-goog-api-key': key }, body ? { 'Content-Type': 'application/json' } : {}),
    body: body ? JSON.stringify(body) : undefined,
  }, 'gemini');

  async function loadModels() {
    if (provider === 'gemini') {
      const j = await gemini('/models?pageSize=1000');
      models = (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace(/^models\//, ''))
        .filter((id) => /^gemini-/.test(id) && !/(embedding|image|tts|audio|live|robotics|computer-use)/.test(id)).sort().reverse();
    } else {
      const j = await openai('/models');
      models = j.data.map((m) => m.id).filter((id) => /^(gpt-|o\d)/.test(id) && !/(audio|realtime|tts|transcribe|image|search|embedding|instruct|codex|preview)/.test(id)).sort();
    }
    if (!model || !models.includes(model)) {
      const pref = PROVIDERS[provider].preferred;
      model = pref.find((m) => models.includes(m)) || (provider === 'gemini' && models.find((m) => /flash/.test(m) && !/lite|preview|exp/.test(m))) || models[0] || '';
    }
    store(modelName(), model);
  }

  let status = null; // the "Thinking…" bubble, updated with what's happening and the seconds waited
  function progress(what) { if (status) status.dataset.what = what; tick(); }
  function tick() { if (!status) return; const sec = Math.round((Date.now() - status.started) / 1000); status.textContent = `${T(status.dataset.what || 'Thinking…')} ${sec >= 3 ? `(${sec} s)` : ''}`; }
  async function send(text) {
    if (busy || !text.trim()) return;
    if (!key) await loadSharedKeys();
    if (!key) return renderSettings();
    busy = true; setBusy(true);
    bubble('user', text);
    status = bubble('ai', T('Thinking…')); status.classList.add('wait'); status.started = Date.now();
    const clock = setInterval(tick, 1000);
    try {
      const picture = seePage?.checked && cur() ? pagePicture() : null;
      if (!model) await loadModels();
      const answer = await (provider === 'gemini' ? askGemini : askOpenAI)(text, picture);
      status.remove(); bubble('ai', answer || '…');
    } catch (e) {
      console.warn('[AI]', e);
      status.remove(); bubble('err', e.message || String(e));
      resetChat(); // start a fresh conversation, because the old one may be waiting for a tool answer
    } finally {
      clearInterval(clock); status = null; stopper = null;
      busy = false; setBusy(false);
    }
  }
  // Run one tool the AI asked for, and show a small line in the chat when it changed something
  async function runTool(name, args) {
    let out;
    progress(/^(get|list)_/.test(name) ? 'Looking in the tool…' : 'Making the change…');
    try { const t = TOOLS[name]; if (!t) throw new Error('Unknown tool'); out = await t.run(args || {}); } catch (e) { out = { error: e.message }; }
    if (out && out.__image) { // a picture of the page: show it in the chat instead of sending it back
      const img = el('img', { class: 'chatimg', src: out.__image, alt: '' }); log.append(img); log.scrollTop = log.scrollHeight;
      if (!noToolImages) pendingImages.push(out.__image); // and send it to the AI too, so it can check its own work
      out = Object.assign({}, out, { __image: undefined, note: noToolImages ? 'The picture is shown to the user in the chat.' : 'The picture is shown to the user in the chat, and attached for you after the tool results.' });
    }
    if (!/^(get|list|render)_/.test(name)) action(name, out);
    progress('Thinking…');
    return out;
  }
  // Used by the ChatGPT bridge below: same tools, but the picture goes back to ChatGPT
  async function runForBridge(name, args) {
    const t = TOOLS[name]; if (!t) return { error: `Unknown tool ${name}` };
    try { return await t.run(args || {}); } catch (e) { return { error: e.message }; }
  }
  // Pictures made by render_page / export_page are sent to the AI as an extra image after the tool
  // results, so it can look at the design and fix things. If a model refuses that, we retry once
  // without pictures and stop sending them for the rest of the session.
  let pendingImages = [], noToolImages = false;
  const takeImages = () => { const x = pendingImages; pendingImages = []; return x; };
  async function retryWithoutImages(go, strip) {
    try { return await go(); } catch (e) {
      if (noToolImages || !/image|inline|part|content/i.test(e.message)) throw e;
      noToolImages = true; strip(); return go();
    }
  }
  const tooMany = () => new Error(T('The assistant took too many steps and stopped. Try a smaller question.'));

  // Newer models "think" before they answer, which can take a minute or more per step. For this tool
  // short thinking is enough, so we ask for that. Models that don't know the setting answer with an
  // error; then we ask again without it and remember not to send it to that model.
  const noThinkSetting = new Set();
  function quickThinking(which) {
    if (noThinkSetting.has(model)) return null;
    if (which === 'gemini') return /gemini-[3-9]/.test(model) ? { thinkingLevel: 'low' } : /gemini-2\.5/.test(model) ? { thinkingBudget: 512 } : null;
    return /^(gpt-[5-9]|o\d)/.test(model) ? { effort: 'low' } : null;
  }
  async function retryWithoutThinking(go, strip) {
    try { return await go(); } catch (e) {
      if (!/think|reasoning/i.test(e.message) || noThinkSetting.has(model)) throw e;
      noThinkSetting.add(model); strip(); return go();
    }
  }
  // The loop: ask, run the tools the AI asks for, send the results back, until it answers in text.
  async function askOpenAI(text, picture) {
    const content = [{ type: 'input_text', text }];
    if (picture) content.push({ type: 'input_image', image_url: picture });
    let items = [{ role: 'user', content }];
    for (let round = 0; round < 10; round++) {
      const body = { model, instructions: instructions(), input: items, tools: toolList(), previous_response_id: lastId || undefined };
      const think = quickThinking('openai'); if (think) body.reasoning = think;
      const res = await retryWithoutImages(() => retryWithoutThinking(() => openai('/responses', body), () => delete body.reasoning),
        () => { body.input = body.input.filter((i) => !i.toolPicture); body.input.forEach((i) => delete i.toolPicture); });
      lastId = res.id;
      const calls = res.output.filter((o) => o.type === 'function_call');
      const said = res.output.filter((o) => o.type === 'message').flatMap((m) => m.content).filter((c) => c.type === 'output_text').map((c) => c.text).join('\n').trim();
      if (!calls.length) return said;
      if (said) bubble('ai', said);
      items = [];
      for (const c of calls) items.push({ type: 'function_call_output', call_id: c.call_id, output: JSON.stringify(await runTool(c.name, JSON.parse(c.arguments || '{}'))) });
      const pics = takeImages();
      if (pics.length) items.push({ role: 'user', toolPicture: true, content: [{ type: 'input_text', text: 'Picture of the page from render_page/export_page:' }, ...pics.map((u) => ({ type: 'input_image', image_url: u }))] });
      items = items.map(({ toolPicture, ...i }) => (toolPicture ? Object.defineProperty(i, 'toolPicture', { value: true, enumerable: false }) : i));
    }
    throw tooMany();
  }
  async function askGemini(text, picture) {
    const parts = [{ text }];
    if (picture) parts.push({ inlineData: { mimeType: 'image/jpeg', data: picture.split(',')[1] } });
    contents.push({ role: 'user', parts });
    for (let round = 0; round < 10; round++) {
      const body = { systemInstruction: { parts: [{ text: instructions() }] }, contents, tools: [{ functionDeclarations: geminiTools() }] };
      const think = quickThinking('gemini'); if (think) body.generationConfig = { thinkingConfig: think };
      const res = await retryWithoutImages(() => retryWithoutThinking(() => gemini(`/models/${encodeURIComponent(model)}:generateContent`, body), () => delete body.generationConfig),
        () => { for (const c of contents) if (c.parts.some((p) => p.functionResponse)) c.parts = c.parts.filter((p) => !p.inlineData); });
      const cand = res.candidates?.[0];
      if (!cand?.content?.parts) throw new Error(T('Gemini gave no answer.') + ` (${res.promptFeedback?.blockReason || cand?.finishReason || '?'})`);
      contents.push(cand.content); // kept exactly as it came, including Gemini's hidden "thought signatures"
      const calls = cand.content.parts.filter((p) => p.functionCall).map((p) => p.functionCall);
      const said = cand.content.parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('\n').trim();
      if (!calls.length) return said;
      if (said) bubble('ai', said);
      const answers = [];
      for (const c of calls) answers.push({ functionResponse: Object.assign({ name: c.name, response: { result: await runTool(c.name, c.args) } }, c.id ? { id: c.id } : {}) });
      for (const u of takeImages()) answers.push({ inlineData: { mimeType: u.slice(5, u.indexOf(';')), data: u.split(',')[1] } });
      contents.push({ role: 'user', parts: answers });
    }
    throw tooMany();
  }
  // Gemini understands a slightly smaller form of the same tool descriptions
  function geminiTools() {
    const fix = (sch) => {
      if (!sch || typeof sch !== 'object') return sch;
      const { additionalProperties, ...r } = sch;
      if (r.enum && r.type !== 'string') delete r.enum; // Gemini only accepts lists of choices for text
      if (r.properties) r.properties = Object.fromEntries(Object.entries(r.properties).map(([k, v]) => [k, fix(v)]));
      if (r.items) r.items = fix(r.items);
      if (r.required && !r.required.length) delete r.required;
      return r;
    };
    return Object.entries(TOOLS).map(([name, t]) => Object.assign({ name, description: t.d }, Object.keys(t.p.properties).length ? { parameters: fix(t.p) } : {}));
  }
  // A picture of the open page, so the AI can see the design (about 800 pixels, JPEG)
  function pagePicture() {
    const p = cur(), k = 800 / Math.max(p.w, p.h);
    const c = document.createElement('canvas'); c.width = Math.round(p.w * k); c.height = Math.round(p.h * k);
    renderPage(c.getContext('2d'), p, k);
    return c.toDataURL('image/jpeg', 0.8);
  }

  /* ---------- the panel ---------- */
  const NICE = { new_design: 'New design made', open_design: 'Design opened', add_page: 'Page added', apply_template: 'Template applied', add_text: 'Text added', update_element: 'Element changed', delete_element: 'Element removed', set_page_info: 'Page changed', place_photo: 'Photo placed', export_page: 'Exported to the shared folder', add_campaign: 'Added to the planner', add_reel: 'Reel planned', update_plan_item: 'Planner item changed', delete_plan_item: 'Removed from the planner', add_todo: 'Added to the to-do list', update_todo: 'To-do changed', save_hashtag_set: 'Hashtag set saved', set_caption: 'Caption filled in', set_page_text: 'Text on the page changed' };
  function action(name, out) {
    const label = out?.error ? `${T('Could not do it')}: ${out.error}` : `✓ ${T(NICE[name] || name)}${out?.title ? `: ${out.title}` : ''}`;
    const b = bubble('act', label); b.setAttribute('data-noi18n', '');
  }
  function bubble(who, text) {
    const b = el('div', { class: `chatmsg ${who}`, 'data-noi18n': who === 'user' || who === 'ai' ? '' : null });
    b.textContent = text;
    log.append(b); log.scrollTop = log.scrollHeight;
    return b;
  }
  function setBusy(on) {
    panel.classList.toggle('busy', on);
    const b = panel.querySelector('.chatsend'); if (!b) return;
    b.textContent = T(on ? 'Stop' : 'Send'); b.classList.toggle('danger', on);
  }
  function sendOrStop() {
    if (busy) { if (stopper) stopper.abort('stop'); return; }
    const v = input.value; input.value = ''; send(v);
  }

  function build() {
    panel = el('aside', { id: 'chatPanel', class: 'chatpanel hidden', 'aria-label': 'AI assistant' });
    document.body.append(panel);
    renderMain();
  }
  function head(extra) {
    return el('div', { class: 'chathead' }, el('b', {}, 'AI assistant'), el('div', { class: 'spacer' }), ...extra,
      el('button', { class: 'tb-icon ghost', title: 'Close', 'aria-label': 'Close', onclick: toggle }, '×'));
  }
  function renderMain() {
    if (!key) return renderSettings();
    panel.innerHTML = '';
    log = el('div', { class: 'chatlog' });
    input = el('textarea', { rows: 3, 'data-noi18n': '', placeholder: T('Ask something, e.g. "Plan 3 posts about sunglasses in March" or "Write a caption for this page"') });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!busy) sendOrStop(); } });
    seePage = el('input', { type: 'checkbox' });
    panel.append(
      head([
        el('button', { class: 'tb-icon ghost', title: 'New chat', 'aria-label': 'New chat', onclick: () => { resetChat(); renderMain(); } }, '+'),
        el('button', { class: 'tb-icon ghost', title: 'Settings', 'aria-label': 'Settings', onclick: renderSettings }, '⚙'),
      ]),
      log,
      el('div', { class: 'chatfoot' }, input,
        el('div', { class: 'btnrow' },
          el('label', { class: 'chk', title: 'Sends a picture of the open page with your message, so the AI can see the design' }, seePage, ' ', T('Let the AI see this page')),
          el('button', { class: 'primary chatsend', onclick: sendOrStop }, 'Send'))),
    );
    bubble('ai', T('Hi! I can make and change designs (templates, texts, photos from the inbox, export), plan campaigns and Reels, write captions and keep the to-do list. What do you need?'));
  }
  const STEPS = {
    openai: {
      intro: 'OpenAI\'s API is the same AI as ChatGPT, but paid per use and separate from a ChatGPT Plus subscription. A normal question costs much less than one cent.',
      steps: ['Go to platform.openai.com, sign in with your ChatGPT account, and add a small amount of credit under Billing (for example €5).',
        'Set a monthly limit there under Limits, so it can never cost more than you want.',
        'Make a key under API keys and paste it below.'],
    },
    gemini: {
      intro: 'Google\'s Gemini API has a free tier that is enough for this tool. It\'s separate from a Gemini Pro subscription. On the free tier Google may use what you send to improve its products, so don\'t type customer details.',
      steps: ['Go to aistudio.google.com and sign in with your Google account.',
        'Click "Get API key" and then "Create API key". Copy the key (it starts with AIza).',
        'Paste it below and click Save key.'],
    },
  };
  async function renderSettings(open) {
    if (!panel) build();
    if (!key) await loadSharedKeys();
    panel.innerHTML = '';
    const prov = el('select', { 'data-noi18n': '' }, Object.entries(PROVIDERS).map(([id, p]) => el('option', { value: id }, p.name)));
    prov.value = provider;
    prov.addEventListener('change', async () => { provider = prov.value; store('oj-ai-provider', provider); loadProvider(); await loadSharedKeys(false); renderSettings(); });
    const k = el('input', { type: 'password', 'data-noi18n': '', placeholder: PROVIDERS[provider].keyHint, value: key, autocomplete: 'off' });
    const remember = el('input', { type: 'checkbox' }); remember.checked = (() => { try { return !!localStorage.getItem(keyName()) || !key; } catch (_) { return false; } })();
    const share = el('input', { type: 'checkbox' }); share.checked = sharedOn() && (keyIsShared() || !key); share.disabled = !sharedOn();
    const sel = el('select', { 'data-noi18n': '' });
    const fill = () => { sel.innerHTML = ''; for (const m of models.length ? models : [model || '…']) sel.append(el('option', { value: m }, m)); sel.value = model; };
    fill();
    const msg = el('p', { class: 'hint' });
    const saveKey = async () => {
      key = k.value.trim();
      try { localStorage.removeItem(keyName()); sessionStorage.removeItem(keyName()); if (key) (remember.checked ? localStorage : sessionStorage).setItem(keyName(), key); } catch (_) { /* */ }
      if (!key) {
        if (sharedOn() && sharedKeys?.keys?.[provider]) { await saveSharedKey(null).catch(() => {}); msg.textContent = T('Key removed from this computer and from the shared folder.'); } else msg.textContent = T('Key removed from this computer.');
        return;
      }
      msg.textContent = T('Checking the key…');
      try { await loadModels(); fill(); } catch (e) { msg.textContent = e.message; return; }
      if (share.checked && sharedOn()) {
        try { await saveSharedKey(key, model); msg.textContent = T('The key works and is saved in the shared folder for all computers.'); } catch (_) { msg.textContent = T('The key works, but it could not be saved in the shared folder.'); }
      } else {
        if (sharedOn() && keyIsShared()) await saveSharedKey(null).catch(() => {});
        msg.textContent = T('The key works.');
      }
    };
    sel.addEventListener('change', () => { model = sel.value; store(modelName(), model); if (sharedOn() && keyIsShared()) saveSharedKey(key, model).catch(() => {}); });
    const info = STEPS[provider];
    panel.append(
      head([]),
      el('div', { class: 'chatsettings' },
        el('label', {}, 'AI', prov),
        el('p', {}, info.intro),
        el('ol', { class: 'hint' }, info.steps.map((t) => el('li', {}, t))),
        el('label', {}, 'API key', k),
        el('label', { class: 'chk' }, remember, ' ', T('Remember on this computer')),
        el('label', { class: 'chk' }, share, ' ', T('Use on all computers (saved in the shared folder)')),
        el('p', { class: 'hint' }, sharedOn() ? 'Anyone who can open the shared folder (also on the OneDrive website) can read the key there. That folder is never put on GitHub.' : 'Connect the shared folder (☰ menu) to use one key on all computers.'),
        el('p', { class: 'hint' }, `${T('The key is only stored in this browser and only sent to')} ${provider === 'gemini' ? 'Google' : 'OpenAI'}. ${T('Untick "remember" on a shared computer: then it\'s forgotten when you close the tool.')}`),
        el('div', { class: 'btnrow' }, el('button', { class: 'primary', onclick: saveKey }, 'Save key'), el('button', { onclick: () => { k.value = ''; saveKey(); } }, 'Remove key')),
        msg,
        el('label', {}, 'Model', sel),
        el('p', { class: 'hint' }, 'The list comes from your account. The tool picks a fast, cheap one; a bigger model is smarter but costs more (or runs out of free questions sooner).'),
        el('button', { class: 'block', onclick: () => (key ? renderMain() : toast('Paste an API key first')) }, 'Back to the chat')),
    );
    if (open === true && panel.classList.contains('hidden')) toggle();
  }
  async function toggle() {
    if (!panel) build();
    const open = panel.classList.toggle('hidden') === false;
    document.body.classList.toggle('chat-open', open);
    // No key on this computer yet? Look in the shared folder first.
    if (open && !key && await loadSharedKeys()) renderMain();
    if (open && input) setTimeout(() => input.focus(), 50);
  }

  /* ---------- the on/off switches (☰ menu → AI) ----------
   * Chat window: a setting per computer (localStorage). Off hides the chat button; the key stays
   *   saved unless you remove it.
   * ChatGPT connection: the helper in mcp-server runs outside the browser, so the browser can't
   *   switch it off directly. Instead the switch writes a tiny file, ai-settings.json, into the shared
   *   folder. The helper reads that file before every request and refuses when it says "off". Because
   *   it's in the shared folder, the switch is the same on every computer. */
  const AI_FILE = 'ai-settings.json';
  let chatOn = false, chatgptOn = null; // null = not known yet
  let bridge = 'off'; // design bridge to the helper: off | searching | connected | nohelper
  try { chatOn = localStorage.getItem('oj-ai-chat') === '1'; } catch (_) { /* */ }
  document.body.classList.toggle('ai-chat', chatOn);
  function setChat(on) {
    chatOn = on; document.body.classList.toggle('ai-chat', on); renderMenu();
    try { localStorage.setItem('oj-ai-chat', on ? '1' : '0'); } catch (_) { /* */ }
    if (!on && panel && !panel.classList.contains('hidden')) toggle();
  }
  async function setChatGPT(on) {
    try {
      await Shared.writeSetting(AI_FILE, { chatgpt: on, updated: Date.now() });
      chatgptOn = on; toast(on ? 'ChatGPT may now use the tool' : 'ChatGPT connection switched off');
    } catch (_) { toast('Could not save the setting in the shared folder'); }
    renderMenu();
  }
  async function refreshMenu() {
    if (window.Shared && Shared.connected()) { const s = await Shared.readSetting(AI_FILE).catch(() => null); chatgptOn = !!s?.chatgpt; } else chatgptOn = null;
    renderMenu();
  }
  function renderMenu() {
    const box = document.getElementById('aiMenu'); if (!box) return;
    const c1 = el('input', { type: 'checkbox' }); c1.checked = chatOn; c1.addEventListener('change', () => setChat(c1.checked));
    const shared = window.Shared && Shared.connected();
    const c2 = el('input', { type: 'checkbox' }); c2.checked = !!chatgptOn; c2.disabled = !shared; c2.addEventListener('change', () => setChatGPT(c2.checked));
    // filter(Boolean): replaceChildren would write the word "null" for the parts that are switched off
    box.replaceChildren(...[
      el('label', { class: 'chk' }, c1, ' ', T('AI assistant (chat window)')),
      el('p', { class: 'hint' }, 'Shows the chat button at the top. Needs an API key from OpenAI (pay per use) or Google Gemini (free tier). Only on this computer.'),
      chatOn ? el('button', { class: 'block', onclick: () => { document.getElementById('settingsMenu')?.classList.add('hidden'); renderSettings(true); } }, `${T('Choose AI and API key…')} (${PROVIDERS[provider].name})`) : null,
      el('label', { class: 'chk' }, c2, ' ', T('ChatGPT connection (MCP)')),
      el('p', { class: 'hint' }, shared ? 'Lets ChatGPT read and change the planner through the helper in the mcp-server folder. Applies to every computer.' : 'Needs the shared folder (above). See mcp-server/README.md.'),
      chatgptOn && shared ? el('p', { class: 'hint' }, bridge === 'connected' ? '● Design tools: connected to the helper on this computer. ChatGPT can design here while the tool is open.' : '○ Design tools: no helper running on this computer. Planning still works; designing needs the tool open on the computer that runs the helper.') : null,
    ].filter(Boolean));
  }
  renderMenu();
  document.getElementById('btnSettings')?.addEventListener('click', () => refreshMenu());

  /* ---------- the bridge: ChatGPT / Claude working in the Design screen ----------
   * Designing needs the real editor (templates, fonts, photos, drawing), and that only exists here
   * in the browser. So the helper (mcp-server) doesn't design by itself: it passes design requests
   * to this page. This page asks the helper "anything for me?" over and over (it waits up to 25
   * seconds for an answer each time, so it's almost instant without using much). When ChatGPT calls
   * a design tool, the helper answers with that job; this page runs it with the same functions as
   * the buttons and sends the result (and a picture, if asked) back.
   *
   * Where to find the helper: it writes mcp-bridge.json (port + a password) into the shared folder
   * when it starts. The page then talks to http://localhost:<port>, i.e. only to the helper on this
   * same computer. On other computers there's no helper, so it quietly checks again later. */
  const setBridge = (v) => { if (bridge !== v) { bridge = v; renderMenu(); } };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function bridgeLoop() {
    for (;;) {
      try {
        if (!sharedOn()) { setBridge('off'); await wait(5000); continue; }
        const s = await Shared.readSetting(AI_FILE).catch(() => null); chatgptOn = !!s?.chatgpt;
        if (!chatgptOn) { setBridge('off'); await wait(5000); continue; }
        const cfg = await Shared.readSetting('mcp-bridge.json').catch(() => null);
        if (!cfg?.port || !cfg?.token) { setBridge('nohelper'); await wait(15000); continue; }
        if (bridge === 'off') setBridge('searching');
        const base = `http://localhost:${cfg.port}/bridge/${cfg.token}`;
        const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 35000);
        let r; try { r = await fetch(`${base}/next`, { cache: 'no-store', signal: ctl.signal }); } finally { clearTimeout(t); }
        if (r.status === 204) { setBridge('connected'); continue; }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        setBridge('connected');
        const job = await r.json();
        const out = await runForBridge(job.name, job.args);
        if (!/^(get|list|render)_/.test(job.name) && !out?.error) toast(`ChatGPT: ${T(NICE[job.name] || job.name)}`);
        // text/plain keeps this a "simple" request, so the browser doesn't need to ask permission first
        await fetch(`${base}/result`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ id: job.id, result: out }) });
      } catch (_) {
        setBridge('nohelper'); await wait(15000);
      }
    }
  }
  setTimeout(bridgeLoop, 3000);

  return { toggle, send, renderMenu };
})();
window.Chat = Chat;
