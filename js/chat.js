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
    get_current_page: {
      d: 'The page open in the Design screen: size, theme, date, its texts (with ids) and its caption.',
      p: S({}),
      run: () => {
        const p = cur(); if (!p) return { error: 'No page open' };
        return {
          campaign: state.name, page: p.name, size: `${p.w}x${p.h}`, reel: p.reel || null, theme: p.theme || null, postDate: p.postDate || null, status: p.status || 'todo',
          texts: p.elements.filter((e) => e.type === 'text').map((e) => ({ id: e.id, role: e.role || null, text: e.text, size: e.size })),
          caption: Captions.ai.post(p), captionAsPosted: Captions.ai.captionText(p),
        };
      },
    },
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
    set_page_text: {
      d: 'Change a text on the open page (id from get_current_page). Use \\n for a new line. Keep headlines short.',
      p: S({ id: str(''), text: str('') }, ['id', 'text']),
      run: ({ id, text }) => {
        const e = cur()?.elements.find((x) => x.id === id && x.type === 'text'); if (!e) return { error: 'No text with that id' };
        e.text = text; commit(); renderAll(); return { ok: true };
      },
    },
  };
  const clean = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const designOut = ({ proj, page }) => ({ campaign: proj.name, page: page.name, size: `${page.w}x${page.h}`, postDate: page.postDate || null, status: page.status || 'todo', theme: page.theme || null, reel: page.reel || null });
  const toolList = () => Object.entries(TOOLS).map(([name, t]) => ({ type: 'function', name, description: t.d, parameters: t.p, strict: false }));

  const instructions = () => [
    'You are the assistant inside the Optiek Janssen campaign tool. Optiek Janssen is an optician in Geleen (South Limburg, NL): a family business for 70 years, three generations, with eyewear brands you won\'t find elsewhere in the region.',
    'The tool makes social media posts, stories, Reels and flyers in the house style, and has a Planner calendar and a team to-do list. You can read and change those with your tools. Use them instead of telling the user to click around.',
    'Social media copy: Dutch, personal, light, informal "je" form, no advertising speak, at most 1 emoji. Audience mostly 18-35 from Geleen, Sittard and surroundings. Goal: curiosity and eye-test appointments. Website www.optiekjanssen.nl.',
    `Today is ${todayS()}. Answer in the language the user writes in (usually Dutch). Keep answers short. After changing something, say in one line what you did.`,
  ].join('\n');

  /* ---------- talking to the AI ---------- */
  async function call(url, opts, which) {
    const r = await fetch(url, opts);
    const j = await r.json().catch(() => ({}));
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

  async function send(text) {
    if (busy || !text.trim()) return;
    if (!key) return renderSettings();
    busy = true; setBusy(true);
    bubble('user', text);
    const picture = seePage?.checked && cur() ? pagePicture() : null;
    const thinking = bubble('ai', T('Thinking…')); thinking.classList.add('wait');
    try {
      if (!model) await loadModels();
      const answer = await (provider === 'gemini' ? askGemini : askOpenAI)(text, picture);
      thinking.remove(); bubble('ai', answer || '…');
    } catch (e) {
      thinking.remove(); bubble('err', e.message);
      resetChat(); // start a fresh conversation, because the old one may be waiting for a tool answer
    }
    busy = false; setBusy(false);
  }
  // Run one tool the AI asked for, and show a small line in the chat when it changed something
  async function runTool(name, args) {
    let out;
    try { const t = TOOLS[name]; if (!t) throw new Error('Unknown tool'); out = await t.run(args || {}); } catch (e) { out = { error: e.message }; }
    if (!/^(get|list)_/.test(name)) action(name, out);
    return out;
  }
  const tooMany = () => new Error(T('The assistant took too many steps and stopped. Try a smaller question.'));

  // The loop: ask, run the tools the AI asks for, send the results back, until it answers in text.
  async function askOpenAI(text, picture) {
    const content = [{ type: 'input_text', text }];
    if (picture) content.push({ type: 'input_image', image_url: picture });
    let items = [{ role: 'user', content }];
    for (let round = 0; round < 10; round++) {
      const res = await openai('/responses', { model, instructions: instructions(), input: items, tools: toolList(), previous_response_id: lastId || undefined });
      lastId = res.id;
      const calls = res.output.filter((o) => o.type === 'function_call');
      const said = res.output.filter((o) => o.type === 'message').flatMap((m) => m.content).filter((c) => c.type === 'output_text').map((c) => c.text).join('\n').trim();
      if (!calls.length) return said;
      if (said) bubble('ai', said);
      items = [];
      for (const c of calls) items.push({ type: 'function_call_output', call_id: c.call_id, output: JSON.stringify(await runTool(c.name, JSON.parse(c.arguments || '{}'))) });
    }
    throw tooMany();
  }
  async function askGemini(text, picture) {
    const parts = [{ text }];
    if (picture) parts.push({ inlineData: { mimeType: 'image/jpeg', data: picture.split(',')[1] } });
    contents.push({ role: 'user', parts });
    for (let round = 0; round < 10; round++) {
      const res = await gemini(`/models/${encodeURIComponent(model)}:generateContent`, {
        systemInstruction: { parts: [{ text: instructions() }] }, contents, tools: [{ functionDeclarations: geminiTools() }],
      });
      const cand = res.candidates?.[0];
      if (!cand?.content?.parts) throw new Error(T('Gemini gave no answer.') + ` (${res.promptFeedback?.blockReason || cand?.finishReason || '?'})`);
      contents.push(cand.content); // kept exactly as it came, including Gemini's hidden "thought signatures"
      const calls = cand.content.parts.filter((p) => p.functionCall).map((p) => p.functionCall);
      const said = cand.content.parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('\n').trim();
      if (!calls.length) return said;
      if (said) bubble('ai', said);
      const answers = [];
      for (const c of calls) answers.push({ functionResponse: Object.assign({ name: c.name, response: { result: await runTool(c.name, c.args) } }, c.id ? { id: c.id } : {}) });
      contents.push({ role: 'user', parts: answers });
    }
    throw tooMany();
  }
  // Gemini understands a slightly smaller form of the same tool descriptions
  function geminiTools() {
    const fix = (sch) => {
      if (!sch || typeof sch !== 'object') return sch;
      const { additionalProperties, ...r } = sch;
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
  const NICE = { add_campaign: 'Added to the planner', add_reel: 'Reel planned', update_plan_item: 'Planner item changed', delete_plan_item: 'Removed from the planner', add_todo: 'Added to the to-do list', update_todo: 'To-do changed', save_hashtag_set: 'Hashtag set saved', set_caption: 'Caption filled in', set_page_text: 'Text on the page changed' };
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
  function setBusy(on) { panel.classList.toggle('busy', on); panel.querySelector('.chatsend').disabled = on; }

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
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); const v = input.value; input.value = ''; send(v); } });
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
          el('button', { class: 'primary chatsend', onclick: () => { const v = input.value; input.value = ''; send(v); } }, 'Send'))),
    );
    bubble('ai', T('Hi! I can plan campaigns and Reels, fill in captions, change texts on the open page and keep the to-do list. What do you need?'));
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
  function renderSettings(open) {
    if (!panel) build();
    panel.innerHTML = '';
    const prov = el('select', { 'data-noi18n': '' }, Object.entries(PROVIDERS).map(([id, p]) => el('option', { value: id }, p.name)));
    prov.value = provider;
    prov.addEventListener('change', () => { provider = prov.value; store('oj-ai-provider', provider); loadProvider(); renderSettings(); });
    const k = el('input', { type: 'password', 'data-noi18n': '', placeholder: PROVIDERS[provider].keyHint, value: key, autocomplete: 'off' });
    const remember = el('input', { type: 'checkbox' }); remember.checked = (() => { try { return !!localStorage.getItem(keyName()) || !key; } catch (_) { return false; } })();
    const sel = el('select', { 'data-noi18n': '' });
    const fill = () => { sel.innerHTML = ''; for (const m of models.length ? models : [model || '…']) sel.append(el('option', { value: m }, m)); sel.value = model; };
    fill();
    const msg = el('p', { class: 'hint' });
    const saveKey = async () => {
      key = k.value.trim();
      try { localStorage.removeItem(keyName()); sessionStorage.removeItem(keyName()); if (key) (remember.checked ? localStorage : sessionStorage).setItem(keyName(), key); } catch (_) { /* */ }
      if (!key) { msg.textContent = T('Key removed from this computer.'); return; }
      msg.textContent = T('Checking the key…');
      try { await loadModels(); fill(); msg.textContent = T('The key works.'); } catch (e) { msg.textContent = e.message; }
    };
    sel.addEventListener('change', () => { model = sel.value; store(modelName(), model); });
    const info = STEPS[provider];
    panel.append(
      head([]),
      el('div', { class: 'chatsettings' },
        el('label', {}, 'AI', prov),
        el('p', {}, info.intro),
        el('ol', { class: 'hint' }, info.steps.map((t) => el('li', {}, t))),
        el('label', {}, 'API key', k),
        el('label', { class: 'chk' }, remember, ' ', T('Remember on this computer')),
        el('p', { class: 'hint' }, `${T('The key is only stored in this browser and only sent to')} ${provider === 'gemini' ? 'Google' : 'OpenAI'}. ${T('Untick "remember" on a shared computer: then it\'s forgotten when you close the tool.')}`),
        el('div', { class: 'btnrow' }, el('button', { class: 'primary', onclick: saveKey }, 'Save key'), el('button', { onclick: () => { k.value = ''; saveKey(); } }, 'Remove key')),
        msg,
        el('label', {}, 'Model', sel),
        el('p', { class: 'hint' }, 'The list comes from your account. The tool picks a fast, cheap one; a bigger model is smarter but costs more (or runs out of free questions sooner).'),
        el('button', { class: 'block', onclick: () => (key ? renderMain() : toast('Paste an API key first')) }, 'Back to the chat')),
    );
    if (open === true && panel.classList.contains('hidden')) toggle();
  }
  function toggle() {
    if (!panel) build();
    const open = panel.classList.toggle('hidden') === false;
    document.body.classList.toggle('chat-open', open);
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
    box.replaceChildren(
      el('label', { class: 'chk' }, c1, ' ', T('AI assistant (chat window)')),
      el('p', { class: 'hint' }, 'Shows the chat button at the top. Needs an API key from OpenAI (pay per use) or Google Gemini (free tier). Only on this computer.'),
      chatOn ? el('button', { class: 'block', onclick: () => { document.getElementById('settingsMenu')?.classList.add('hidden'); renderSettings(true); } }, `${T('Choose AI and API key…')} (${PROVIDERS[provider].name})`) : null,
      el('label', { class: 'chk' }, c2, ' ', T('ChatGPT connection (MCP)')),
      el('p', { class: 'hint' }, shared ? 'Lets ChatGPT read and change the planner through the helper in the mcp-server folder. Applies to every computer.' : 'Needs the shared folder (above). See mcp-server/README.md.'),
    );
  }
  renderMenu();
  document.getElementById('btnSettings')?.addEventListener('click', () => refreshMenu());

  return { toggle, send, renderMenu };
})();
window.Chat = Chat;
