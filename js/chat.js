/* AI assistant (chat window inside the tool)
 * ------------------------------------------------------------
 * A chat panel on the right where you can ask an AI to plan campaigns, write captions, add
 * to-dos and so on, and it does it directly in the tool.
 *
 * How it works:
 *   1. You type a message. The tool sends it to OpenAI's API (the same AI that's behind ChatGPT),
 *      together with a list of "tools" it may use: add_campaign, set_caption, and so on. Each tool
 *      is a name, a description and the inputs it needs.
 *   2. The AI answers either with text, or with "please run tool X with these inputs".
 *   3. The tool runs it here in your browser (exactly as if you clicked the buttons), and sends the
 *      result back. The AI can then call another tool or write its answer. That loop repeats until
 *      it answers with text.
 *
 * The API key
 *   The API is paid per use and separate from a ChatGPT Plus subscription. You make a key at
 *   platform.openai.com. The key is only kept in this browser (localStorage) and only sent to
 *   api.openai.com. Nothing else leaves the computer, except what you type and what the AI asks for
 *   through the tools (for example the list of planned campaigns).
 */
'use strict';
const Chat = (() => {
  const API = 'https://api.openai.com/v1';
  const KEY = 'oj-openai-key', MODEL = 'oj-openai-model';
  // Cheaper "everyday" models first. The list from your account decides what's really available.
  const PREFERRED = ['gpt-6.2-sol', 'gpt-6-luna', 'gpt-5.6-luna', 'gpt-5.4-mini', 'gpt-5-mini', 'gpt-4.1-mini', 'gpt-4o-mini'];
  let key = '', model = '', models = [], lastId = null, busy = false, panel = null, log = null, input = null, seePage = null;
  try { key = localStorage.getItem(KEY) || sessionStorage.getItem(KEY) || ''; model = localStorage.getItem(MODEL) || ''; } catch (_) { /* */ }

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

  /* ---------- talking to OpenAI ---------- */
  async function api(path, body) {
    const r = await fetch(API + path, {
      method: body ? 'POST' : 'GET',
      headers: Object.assign({ Authorization: `Bearer ${key}` }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = j.error?.message || `HTTP ${r.status}`;
      if (r.status === 401) throw new Error(T('The API key was not accepted. Check it under ⚙.'));
      if (r.status === 429) throw new Error(T('OpenAI says: limit reached or no credit left.') + ` (${msg})`);
      throw new Error(msg);
    }
    return j;
  }
  async function loadModels() {
    const j = await api('/models');
    const ok = (id) => /^(gpt-|o\d)/.test(id) && !/(audio|realtime|tts|transcribe|image|search|embedding|instruct|codex|preview)/.test(id);
    models = j.data.map((m) => m.id).filter(ok).sort();
    if (!model || !models.includes(model)) model = PREFERRED.find((m) => models.includes(m)) || models[0] || '';
    try { localStorage.setItem(MODEL, model); } catch (_) { /* */ }
  }

  async function send(text) {
    if (busy || !text.trim()) return;
    if (!key) return renderSettings();
    busy = true; setBusy(true);
    bubble('user', text);
    const content = [{ type: 'input_text', text }];
    if (seePage?.checked && cur()) content.push({ type: 'input_image', image_url: pagePicture() });
    let items = [{ role: 'user', content }];
    const thinking = bubble('ai', T('Thinking…')); thinking.classList.add('wait');
    try {
      if (!model) await loadModels();
      // The loop: ask, run the tools the AI asks for, send the results back, until it answers in text.
      for (let round = 0; round < 10; round++) {
        const res = await api('/responses', { model, instructions: instructions(), input: items, tools: toolList(), previous_response_id: lastId || undefined });
        lastId = res.id;
        const calls = res.output.filter((o) => o.type === 'function_call');
        const said = res.output.filter((o) => o.type === 'message').flatMap((m) => m.content).filter((c) => c.type === 'output_text').map((c) => c.text).join('\n').trim();
        if (!calls.length) { thinking.remove(); bubble('ai', said || '…'); break; }
        if (round === 9) { thinking.remove(); lastId = null; bubble('err', T('The assistant took too many steps and stopped. Try a smaller question.')); break; }
        if (said) bubble('ai', said);
        items = [];
        for (const call of calls) {
          let out;
          try {
            const t = TOOLS[call.name]; if (!t) throw new Error('Unknown tool');
            out = await t.run(JSON.parse(call.arguments || '{}'));
          } catch (e) { out = { error: e.message }; }
          if (!/^(get|list)_/.test(call.name)) action(call.name, out);
          items.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(out) });
        }
      }
    } catch (e) {
      thinking.remove(); bubble('err', e.message);
      lastId = null; // start a fresh conversation, because the old one may be waiting for a tool answer
    }
    busy = false; setBusy(false);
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
        el('button', { class: 'tb-icon ghost', title: 'New chat', 'aria-label': 'New chat', onclick: () => { lastId = null; renderMain(); } }, '+'),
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
  function renderSettings() {
    panel.innerHTML = '';
    const k = el('input', { type: 'password', 'data-noi18n': '', placeholder: 'sk-…', value: key, autocomplete: 'off' });
    const remember = el('input', { type: 'checkbox' }); remember.checked = (() => { try { return !!localStorage.getItem(KEY) || !key; } catch (_) { return false; } })();
    const sel = el('select', { 'data-noi18n': '' });
    const fill = () => { sel.innerHTML = ''; for (const m of models.length ? models : [model || '…']) sel.append(el('option', { value: m }, m)); sel.value = model; };
    fill();
    const msg = el('p', { class: 'hint' });
    const saveKey = async () => {
      key = k.value.trim();
      try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); if (key) (remember.checked ? localStorage : sessionStorage).setItem(KEY, key); } catch (_) { /* */ }
      if (!key) { msg.textContent = T('Key removed from this computer.'); return; }
      msg.textContent = T('Checking the key…');
      try { await loadModels(); fill(); msg.textContent = T('The key works.'); } catch (e) { msg.textContent = e.message; }
    };
    sel.addEventListener('change', () => { model = sel.value; try { localStorage.setItem(MODEL, model); } catch (_) { /* */ } });
    panel.append(
      head([]),
      el('div', { class: 'chatsettings' },
        el('p', {}, 'The assistant uses OpenAI\'s API: the same AI as ChatGPT, but paid per use and separate from a ChatGPT Plus subscription. A normal question costs much less than one cent.'),
        el('ol', { class: 'hint' },
          el('li', {}, 'Go to platform.openai.com, sign in with your ChatGPT account, and add a small amount of credit under Billing (for example €5).'),
          el('li', {}, 'Set a monthly limit there under Limits, so it can never cost more than you want.'),
          el('li', {}, 'Make a key under API keys and paste it below.')),
        el('label', {}, 'API key', k),
        el('label', { class: 'chk' }, remember, ' ', T('Remember on this computer')),
        el('p', { class: 'hint' }, 'The key is only stored in this browser and only sent to OpenAI. Untick "remember" on a shared computer: then it\'s forgotten when you close the tool.'),
        el('div', { class: 'btnrow' }, el('button', { class: 'primary', onclick: saveKey }, 'Save key'), el('button', { onclick: () => { k.value = ''; saveKey(); } }, 'Remove key')),
        msg,
        el('label', {}, 'Model', sel),
        el('p', { class: 'hint' }, 'The list comes from your OpenAI account. The tool picks a fast, cheap one; a bigger model is smarter but costs more.'),
        el('button', { class: 'block', onclick: () => (key ? renderMain() : toast('Paste an API key first')) }, 'Back to the chat')),
    );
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
    chatOn = on; document.body.classList.toggle('ai-chat', on);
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
      el('p', { class: 'hint' }, 'Shows the chat button at the top. Needs an OpenAI API key (pay per use). Only on this computer.'),
      el('label', { class: 'chk' }, c2, ' ', T('ChatGPT connection (MCP)')),
      el('p', { class: 'hint' }, shared ? 'Lets ChatGPT read and change the planner through the helper in the mcp-server folder. Applies to every computer.' : 'Needs the shared folder (above). See mcp-server/README.md.'),
    );
  }
  renderMenu();
  document.getElementById('btnSettings')?.addEventListener('click', () => refreshMenu());

  return { toggle, send, renderMenu };
})();
window.Chat = Chat;
