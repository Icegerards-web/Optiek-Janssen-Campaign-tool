/* Campaign planner
 * ------------------------------------------------------------
 * A campaign in the plan is a small record: title, dates, channels, status and notes.
 * The plan is kept in the browser's storage (separately from the designs, so "New" does
 * not wipe it) and is also included when you Save a campaign file.
 * Suggestions are calculated for every year from rules like "2nd Sunday of May"
 * (Moederdag) or "49 days before Easter" (Carnaval), so they stay correct each year.
 *
 * A Reel is the same kind of record with kind: 'reel', one date, and a script
 * ({ hook, shots: [...], close, who, filmed }). Because it's just extra fields on the same record,
 * it is saved, stamped and shared between computers exactly like a campaign.
 */
'use strict';

const Planner = (() => {
  let plan = [];
  let view = { y: new Date().getFullYear(), m: new Date().getMonth(), mode: 'month' };
  let editId = null;
  let side = 'ideas';  // what the right-hand panel shows: ideas, edit (a campaign) or day

  /* ---------- dates ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const today = () => iso(new Date());
  // Month and day names come from the browser, in the chosen language
  const LOC = LANG === 'nl' ? 'nl-NL' : 'en-GB';
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const MONTHS = Array.from({ length: 12 }, (_, i) => cap(new Date(2026, i, 1).toLocaleDateString(LOC, { month: 'long' })));
  const DAYS = Array.from({ length: 7 }, (_, i) => cap(new Date(2026, 0, 5 + i).toLocaleDateString(LOC, { weekday: 'short' })));
  const nice = (s) => fmtDate(s);
  const niceRange = (a, b) => (a === b ? nice(a) : `${nice(a)} – ${nice(b)}`);
  // n-th weekday of a month (weekday: 0=Sun..6=Sat). n = -1 means the last one.
  function nthWeekday(y, m, wd, n) {
    if (n > 0) { const d = new Date(y, m, 1); const off = (wd - d.getDay() + 7) % 7; return new Date(y, m, 1 + off + (n - 1) * 7); }
    const d = new Date(y, m + 1, 0); const off = (d.getDay() - wd + 7) % 7; return new Date(y, m, d.getDate() - off);
  }
  function easter(y) { // Anonymous Gregorian algorithm
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, month - 1, day);
  }

  /* ---------- channels: what a campaign can be posted on, and the design size for it ---------- */
  const CHANNELS = {
    post: { label: 'Instagram / Facebook post', w: 2160, h: 2880 },
    story: { label: 'Story (Instagram / Facebook)', w: 1080, h: 1920 },
    carousel: { label: 'Carousel post', w: 2160, h: 2880, carousel: 4 },
    reel: { label: 'Reel / TikTok cover', w: 1080, h: 1920 },
    google: { label: 'Google Business post', w: 1200, h: 900 },
    a5: { label: 'Flyer A5', w: 1748, h: 2480 },
    a4: { label: 'Poster A4 (shop window)', w: 2480, h: 3508 },
  };
  const STATUS = [['idea', 'Idea', '#9aa4b5'], ['planned', 'Planned', '#3F86D4'], ['designing', 'Designing', '#E0A458'], ['ready', 'Ready to post', '#2e9d63'], ['posted', 'Posted', '#5b6577']];
  const COLORS = ['#0062A4', '#3F86D4', '#E0A458', '#9A6A33', '#2e9d63', '#c0392b', '#8e44ad', '#5b6577'];

  /* ---------- suggestions ---------- */
  // when(y) returns { date (key day), start, end }. lead = days before the key day to start posting.
  const D = (y, m, d) => new Date(y, m - 1, d);
  const SUGGESTIONS = [
    { key: 'newyear', title: 'New year, sharp view', when: (y) => ({ start: D(y, 1, 2), end: D(y, 1, 31) }), tpl: 'question', channels: ['post', 'story'], headline: 'Scherp het nieuwe jaar in!', idea: 'Good intentions: invite people for an eye test at the start of the year. Add a small discount or a free eye test.' },
    { key: 'wintersale', title: 'Winter sale', when: (y) => ({ start: D(y, 1, 5), end: D(y, 1, 31) }), tpl: 'question', channels: ['post', 'story', 'a4'], headline: 'WINTER', idea: 'Clear out last year\'s frames with a discount, for example with a bronze discount circle from Shapes.' },
    { key: 'carnaval', title: 'Carnaval (Alaaf!)', when: (y) => { const e = easter(y); return { date: addDays(e, -49), start: addDays(e, -63), end: addDays(e, -47) }; }, tpl: 'question', channels: ['post', 'story'], headline: 'Alaaf!', idea: 'Carnaval is big in Limburg. Post a fun photo of the team in costume with funny glasses, and mention the adjusted opening hours.' },
    { key: 'valentine', title: 'Valentine\'s Day', when: (y) => ({ date: D(y, 2, 14), start: D(y, 2, 4), end: D(y, 2, 14) }), tpl: 'question', channels: ['post', 'story', 'carousel'], headline: 'LOVE', idea: 'A duo deal ("2nd pair for your Valentine") or a carousel with matching frames for couples.' },
    { key: 'glaucoma', title: 'World Glaucoma Week', when: (y) => { const s = nthWeekday(y, 2, 0, 2); return { date: s, start: addDays(s, -3), end: addDays(s, 6) }; }, tpl: 'question', channels: ['post', 'story'], headline: 'WIST U DAT GLAUCOOM\nSLUIPEND ONTSTAAT?', idea: 'Educational post: glaucoma often goes unnoticed. Promote an eye pressure measurement.' },
    { key: 'spring', title: 'Spring collection', when: (y) => ({ date: D(y, 3, 20), start: D(y, 3, 14), end: D(y, 4, 10) }), tpl: 'c-wave', channels: ['carousel', 'post', 'story'], headline: 'Nieuwe lentecollectie', idea: 'Show the new frames in a carousel with one photo per slide and a flowing wave.' },
    { key: 'hayfever', title: 'Hay fever and contact lenses', when: (y) => ({ start: D(y, 4, 1), end: D(y, 5, 15) }), tpl: 'question', channels: ['post', 'story'], headline: 'LAST VAN HOOIKOORTS\nMET LENZEN?', idea: 'Tips for contact lens wearers with hay fever (daily lenses, eye drops). Invite them for advice.' },
    { key: 'easter', title: 'Easter', when: (y) => { const e = easter(y); return { date: e, start: addDays(e, -7), end: addDays(e, 1) }; }, tpl: 'question', channels: ['post', 'story'], headline: 'Vrolijk Pasen!', idea: 'Happy Easter wishes plus the opening hours on Easter Monday.' },
    { key: 'kingsday', title: 'King\'s Day', when: (y) => { let d = D(y, 4, 27); if (d.getDay() === 0) d = D(y, 4, 26); return { date: d, start: addDays(d, -5), end: d }; }, tpl: 'question', channels: ['post', 'story'], headline: 'Fijne Koningsdag!', idea: 'Orange-themed fun: the team in orange sunglasses. Mention whether the shop is open.' },
    { key: 'mothers', title: 'Mother\'s Day', when: (y) => { const d = nthWeekday(y, 4, 0, 2); return { date: d, start: addDays(d, -12), end: d }; }, tpl: 'question', channels: ['post', 'story', 'a4'], headline: 'MOEDERDAG', idea: 'Gift voucher or sunglasses as a gift for mum. Add the discount badge from Shapes for the offer.' },
    { key: 'sunglasses', title: 'Sunglasses season', when: (y) => ({ start: D(y, 5, 1), end: D(y, 6, 15) }), tpl: 'c-ribbon', channels: ['carousel', 'post', 'reel', 'a4'], headline: 'Zonnebril op sterkte', idea: 'Prescription sunglasses and the new sun collection. A carousel with framed photos and the gold ribbon looks premium here.' },
    { key: 'fathers', title: 'Father\'s Day', when: (y) => { const d = nthWeekday(y, 5, 0, 3); return { date: d, start: addDays(d, -12), end: d }; }, tpl: 'question', channels: ['post', 'story'], headline: 'VADERDAG', idea: 'Sporty sunglasses or a voucher for dad.' },
    { key: 'holiday', title: 'Summer holiday closing', when: (y) => ({ start: D(y, 6, 25), end: D(y, 7, 20) }), tpl: 'question', channels: ['post', 'story', 'a4'], headline: 'Vakantie!', idea: 'Let customers know when the shop is closed and when you\'re back.' },
    { key: 'aftersun', title: 'Aftersun sale', when: (y) => ({ start: D(y, 8, 10), end: D(y, 9, 15) }), tpl: 'question', channels: ['post', 'story', 'a4', 'a5'], headline: 'AFTERSUN', idea: 'End of summer: discount on sunglasses (the Aftersun Sale campaign).' },
    { key: 'school', title: 'Back to school: kids\' eye test', when: (y) => ({ start: D(y, 8, 15), end: D(y, 9, 15) }), tpl: 'question', channels: ['post', 'story', 'a5'], headline: 'ZIET UW KIND HET\nBORD SCHERP?', idea: 'Remind parents to get their children\'s eyes tested before the school year starts. Show kids\' frames.' },
    { key: 'autumn', title: 'Autumn collection', when: (y) => ({ date: D(y, 9, 22), start: D(y, 9, 15), end: D(y, 10, 10) }), tpl: 'c-wave', channels: ['carousel', 'post', 'story'], headline: 'Nieuwe herfstcollectie', idea: 'New frames in warm autumn colours. Use a carousel with one frame per slide.' },
    { key: 'sightday', title: 'World Sight Day', when: (y) => { const d = nthWeekday(y, 9, 4, 2); return { date: d, start: addDays(d, -10), end: d }; }, tpl: 'question', channels: ['post', 'story'], headline: 'WANNEER LIET U UW\nOGEN VOOR HET LAATST METEN?', idea: 'Second Thursday of October. A good moment for an eye-test campaign or facts about eye health.' },
    { key: 'dark', title: 'Darker days: driving at night', when: (y) => { const d = nthWeekday(y, 9, 0, -1); return { date: d, start: d, end: addDays(d, 25) }; }, tpl: 'question', channels: ['post', 'story'], headline: 'MOEITE MET AUTORIJDEN\nIN HET DONKER?', idea: 'Clocks go back: glare and night driving. Promote anti-reflective lenses and driving glasses.' },
    { key: 'diabetes', title: 'World Diabetes Day', when: (y) => ({ date: D(y, 11, 14), start: D(y, 11, 7), end: D(y, 11, 14) }), tpl: 'question', channels: ['post'], headline: 'DIABETES EN\nUW OGEN', idea: 'Educational: diabetes can affect the eyes, so have regular check-ups.' },
    { key: 'insurance', title: 'Use your insurance before 31 Dec', when: (y) => ({ start: D(y, 11, 15), end: D(y, 12, 31) }), tpl: 'question', channels: ['post', 'story', 'a4'], headline: 'GEBRUIK UW VERGOEDING\nNOG DIT JAAR!', idea: 'Many supplementary health insurance plans cover glasses or lenses. Remind people to use it before the year ends.' },
    { key: 'blackfriday', title: 'Black Friday', when: (y) => { const d = addDays(nthWeekday(y, 10, 4, 4), 1); return { date: d, start: addDays(d, -7), end: addDays(d, 3) }; }, tpl: 'question', channels: ['post', 'story', 'reel'], headline: 'BLACK FRIDAY', idea: 'Short, strong deal. Try the white-text-with-shadow style on a dark photo.' },
    { key: 'sinterklaas', title: 'Sinterklaas', when: (y) => ({ date: D(y, 12, 5), start: D(y, 11, 20), end: D(y, 12, 5) }), tpl: 'question', channels: ['post', 'story'], headline: 'CADEAUBON', idea: 'Gift vouchers as a present in the shoe or for a surprise gift.' },
    { key: 'ski', title: 'Ski season: sports and ski goggles', when: (y) => ({ start: D(y, 12, 1), end: D(y, 12, 31) }), tpl: 'c-ribbon', channels: ['carousel', 'post'], headline: 'Klaar voor de piste?', idea: 'Prescription ski goggles and sports glasses for the winter holiday.' },
    { key: 'xmas', title: 'Christmas and New Year wishes', when: (y) => ({ date: D(y, 12, 25), start: D(y, 12, 15), end: D(y, 12, 31) }), tpl: 'question', channels: ['post', 'story'], headline: 'Fijne feestdagen!', idea: 'Season\'s greetings from the team plus the holiday opening hours.' },
  ];
  function suggestionsFor(y) {
    return SUGGESTIONS.map((s) => { const w = s.when(y); return Object.assign({}, s, { year: y, start: iso(w.start), end: iso(w.end), date: w.date ? iso(w.date) : null, uid: s.key + y }); });
  }
  function suggestionsBetween(a, b) {
    const ys = new Set([parse(a).getFullYear(), parse(b).getFullYear()]);
    return [...ys].flatMap(suggestionsFor).filter((s) => s.end >= a && s.start <= b).sort((x, y) => (x.start < y.start ? -1 : 1));
  }


  /* ---------- storage ---------- */
  // Every campaign record gets an "updated" time stamp when it changes, and deleted records are
  // remembered for a while. That lets two computers combine their plans through the shared folder:
  // per campaign, the newest version wins.
  let deleted = {}; // id -> time it was deleted
  const lastJSON = new Map();
  function stamp() {
    const now = Date.now(), seen = new Set();
    for (const c of plan) {
      seen.add(c.id);
      const { updated, ...rest } = c; const j = JSON.stringify(rest);
      if (lastJSON.get(c.id) !== j) { if (lastJSON.has(c.id) || !c.updated) c.updated = now; lastJSON.set(c.id, j); }
    }
    for (const id of [...lastJSON.keys()]) if (!seen.has(id)) { lastJSON.delete(id); deleted[id] = now; }
  }
  const remember = () => { for (const c of plan) { const { updated, ...rest } = c; lastJSON.set(c.id, JSON.stringify(rest)); } };
  const save = debounce(() => {
    stamp();
    DB.set('plan', JSON.stringify(plan)).catch(() => {}); DB.set('planDeleted', JSON.stringify(deleted)).catch(() => {});
    updateBadge(); if (window.Shared) Shared.soon();
  }, 400);
  function merge(items) {
    for (const it of items || []) { const i = plan.findIndex((p) => p.id === it.id); if (i >= 0) plan[i] = it; else plan.push(it); }
    save();
  }
  async function init() {
    try { const s = await DB.get('plan'); if (s) { for (const it of JSON.parse(s)) plan.push(it); remember(); } } catch (_) { /* */ }
    try { const d = await DB.get('planDeleted'); if (d) deleted = JSON.parse(d); } catch (_) { /* */ }
    await initTodos();
    updateBadge();
  }
  /* ---------- To-do list (ideas and tasks from the whole team) ----------
   * Works the same way as the plan: every item gets a change time, deleted items are remembered,
   * so the list can be combined with other computers through the shared folder. */
  let todos = [], todosDeleted = {};
  const todoJSON = new Map();
  function stampTodos() {
    const now = Date.now(), seen = new Set();
    for (const t of todos) {
      seen.add(t.id);
      const { updated, ...rest } = t; const j = JSON.stringify(rest);
      if (todoJSON.get(t.id) !== j) { if (todoJSON.has(t.id) || !t.updated) t.updated = now; todoJSON.set(t.id, j); }
    }
    for (const id of [...todoJSON.keys()]) if (!seen.has(id)) { todoJSON.delete(id); todosDeleted[id] = now; }
  }
  const rememberTodos = () => { for (const t of todos) { const { updated, ...rest } = t; todoJSON.set(t.id, JSON.stringify(rest)); } };
  const saveTodos = debounce(() => {
    stampTodos();
    DB.set('todos', JSON.stringify(todos)).catch(() => {}); DB.set('todosDeleted', JSON.stringify(todosDeleted)).catch(() => {});
    if (window.Shared) Shared.soon();
  }, 300);
  async function initTodos() {
    try { const s = await DB.get('todos'); if (s) { todos = JSON.parse(s); rememberTodos(); } } catch (_) { /* */ }
    try { const d = await DB.get('todosDeleted'); if (d) todosDeleted = JSON.parse(d); } catch (_) { /* */ }
  }
  function mergeList(list, deleted, remoteItems, remoteDeleted) {
    let changed = false;
    const keep = Date.now() - 90 * 864e5;
    for (const [id, t] of Object.entries(remoteDeleted || {})) if (!(deleted[id] >= t)) deleted[id] = t;
    for (const id of Object.keys(deleted)) if (deleted[id] < keep) delete deleted[id];
    for (const it of remoteItems || []) {
      if (deleted[it.id] >= (it.updated || 0)) continue;
      const i = list.findIndex((p) => p.id === it.id);
      if (i < 0) { list.push(it); changed = true; } else if ((it.updated || 0) > (list[i].updated || 0)) { list[i] = it; changed = true; }
    }
    for (let i = list.length - 1; i >= 0; i--) if (deleted[list[i].id] >= (list[i].updated || 0)) { list.splice(i, 1); changed = true; }
    return changed;
  }

  // For the shared folder: what this computer knows, and combining it with what another computer wrote
  function exportShared() { stamp(); stampTodos(); return { items: plan, deleted, todos, todosDeleted }; }
  const sharedText = (o) => JSON.stringify({ items: o?.items || [], deleted: o?.deleted || {}, todos: o?.todos || [], todosDeleted: o?.todosDeleted || {} });
  function importShared(remote) {
    if (!remote) return false;
    stamp(); stampTodos();
    if (mergeList(todos, todosDeleted, remote.todos, remote.todosDeleted)) {
      rememberTodos();
      DB.set('todos', JSON.stringify(todos)).catch(() => {}); DB.set('todosDeleted', JSON.stringify(todosDeleted)).catch(() => {});
      if (!document.getElementById('view-planner')?.classList.contains('hidden')) renderPlanner();
    }
    let changed = false;
    const keep = Date.now() - 90 * 864e5; // forget deletions after 90 days
    for (const [id, t] of Object.entries(remote.deleted || {})) if (!(deleted[id] >= t)) deleted[id] = t;
    for (const id of Object.keys(deleted)) if (deleted[id] < keep) delete deleted[id];
    for (const it of remote.items || []) {
      if (deleted[it.id] >= (it.updated || 0)) continue;
      const i = plan.findIndex((p) => p.id === it.id);
      if (i < 0) { plan.push(it); changed = true; } else if ((it.updated || 0) > (plan[i].updated || 0)) { plan[i] = it; changed = true; }
    }
    const before = plan.length;
    plan = plan.filter((c) => !(deleted[c.id] >= (c.updated || 0)));
    if (plan.length !== before) changed = true;
    if (changed) {
      remember();
      DB.set('plan', JSON.stringify(plan)).catch(() => {}); DB.set('planDeleted', JSON.stringify(deleted)).catch(() => {});
      updateBadge();
      if (!document.getElementById('view-planner')?.classList.contains('hidden')) renderPlanner();
    }
    return changed;
  }
  // The orange number on the Planner tab: designs and campaigns due in the next 2 weeks that aren't posted yet
  function updateBadge() {
    const b = $('#plannerBadge'); if (!b) return;
    const t = today(), soon = iso(addDays(new Date(), 14));
    const posts = Projects.posts().filter((x) => x.page.status !== 'posted' && x.page.postDate >= t && x.page.postDate <= soon).length;
    const camps = plan.filter((c) => c.status !== 'posted' && c.start <= soon && c.end >= t && !hasDatedDesigns(c)).length;
    const n = posts + camps;
    b.textContent = n || ''; b.classList.toggle('hidden', !n);
    b.title = n ? T(`${n} planned in the next 2 weeks`) : '';
  }
  const hasDatedDesigns = (c) => Projects.posts().some((x) => x.page.campaignId === c.id);

  /* ---------- campaign records ---------- */
  function newCampaign(o = {}) {
    const d = o.start || today();
    const c = Object.assign({ id: uid('c'), title: T('New campaign'), start: d, end: iso(addDays(parse(d), 13)), date: null, channels: ['post', 'story'], status: 'planned', color: COLORS[plan.length % COLORS.length], headline: '', notes: '', tpl: 'question', suggestion: null }, o);
    plan.push(c); save(); return c;
  }
  function fromSuggestion(s) {
    const c = newCampaign({ title: T(s.title), start: s.start, end: s.end, date: s.date, channels: [...s.channels], headline: s.headline, notes: T(s.idea), tpl: s.tpl, suggestion: s.uid, status: 'idea', theme: SUGG_THEME[s.key] || 'sale' });
    editId = c.id; side = 'edit'; const d = parse(s.date || s.start); view.y = d.getFullYear(); view.m = d.getMonth(); renderPlanner();
    toast(T(`"${T(s.title)}" added to your plan`));
  }
  const pagesOf = (c) => state.pages.filter((p) => p.campaignId === c.id);
  const isReel = (c) => c.kind === 'reel';
  const emptyScript = () => ({ hook: '', shots: ['', '', ''], close: T('Maak een afspraak via www.optiekjanssen.nl'), who: '', filmed: false });
  // A Reel in the plan: one day, channel "reel", and a script card
  function newReel(o = {}) {
    const d = o.date || o.start || today();
    const { date, ...rest } = o;
    return newCampaign(Object.assign({ title: T('Reel'), start: d, end: d, date: d, channels: ['reel'], tpl: 'r-cover', status: 'idea' }, rest, { kind: 'reel', script: Object.assign(emptyScript(), o.script || {}) }));
  }
  // Make the Reel pieces (cover, title card, end card) for a Reel in the plan
  function createReelDesigns(c) {
    const sc = c.script || {};
    const ctaLine = (sc.close || '').split('\n')[0].replace(/\s+via\s+.*$/i, '').trim();
    const made = newReelKit({ headline: c.headline, cta: ctaLine && ctaLine.length <= 28 ? ctaLine : '' });
    for (const p of made) { p.campaignId = c.id; if (c.theme) p.theme = c.theme; if (c.title && c.title !== T('Reel')) p.name = `${c.title} – ${p.name}`; }
    made[0].postDate = c.date || c.start; made[0].status = 'todo'; // only the cover is planned: it's the one people see in the calendar
    state.pages.push(...made);
    if (state.pages.length - made.length === 1) {
      const first = state.pages[0];
      if (!first.campaignId && first.elements.every((e) => !(e.type === 'image' && e.imgId && !e.imgId.startsWith('__')))) state.pages.shift();
    }
    if (c.status === 'idea' || c.status === 'planned') c.status = 'designing';
    save();
    switchPage(state.pages.indexOf(made[0]));
    showView('design');
    toast(T('Reel cover, title card and end card created. Add a photo to the cover and check the texts.'));
  }
  function scriptText(c) {
    const sc = c.script || {};
    const lines = [`${c.title} (${nice(c.date || c.start)})`, ''];
    if (sc.hook) lines.push(T('Opening line (first 2 seconds)') + ': ' + sc.hook);
    (sc.shots || []).forEach((x, i) => { if (x) lines.push(`${T('Shot')} ${i + 1}: ${x}`); });
    if (sc.close) lines.push(T('Closing line') + ': ' + sc.close);
    if (sc.who) lines.push(T('Who is in it') + ': ' + sc.who);
    return lines.join('\n');
  }

  // Create a design page for every channel of the campaign, with its headline filled in
  function createDesigns(c) {
    if (isReel(c)) return createReelDesigns(c);
    if (!c.channels.length) return toast('Choose at least one channel first');
    const made = [];
    for (const ch of c.channels) {
      const f = CHANNELS[ch]; if (!f) continue;
      let p;
      const isCarouselTpl = CAROUSEL_TEMPLATES.some((t) => t.id === c.tpl);
      if (f.carousel) p = newCarousel(f.carousel, f.w, f.h, isCarouselTpl ? c.tpl : 'c-wave');
      else p = newPage(f.w, f.h, isCarouselTpl ? 'question' : c.tpl);
      p.name = `${c.title} – ${T(f.label)}`; p.campaignId = c.id; if (c.theme) p.theme = c.theme;
      p.postDate = c.date || c.start; p.status = 'todo';
      if (c.headline) {
        const texts = p.elements.filter((e) => e.type === 'text');
        const target = texts.find((e) => e.role === 'headline') || (texts.length ? texts.reduce((a, b) => (b.size > a.size ? b : a)) : null);
        if (target) { target.text = c.headline; fitTextToWidth(target); }
        else { // picture-only template: add the headline as white text near the top
          const u = Math.min(p.w, p.h) / 1080;
          const t = mkText(c.headline, { role: 'headline', x: 60 * u, y: p.h * 0.1, w: p.w - 120 * u, size: 110 * u, weight: 800, align: 'center', fill: { type: 'solid', color: '#FFFFFF' }, shadow: { on: true, color: '#000000', opacity: 0.45, blur: 24, x: 0, y: 6 } });
          fitTextToWidth(t); p.elements.push(t);
        }
      }
      made.push(p);
    }
    state.pages.push(...made);
    // if the only existing page is an untouched starting page, drop it
    if (state.pages.length > made.length && state.pages.length - made.length === 1) {
      const first = state.pages[0];
      if (!first.campaignId && first.elements.every((e) => !(e.type === 'image' && e.imgId && !e.imgId.startsWith('__')))) state.pages.shift();
    }
    if (c.status === 'idea' || c.status === 'planned') c.status = 'designing';
    save();
    switchPage(state.pages.indexOf(made[0]));
    showView('design');
    toast(T(`Created ${made.length} designs for "${c.title}". Add your photos and check the texts.`));
  }

  /* ---------- Themes and balance ----------
   * Every post, Reel and campaign can carry a theme. The checks below are simple counts over the
   * coming four weeks: is there a Reel every week, are there long gaps, and are there too many
   * sale posts in a row. */
  const SUGG_THEME = { glaucoma: 'expert', hayfever: 'expert', school: 'expert', sightday: 'expert', dark: 'expert', diabetes: 'expert', insurance: 'expert', spring: 'only', autumn: 'only', sunglasses: 'only', ski: 'only' };
  const REEL_IDEAS = [
    { theme: 'humor', title: 'Honest advice: "that one doesn\'t suit you"', hook: 'Wij zeggen het eerlijk als een bril je níét staat 😅', shots: ['Klant zet een veel te grote bril op', 'Collega kijkt bedenkelijk in de camera', 'Volgende bril… nog erger', 'Laatste bril: perfect, iedereen klapt'] },
    { theme: 'humor', title: 'POV: your optician sees your old glasses', hook: 'POV: je opticien ziet je oude bril', shots: ['Close-up van een gelijmde, scheve bril', 'Opticien reageert overdreven geschrokken', 'Snelle montage: nieuwe bril uitzoeken', 'Klant blij met de nieuwe bril'] },
    { theme: 'family', title: 'Then and now: 70 years in the same shop', hook: '70 jaar geleden begon het hier. Kijk nu eens.', shots: ['Oude foto van de winkel, in de hand gehouden', 'Dezelfde plek nu, vanuit dezelfde hoek', 'De generaties naast elkaar', 'Logo op de deur'] },
    { theme: 'family', title: 'Three generations, one question', hook: 'Drie generaties opticien, één vraag: wat is de mooiste bril ooit?', shots: ['Opa antwoordt', 'Vader antwoordt', 'Zoon antwoordt', 'Alle drie lachen samen'] },
    { theme: 'only', title: 'Only here: one frame and why we chose it', hook: 'Deze bril vind je nergens anders in de regio.', shots: ['Montuur uit de verpakking halen', 'Close-up van de details en het materiaal', 'Iemand zet hem op', 'Eén zin: waarom wij dit merk kozen'] },
    { theme: 'only', title: 'Just arrived: you see them first', hook: 'Net binnen. Jij ziet ze als eerste.', shots: ['Doos gaat open', 'Snel achter elkaar: 4 monturen', 'Favoriet van het team', 'Rek met de nieuwe collectie'] },
    { theme: 'customers', title: 'The moment they see sharp again', hook: 'Het moment dat ze weer scherp zien 😍', shots: ['Klant komt binnen', 'Bril wordt opgezet', 'Reactie in de spiegel', 'Duim omhoog (met toestemming, en tag ze)'] },
    { theme: 'customers', title: 'Old glasses vs. new glasses', hook: 'Oude bril vs. nieuwe bril: raad welke ze koos', shots: ['Oude bril op', 'Drie opties naast elkaar', 'Klant kiest', 'Onthulling met de nieuwe bril op'] },
    { theme: 'expert', title: 'The question we get every week', hook: 'Deze vraag krijgen we élke week…', shots: ['Opticien stelt de vraag in de camera', 'Kort antwoord met een voorbeeld', 'Eén tip om zelf te doen', 'Afsluiter: maak een afspraak'] },
    { theme: 'expert', title: 'Myth or fact?', hook: 'Fabel of feit: van lezen in het donker worden je ogen slechter?', shots: ['Stelling in beeld', 'Opticien denkt na (pauze)', 'Antwoord: fabel of feit', 'Waarom, in één zin'] },
  ];
  function units() {
    const out = [];
    const reelIds = new Set(plan.filter(isReel).map((c) => c.id));
    for (const { page } of Projects.posts()) {
      if (page.reel || reelIds.has(page.campaignId)) continue;
      out.push({ d: page.postDate, reel: false, theme: page.theme || null });
    }
    for (const c of plan) {
      if (isReel(c)) out.push({ d: c.date || c.start, reel: true, theme: c.theme || null });
      else if (!hasDatedDesigns(c)) out.push({ d: c.date || c.start, reel: false, theme: c.theme || null });
    }
    return out.sort((a, b) => (a.d < b.d ? -1 : 1));
  }
  function balance() {
    const wrap = el('div', { class: 'balance' });
    const a = iso(new Date(view.y, view.m, 1)), b = iso(new Date(view.y, view.m + 1, 0));
    const all = units(), month = all.filter((x) => x.d >= a && x.d <= b);
    wrap.append(el('h3', {}, 'Theme mix'));
    if (!month.length) wrap.append(el('p', { class: 'hint' }, 'Nothing planned this month yet.'));
    else {
      const bar = el('div', { class: 'mixbar' }), legend = el('div', { class: 'mixlegend' });
      for (const th of [...THEMES, { k: null, t: 'No theme', c: '#c5ccd6' }]) {
        const n = month.filter((x) => (x.theme || null) === th.k).length; if (!n) continue;
        bar.append(el('span', { style: `flex:${n};background:${th.c}`, title: `${T(th.t)}: ${n}` }));
        legend.append(el('span', {}, el('i', { style: `background:${th.c}` }), `${T(th.t)} ${n}`));
      }
      const reels = month.filter((x) => x.reel).length;
      wrap.append(bar, legend, el('p', { class: 'hint' }, T(`${month.length} planned, of which ${reels} Reels.`)));
    }
    // warnings for the coming 4 weeks
    const t = today(), until = iso(addDays(new Date(), 27));
    const soon = all.filter((x) => x.d >= t && x.d <= until);
    const warn = [];
    const d0 = new Date(); const monday = addDays(d0, -((d0.getDay() + 6) % 7));
    for (let w = 0; w < 4; w++) {
      const ws = iso(addDays(monday, w * 7)), we = iso(addDays(monday, w * 7 + 6));
      if (!soon.some((x) => x.reel && x.d >= ws && x.d <= we)) warn.push(T('No Reel in the week of') + ' ' + nice(ws));
    }
    let prev = t;
    for (const x of [...soon, { d: until }]) {
      const gap = Math.round((parse(x.d) - parse(prev)) / 864e5);
      if (gap > 5) warn.push(T('Nothing planned from') + ' ' + nice(prev) + ' ' + T('to') + ' ' + nice(x.d));
      if (x.d > prev) prev = x.d;
    }
    for (let i = 2; i < soon.length; i++) if (soon[i].theme === 'sale' && soon[i - 1].theme === 'sale' && soon[i - 2].theme === 'sale') { warn.push(T('Three sale or holiday posts in a row around') + ' ' + nice(soon[i].d)); break; }
    const sales = soon.filter((x) => x.theme === 'sale').length;
    if (soon.length >= 4 && sales / soon.length > 0.25) warn.push(T('More than one in four posts is a sale or holiday post'));
    wrap.append(el('h3', {}, 'Next 4 weeks'));
    if (!warn.length) wrap.append(el('p', { class: 'okline' }, '✓ ', T('Good mix: a Reel every week and no long gaps.')));
    for (const w of warn.slice(0, 6)) wrap.append(el('div', { class: 'warnline', 'data-noi18n': '' }, '⚠ ' + w));
    return wrap;
  }
  function reelIdeas() {
    const wrap = el('div');
    wrap.append(el('h3', {}, 'Reel ideas per theme'));
    wrap.append(el('p', { class: 'hint' }, 'Ideas for the weeks without a holiday. Each one comes with an opening line and shots, ready to film.'));
    for (const th of THEMES.filter((x) => x.k !== 'sale')) {
      wrap.append(el('div', { class: 'themehead' }, el('i', { style: `background:${th.c}` }), T(th.t)));
      for (const r of REEL_IDEAS.filter((x) => x.theme === th.k)) {
        wrap.append(el('div', { class: 'pl-card' },
          el('b', {}, T(r.title)),
          el('div', { class: 'pl-headline', 'data-noi18n': '' }, '“' + r.hook + '”'),
          el('button', { class: 'primary', onclick: () => {
            const vm = iso(new Date(view.y, view.m, 1)), d = pickDay || (vm > today() ? vm : today());
            const c = newReel({ title: T(r.title), date: d, theme: r.theme, script: { hook: r.hook, shots: [...r.shots] } });
            edit(c.id); toast(T('Reel added to the plan. Change the date if needed.'));
          } }, '+ Plan as Reel')));
      }
    }
    return wrap;
  }

  /* ---------- .ics export (import into Outlook / Google / Apple calendar) ---------- */
  function exportIcs() {
    const posts = Projects.posts();
    if (!plan.length && !posts.length) return toast('Your plan is empty');
    const esc = (t) => String(t || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (m) => '\\' + m);
    const dt = (s) => s.replace(/-/g, '');
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Optiek Janssen//Campaign Planner//NL', 'CALSCALE:GREGORIAN'];
    for (const c of plan) {
      const chans = c.channels.map((k) => T(CHANNELS[k]?.label)).filter(Boolean).join(', ');
      lines.push('BEGIN:VEVENT', `UID:${c.id}@optiekjanssen-campaigns`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${dt(c.start)}`, `DTEND;VALUE=DATE:${dt(iso(addDays(parse(c.end), 1)))}`,
        `SUMMARY:${esc((isReel(c) ? T('Reel') : T('Campaign')) + ': ' + c.title)}`, `DESCRIPTION:${esc(isReel(c) ? scriptText(c) : `${T('Status')}: ${T(statusInfo(c.status)[1])}\n${T('Channels')}: ${chans}\n${c.headline ? T('Headline') + ': ' + c.headline + '\n' : ''}${c.notes}`)}`, 'END:VEVENT');
      if (c.date && !isReel(c)) lines.push('BEGIN:VEVENT', `UID:${c.id}-key@optiekjanssen-campaigns`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${dt(c.date)}`, `DTEND;VALUE=DATE:${dt(iso(addDays(parse(c.date), 1)))}`, `SUMMARY:${esc('★ ' + c.title)}`, 'END:VEVENT');
    }
    for (const { proj, page } of posts) {
      lines.push('BEGIN:VEVENT', `UID:${page.id}@optiekjanssen-posts`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${dt(page.postDate)}`, `DTEND;VALUE=DATE:${dt(iso(addDays(parse(page.postDate), 1)))}`,
        `SUMMARY:${esc(T('Post') + ': ' + page.name)}`, `DESCRIPTION:${esc(`${T('Campaign')}: ${proj.name}\n${T('Status')}: ${T(postStatus(page)[0])}`)}`, 'END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    const fold = (l) => { const out = []; while (l.length > 73) { out.push(l.slice(0, 73)); l = ' ' + l.slice(73); } out.push(l); return out.join('\r\n'); };
    download(new Blob([lines.map(fold).join('\r\n')], { type: 'text/calendar' }), 'optiek-janssen-planning.ics');
    toast('Calendar file downloaded. Double-click it to add the campaigns to Outlook or your calendar.');
  }

  /* ---------- UI ---------- */
  function open() { showView('planner'); }
  function close() { showView('design'); }
  const statusInfo = (k) => STATUS.find((s) => s[0] === k) || STATUS[0];
  // Status of a planned design: [label, css class]
  function postStatus(p) {
    if (p.status === 'posted') return ['Posted', 'posted'];
    if (p.status === 'ready') return [p.postDate < today() ? 'Ready, not posted yet' : '✓ Ready', 'ready'];
    return ['To do', 'todo'];
  }
  let pickDay = null;

  function renderPlanner() {
    const root = $('#planner'); if (!root) return; root.innerHTML = '';
    const head = el('div', { class: 'pl-head' },
      el('button', { class: 'tb-icon', onclick: () => shift(-1), title: 'Previous month', 'aria-label': 'Previous month' }, icon('up', 18)),
      el('div', { class: 'pl-month', 'data-noi18n': '' }, view.mode === 'year' ? String(view.y) : `${MONTHS[view.m]} ${view.y}`),
      el('button', { class: 'tb-icon', onclick: () => shift(1), title: 'Next month', 'aria-label': 'Next month' }, icon('down', 18)),
      el('button', { onclick: () => { const d = new Date(); view.y = d.getFullYear(); view.m = d.getMonth(); renderPlanner(); } }, 'Today'),
      el('div', { class: 'spacer' }),
      el('div', { class: 'seg' },
        el('button', { class: view.mode === 'month' ? 'on' : '', onclick: () => { view.mode = 'month'; renderPlanner(); } }, 'Month'),
        el('button', { class: view.mode === 'year' ? 'on' : '', onclick: () => { view.mode = 'year'; renderPlanner(); } }, 'Year'),
        el('button', { class: view.mode === 'list' ? 'on' : '', onclick: () => { view.mode = 'list'; renderPlanner(); } }, 'List')),
      el('button', { onclick: exportIcs, title: 'Download a calendar file for Outlook, Google or Apple Calendar', style: 'display:flex;align-items:center;gap:6px' }, icon('calendar', 16), 'Add to Outlook'),
      el('button', { class: 'primary', style: 'display:flex;align-items:center;gap:6px', onclick: () => { pickDay = view.m === new Date().getMonth() && view.y === new Date().getFullYear() ? today() : iso(new Date(view.y, view.m, 1)); side = 'day'; renderPlanner(); } }, icon('plus', 16), 'Plan a post'));
    // the arrows: rotate the up/down icons to point left/right
    head.querySelectorAll('.tb-icon svg').forEach((s) => (s.style.transform = 'rotate(-90deg)'));
    const body = el('div', { class: 'pl-body' });
    const main = el('div', { class: 'pl-main' });
    main.append(view.mode === 'month' ? monthView() : view.mode === 'year' ? yearView() : listView());
    body.append(main, sidePanel());
    root.append(head, body);
  }
  function shift(n) {
    if (view.mode === 'year') view.y += n;
    else { view.m += n; if (view.m < 0) { view.m = 11; view.y--; } if (view.m > 11) { view.m = 0; view.y++; } }
    renderPlanner();
  }

  function chip(c, extra = '') {
    const st = statusInfo(c.status);
    return el('div', { class: 'pl-chip ' + extra + (c.status === 'posted' ? ' done' : ''), style: `background:${c.color}`, title: `${c.title} (${niceRange(c.start, c.end)}) · ${T(st[1])}`, 'data-noi18n': '', onclick: (ev) => { ev.stopPropagation(); editId = c.id; side = 'edit'; renderPlanner(); } },
      el('span', { class: 'dot', style: `background:${st[2]}` }), isReel(c) ? `🎬 ${c.title}${c.script?.filmed ? ' ✓' : ''}` : c.title);
  }
  function postEl(x) {
    const [label, cls] = postStatus(x.page);
    return el('div', { class: 'pl-post ' + cls, style: themeInfo(x.page.theme) ? `box-shadow:inset 3px 0 0 ${themeInfo(x.page.theme).c}` : null, title: `${x.page.name} · ${x.proj.name}`, onclick: (ev) => { ev.stopPropagation(); openPage(x.proj.id, x.page.id); } },
      el('img', { src: x.page.thumb, alt: '' }),
      el('div', { class: 'tx' }, el('span', { class: 'tt', 'data-noi18n': '' }, x.page.name), el('span', { class: 'st-' + cls }, label)));
  }
  function monthView() {
    const first = new Date(view.y, view.m, 1), startOff = (first.getDay() + 6) % 7;
    const gridStart = addDays(first, -startOff);
    const wrap = el('div', { class: 'pl-cal' });
    for (const d of DAYS) wrap.append(el('div', { class: 'pl-dow', 'data-noi18n': '' }, d));
    const a = iso(gridStart), b = iso(addDays(gridStart, 41));
    const sugg = suggestionsBetween(a, b).filter((s) => !plan.some((c) => c.suggestion === s.uid));
    const posts = Projects.posts();
    const t = today();
    for (let i = 0; i < 42; i++) {
      const d = addDays(gridStart, i), ds = iso(d);
      const cell = el('div', { class: 'pl-day' + (d.getMonth() !== view.m ? ' other' : '') + (ds === t ? ' today' : '') + (ds === pickDay && side === 'day' ? ' picked' : ''), onclick: () => { pickDay = ds; side = 'day'; renderPlanner(); }, title: 'Click to plan something on this day' },
        el('div', { class: 'num' }, d.getDate()));
      for (const x of posts) if (x.page.postDate === ds) cell.append(postEl(x));
      for (const c of plan) if (c.start <= ds && c.end >= ds && (isReel(c) || !hasDatedDesigns(c))) cell.append(chip(c, (c.start === ds || d.getDay() === 1 ? 'first' : 'cont') + (isReel(c) ? ' reel' : '')));
      for (const c of plan) if (c.date === ds && !isReel(c)) cell.append(el('div', { class: 'pl-key', style: `color:${c.color}`, 'data-noi18n': '' }, '★ ' + c.title));
      for (const s of sugg) if ((s.date || s.start) === ds) cell.append(el('div', { class: 'pl-sugg', title: T(s.idea), onclick: (ev) => { ev.stopPropagation(); side = 'ideas'; renderPlanner(); setTimeout(() => document.getElementById('sg-' + s.uid)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50); } }, T('Idea') + ': ' + T(s.title)));
      wrap.append(cell);
    }
    return el('div', {}, wrap, el('p', { class: 'hint' }, 'Click a day to plan a post. A picture is a planned design: click it to open it. Gold dashed = still to do, faded = posted, ★ = key day of a campaign.'));
  }
  function yearView() {
    const wrap = el('div', { class: 'pl-year' });
    const posts = Projects.posts();
    for (let m = 0; m < 12; m++) {
      const a = iso(new Date(view.y, m, 1)), b = iso(new Date(view.y, m + 1, 0));
      const cs = plan.filter((c) => c.start <= b && c.end >= a && (isReel(c) || !hasDatedDesigns(c))).sort((x, y) => (x.start < y.start ? -1 : 1));
      const ps = posts.filter((x) => x.page.postDate >= a && x.page.postDate <= b);
      const ss = suggestionsBetween(a, b).filter((s) => (s.date || s.start) >= a && (s.date || s.start) <= b);
      wrap.append(el('div', { class: 'pl-ym' + (m === new Date().getMonth() && view.y === new Date().getFullYear() ? ' today' : ''), onclick: () => { view.m = m; view.mode = 'month'; renderPlanner(); } },
        el('div', { class: 'pl-ymh', 'data-noi18n': '' }, MONTHS[m]),
        ps.length ? el('div', { class: 'pl-ymthumbs' }, ps.slice(0, 8).map((x) => el('img', { src: x.page.thumb, alt: '', title: x.page.name }))) : null,
        cs.map((c) => chip(c, 'first')),
        ss.filter((s) => !plan.some((c) => c.suggestion === s.uid)).map((s) => el('div', { class: 'pl-sugg' }, T('Idea') + ': ' + T(s.title)))));
    }
    return wrap;
  }
  function listView() {
    const wrap = el('div', { class: 'pl-list' });
    const t = today();
    const items = [
      ...Projects.posts().map((x) => ({ d: x.page.postDate, post: x })),
      ...plan.filter((c) => isReel(c) || !hasDatedDesigns(c)).map((c) => ({ d: c.start, camp: c })),
    ].sort((a, b) => (a.d < b.d ? -1 : 1));
    if (!items.length) wrap.append(el('p', { class: 'hint' }, 'Nothing planned yet. Give a design a date, pick an idea on the right, or click "Plan a post".'));
    let lastM = '';
    for (const it of items) {
      const mk = it.d.slice(0, 7);
      if (mk !== lastM) { lastM = mk; const d = parse(it.d); wrap.append(el('h3', { 'data-noi18n': '' }, `${MONTHS[d.getMonth()]} ${d.getFullYear()}`)); }
      if (it.post) {
        const { proj, page } = it.post; const [label, cls] = postStatus(page);
        wrap.append(el('div', { class: 'pl-row' + (page.postDate < t ? ' past' : ''), onclick: () => openPage(proj.id, page.id) },
          el('img', { src: page.thumb, alt: '' }),
          el('div', { class: 'grow' }, el('b', { 'data-noi18n': '' }, page.name), el('div', { class: 'muted small' }, `${nice(page.postDate)} · ${T('Campaign')}: ${proj.name}`)),
          el('span', { class: 'st-' + cls }, label)));
      } else {
        const c = it.camp, st = statusInfo(c.status);
        wrap.append(el('div', { class: 'pl-row' + (c.end < t ? ' past' : ''), onclick: () => { editId = c.id; side = 'edit'; renderPlanner(); } },
          el('span', { class: 'bar', style: `background:${c.color}` }),
          el('div', { class: 'grow' }, el('b', { 'data-noi18n': '' }, isReel(c) ? '🎬 ' + c.title : c.title), el('div', { class: 'muted small' }, isReel(c) ? `${nice(c.start)} · ${T('Reel')} · ${T(c.script?.filmed ? 'Filmed' : 'Not filmed yet')}` : `${niceRange(c.start, c.end)} · ${c.channels.map((k) => T(CHANNELS[k]?.label)).filter(Boolean).join(', ') || T('no channels')}`)),
          el('span', { class: 'pill', style: `background:${st[2]}` }, st[1])));
      }
    }
    return wrap;
  }

  function glance() {
    const a = iso(new Date(view.y, view.m, 1)), b = iso(new Date(view.y, view.m + 1, 0));
    const ps = Projects.posts().filter((x) => x.page.postDate >= a && x.page.postDate <= b);
    const n = (k) => ps.filter((x) => (x.page.status || 'todo') === k).length;
    return el('div', {},
      el('h3', { style: 'margin-top:0' }, view.mode === 'year' ? T('This year') : `${MONTHS[view.m]} ${T('at a glance')}`),
      el('div', { class: 'glance' },
        el('div', { class: 'g1' }, el('b', {}, n('ready')), el('span', {}, 'Ready')),
        el('div', { class: 'g2' }, el('b', {}, n('todo')), el('span', {}, 'To do')),
        el('div', { class: 'g3' }, el('b', {}, n('posted')), el('span', {}, 'Posted'))));
  }
  function sidePanel() {
    const box = el('div', { class: 'pl-side' });
    box.append(el('div', { class: 'pl-tabs seg' },
      el('button', { class: side === 'ideas' ? 'on' : '', onclick: () => { side = 'ideas'; renderPlanner(); } }, 'Ideas'),
      el('button', { class: side === 'todo' ? 'on' : '', onclick: () => { side = 'todo'; renderPlanner(); } }, T('To-do'), openTodos() ? el('span', { class: 'tabcount' }, String(openTodos())) : null),
      el('button', { class: side === 'edit' ? 'on' : '', onclick: () => { side = 'edit'; renderPlanner(); } }, isReel(plan.find((x) => x.id === editId) || {}) ? 'Reel' : 'Campaign'),
      pickDay ? el('button', { class: side === 'day' ? 'on' : '', onclick: () => { side = 'day'; renderPlanner(); } }, 'Day') : null));
    const inner = el('div', { class: 'pl-sidein' });
    box.append(inner);
    if (view.mode === 'month' && side !== 'todo') { inner.append(glance()); if (side === 'ideas') inner.append(balance()); }
    if (side === 'todo') inner.append(todoPanel()); else if (side === 'edit') inner.append(editor()); else if (side === 'day' && pickDay) inner.append(dayPanel()); else inner.append(ideas());
    return box;
  }
  const openTodos = () => todos.filter((t) => !t.done).length;
  let showDone = false, draftPhoto = null;
  // A to-do photo is shrunk to at most 1200 px and saved as JPEG inside the item itself,
  // so it travels with the list through the shared folder (about 100–200 KB per photo).
  async function todoPhoto(file) {
    if (!file) return null;
    if (/image\/hei[cf]/i.test(file.type) || /\.(heic|heif)$/i.test(file.name || '')) { file = window.HEIC ? await HEIC.toJpeg(file) : null; if (!file) return null; }
    const url = URL.createObjectURL(file);
    try {
      const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const k = Math.min(1, 1200 / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.82);
    } catch (_) { toast('This image type can\'t be opened (iPhone HEIC? Export it as JPG first).'); return null; } finally { URL.revokeObjectURL(url); }
  }
  // Opens a hidden file picker and hands the chosen photo (already shrunk) to done()
  function pickTodoPhoto(done) {
    const f = el('input', { type: 'file', accept: 'image/*,.heic,.heif', style: 'display:none' });
    f.addEventListener('change', async () => { const src = await todoPhoto(f.files[0]); f.remove(); if (src) done(src); });
    document.body.append(f); f.click();
  }
  function showTodoPhoto(src) {
    const ov = el('div', { class: 'todo-lightbox', onclick: () => ov.remove() }, el('img', { src, alt: '' }));
    document.body.append(ov);
  }
  // The team's to-do list: anyone can add an idea or task, tick it off, or turn it into a campaign
  function todoPanel() {
    const wrap = el('div', { class: 'todo' });
    wrap.append(el('h3', { style: 'margin-top:0' }, 'To-do list'));
    wrap.append(el('p', { class: 'hint' }, 'Ideas and tasks for everyone. With a shared folder, colleagues see the same list.'));
    let me = ''; try { me = localStorage.getItem('oj-name') || ''; } catch (_) { /* */ }
    const by = el('input', { type: 'text', value: me, placeholder: T('Your name'), 'data-noi18n': '', class: 'todo-by' });
    by.addEventListener('change', () => { try { localStorage.setItem('oj-name', by.value.trim()); } catch (_) { /* */ } });
    const title = el('input', { type: 'text', placeholder: T('Name, e.g. Photos of the new frames'), 'data-noi18n': '', class: 'todo-title-in' });
    const desc = el('textarea', { rows: 3, placeholder: T('Description (optional)…'), 'data-noi18n': '' });
    let photo = draftPhoto;
    const prev = el('div', { class: 'todo-photo-prev' });
    const drawPrev = () => {
      prev.replaceChildren();
      if (photo) prev.append(el('img', { src: photo, alt: '' }), el('button', { class: 'link', onclick: () => { photo = draftPhoto = null; drawPrev(); } }, T('Remove picture')));
      else prev.append(el('button', { class: 'link', onclick: () => pickTodoPhoto((s) => { photo = draftPhoto = s; drawPrev(); }) }, '📷 ' + T('Add a picture')));
    };
    drawPrev();
    const add = () => {
      const n = title.value.trim(), d = desc.value.trim();
      if (!n && !d) { title.focus(); return; }
      const who = by.value.trim(); try { localStorage.setItem('oj-name', who); } catch (_) { /* */ }
      todos.unshift({ id: uid('t'), title: n || d.split('\n')[0].slice(0, 80), text: n ? d : d.split('\n').slice(1).join('\n').trim(), photo: photo || null, by: who, done: false, created: Date.now() });
      draftPhoto = null;
      saveTodos(); renderPlanner();
      setTimeout(() => document.querySelector('.todo .todo-title-in')?.focus(), 0);
    };
    title.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); desc.focus(); } });
    wrap.append(el('div', { class: 'todo-add' },
      el('label', { class: 'todo-field' }, el('small', { class: 'muted' }, 'Name'), title),
      el('label', { class: 'todo-field' }, el('small', { class: 'muted' }, 'Description'), desc),
      prev,
      el('div', { class: 'todo-addrow' }, el('label', {}, el('small', { class: 'muted' }, 'Added by'), by),
        el('button', { class: 'primary', onclick: add }, '+ Add to list'))));
    const when = (t) => new Date(t).toLocaleDateString(LANG === 'nl' ? 'nl-NL' : 'en-GB', { day: 'numeric', month: 'short' });
    const item = (t) => {
      const box = el('input', { type: 'checkbox', 'aria-label': 'Done' }); box.checked = !!t.done;
      box.addEventListener('change', () => { t.done = box.checked; t.doneAt = box.checked ? Date.now() : null; saveTodos(); renderPlanner(); });
      const camp = t.campaignId && plan.find((c) => c.id === t.campaignId);
      const head = t.title || (t.text || '').split('\n')[0];
      const body = t.title ? (t.text || '') : (t.text || '').split('\n').slice(1).join('\n').trim();
      const setPhoto = (s) => { t.photo = s; saveTodos(); renderPlanner(); };
      return el('div', { class: 'todo-item' + (t.done ? ' done' : '') }, box,
        el('div', { class: 'todo-body' },
          el('div', { class: 'todo-title', 'data-noi18n': '' }, head),
          body ? el('div', { class: 'todo-text', 'data-noi18n': '' }, body) : null,
          t.photo ? el('img', { class: 'todo-thumb', src: t.photo, alt: '', title: T('Click to enlarge'), onclick: () => showTodoPhoto(t.photo) }) : null,
          el('div', { class: 'todo-meta' }, (t.by ? t.by + ' · ' : '') + when(t.created || t.updated || Date.now()),
            !t.done ? (camp ? el('button', { class: 'link', onclick: () => edit(camp.id) }, T('In the plan') + ' →')
              : el('button', { class: 'link', onclick: () => { const c = newCampaign({ title: head.slice(0, 60), notes: [head, body].filter(Boolean).join('\n'), status: 'idea' }); t.campaignId = c.id; saveTodos(); editId = c.id; side = 'edit'; renderPlanner(); } }, T('Plan it'))) : null,
            t.photo ? el('button', { class: 'link', onclick: () => setPhoto(null) }, T('Remove picture'))
              : el('button', { class: 'link', onclick: () => pickTodoPhoto(setPhoto) }, '📷 ' + T('Add a picture')))),
        el('button', { class: 'todo-del', title: 'Delete', 'aria-label': 'Delete', onclick: () => { if (!confirm(T('Delete this item from the list?'))) return; todos = todos.filter((x) => x !== t); saveTodos(); renderPlanner(); } }, '×'));
    };
    const open = todos.filter((t) => !t.done).sort((a, b) => (b.created || 0) - (a.created || 0)), done = todos.filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    if (!open.length) wrap.append(el('p', { class: 'hint' }, 'Nothing on the list. Add the first idea above.'));
    for (const t of open) wrap.append(item(t));
    if (done.length) {
      wrap.append(el('button', { class: 'link todo-toggle', onclick: () => { showDone = !showDone; renderPlanner(); } }, (showDone ? '▾ ' : '▸ ') + T(`Done (${done.length})`)));
      if (showDone) for (const t of done) wrap.append(item(t));
    }
    return wrap;
  }
  // Plan something on one day: a new design, an existing design, or a whole campaign
  function dayPanel() {
    const ds = pickDay, wrap = el('div');
    wrap.append(el('h3', {}, T('Plan for') + ' ' + fmtDate(ds, { weekday: 'long', day: 'numeric', month: 'long' })));
    wrap.append(el('button', { class: 'primary block', onclick: async () => {
      const p = Object.assign(newPage(2160, 2880, 'frame'), { name: T('Post') + ' ' + fmtDate(ds), postDate: ds, status: 'todo' });
      state.pages.push(p); switchPage(state.pages.length - 1); showView('design'); setTool('templates');
      toast(T(`New design added to "${state.name}" for ${fmtDate(ds, { day: 'numeric', month: 'long' })}`));
    } }, '+ New design for this day'));
    wrap.append(el('p', { class: 'hint' }, T('It is added to the campaign that is open now:') + ' ' + state.name));
    wrap.append(el('button', { class: 'block', onclick: () => { const c = newCampaign({ start: ds }); editId = c.id; side = 'edit'; renderPlanner(); } }, '+ Plan a whole campaign from this day'));
    wrap.append(el('button', { class: 'block', onclick: () => { const c = newReel({ date: ds }); editId = c.id; side = 'edit'; renderPlanner(); } }, '+ Plan a Reel on this day (with script)'));
    const und = Projects.undated();
    wrap.append(el('h3', {}, 'Or give an existing design this date'));
    if (!und.length) wrap.append(el('p', { class: 'hint' }, 'All your designs already have a date.'));
    const g = el('div', { class: 'undated' });
    for (const { proj, page } of und.slice(0, 24)) {
      g.append(el('button', { title: `${page.name} · ${proj.name}`, onclick: async () => { await Projects.setPageDate(proj.id, page.id, ds); renderPlanner(); toast(T('Planned for') + ' ' + fmtDate(ds, { day: 'numeric', month: 'long' })); } },
        el('img', { src: page.thumb, alt: '' }), el('span', { 'data-noi18n': '' }, page.name)));
    }
    wrap.append(g);
    return wrap;
  }
  function ideas() {
    const wrap = el('div');
    const a = iso(new Date(view.y, view.m, 1)), b = iso(new Date(view.y, view.m + 2, 0));
    const t = today();
    wrap.append(el('p', { class: 'hint' }, T(`Ideas for ${MONTHS[view.m]} and ${MONTHS[(view.m + 1) % 12]}`) + '. ' + T('Based on Dutch holidays, Limburg traditions and good moments for an optician.')));
    const list = suggestionsBetween(a, b).filter((s) => s.end >= t || view.y > new Date().getFullYear());
    if (!list.length) wrap.append(el('p', { class: 'hint' }, 'No suggestions for these months. Try the next month.'));
    for (const s of list) {
      const planned = plan.find((c) => c.suggestion === s.uid);
      wrap.append(el('div', { class: 'pl-card', id: 'sg-' + s.uid },
        el('div', { class: 'pl-cardh' }, el('b', {}, T(s.title)), el('span', { class: 'muted small' }, s.date ? `${nice(s.date)} (${T('post from')} ${nice(s.start)})` : niceRange(s.start, s.end))),
        el('div', { class: 'small' }, T(s.idea)),
        el('div', { class: 'pl-headline', 'data-noi18n': '' }, '“' + s.headline.replace(/\n/g, ' ') + '”'),
        el('div', { class: 'pl-tags' }, s.channels.map((k) => el('span', { class: 'tag' }, CHANNELS[k].label))),
        planned ? el('button', { onclick: () => { editId = planned.id; side = 'edit'; renderPlanner(); } }, '✓ Planned, open it')
          : el('button', { class: 'primary', onclick: () => fromSuggestion(s) }, '+ Add to plan')));
    }
    wrap.append(reelIdeas());
    return wrap;
  }
  function editor() {
    const c = plan.find((x) => x.id === editId);
    const wrap = el('div');
    if (!c) { wrap.append(el('p', { class: 'hint' }, 'Select a campaign in the calendar, add one from the ideas, or click a day.')); return wrap; }
    if (isReel(c)) return reelEditor(c);
    const upd = () => { save(); refreshMain(); };
    const inp = (key, type = 'text') => { const i = el('input', { type, value: c[key] || '', 'data-noi18n': '' }); i.addEventListener('input', () => { c[key] = i.value || (type === 'date' ? c[key] : ''); upd(); }); return i; };
    wrap.append(el('label', { class: 'pl-lbl' }, 'Campaign name'), inp('title'));
    const s = inp('start', 'date'), e = inp('end', 'date');
    s.addEventListener('change', () => { if (c.end < c.start) { c.end = c.start; e.value = c.end; } upd(); });
    e.addEventListener('change', () => { if (c.end < c.start) { c.start = c.end; s.value = c.start; } upd(); });
    wrap.append(el('div', { class: 'grid2' }, el('div', {}, el('label', { class: 'pl-lbl' }, 'Start posting'), s), el('div', {}, el('label', { class: 'pl-lbl' }, 'Ends'), e)));
    const k = el('input', { type: 'date', value: c.date || '' }); k.addEventListener('change', () => { c.date = k.value || null; upd(); });
    wrap.append(el('label', { class: 'pl-lbl' }, 'Key day (optional, e.g. Mother\'s Day itself)'), k);
    const st = el('select', {}, STATUS.map(([v, l]) => el('option', { value: v }, l))); st.value = c.status;
    st.addEventListener('change', () => { c.status = st.value; upd(); });
    wrap.append(el('label', { class: 'pl-lbl' }, 'Status'), st);
    wrap.append(el('label', { class: 'pl-lbl' }, 'Theme'), themeSelect(c.theme, (v) => { c.theme = v; upd(); }));
    wrap.append(el('label', { class: 'pl-lbl' }, 'Colour in calendar'), el('div', { class: 'swatches', style: 'margin:0 0 6px' }, COLORS.map((col) => el('span', { class: 'sw' + (c.color === col ? ' on' : ''), style: `background:${col}`, onclick: () => { c.color = col; upd(); renderPlanner(); } }))));
    wrap.append(el('label', { class: 'pl-lbl' }, 'Channels (one design is made for each)'));
    const chs = el('div', { class: 'pl-chs' });
    for (const [key, f] of Object.entries(CHANNELS)) {
      const cb = el('input', { type: 'checkbox' }); cb.checked = c.channels.includes(key);
      cb.addEventListener('change', () => { c.channels = cb.checked ? [...c.channels, key] : c.channels.filter((x) => x !== key); upd(); });
      chs.append(el('label', {}, cb, el('span', {}, f.label), el('small', { class: 'muted' }, f.carousel ? T(`${f.carousel} slides`) : `${f.w}×${f.h}`)));
    }
    wrap.append(chs);
    const tp = el('select', {}, [...(window.MyTemplates ? MyTemplates.all() : TEMPLATES), ...CAROUSEL_TEMPLATES].map((t) => el('option', { value: t.id }, (t.id.startsWith('c-') ? T('Carousel') + ': ' : '') + (t.custom ? t.name : T(t.name))))); tp.value = TEMPLATE_ALIAS[c.tpl] || c.tpl;
    tp.addEventListener('change', () => { c.tpl = tp.value; upd(); });
    wrap.append(el('label', { class: 'pl-lbl' }, 'Template'), tp);
    const hl = el('textarea', { rows: 2, 'data-noi18n': '' }); hl.value = c.headline; hl.addEventListener('input', () => { c.headline = hl.value; upd(); });
    wrap.append(el('label', { class: 'pl-lbl' }, 'Headline (goes into the designs)'), hl);
    const nt = el('textarea', { rows: 4, 'data-noi18n': '' }); nt.value = c.notes; nt.addEventListener('input', () => { c.notes = nt.value; upd(); });
    wrap.append(el('label', { class: 'pl-lbl' }, 'Notes / idea'), nt);
    const n = pagesOf(c).length;
    wrap.append(el('button', { class: 'primary block', onclick: () => createDesigns(c) }, n ? T(`Create designs again (${c.channels.length})`) : T(`Create ${c.channels.length} designs`)));
    if (n) wrap.append(el('button', { class: 'block', onclick: () => { switchPage(state.pages.indexOf(pagesOf(c)[0])); close(); } }, T(`Open designs (${n})`)));
    wrap.append(el('p', { class: 'hint' }, 'The designs are added to the campaign that is open now, each with the campaign date, so they show up in this calendar.'));
    const reels = plan.filter((x) => isReel(x) && x.parent === c.id);
    for (const r of reels) wrap.append(el('button', { class: 'block', onclick: () => edit(r.id) }, '🎬 ', el('span', { 'data-noi18n': '' }, r.title), ' →'));
    wrap.append(el('button', { class: 'block', onclick: () => { const r = newReel({ title: `${c.title} – ${T('Reel')}`, date: c.date || c.start, headline: c.headline, notes: c.notes, color: c.color, parent: c.id, theme: c.theme || null }); edit(r.id); } }, '+ Add a Reel to this campaign'));
    wrap.append(el('button', { class: 'block danger', onclick: () => { if (!confirm(T(`Delete campaign "${c.title}" from the plan? (Its designs stay.)`))) return; plan = plan.filter((x) => x !== c); editId = null; save(); renderPlanner(); } }, 'Delete from plan'));
    return wrap;
  }
  // The Reel card: date, status and the script you film from
  function reelEditor(c) {
    const wrap = el('div', { class: 'reeled' });
    if (!c.script) c.script = emptyScript();
    const sc = c.script;
    if (!Array.isArray(sc.shots)) sc.shots = ['', '', ''];
    const upd = () => { save(); refreshMain(); };
    const ti = el('input', { type: 'text', value: c.title, 'data-noi18n': '' }); ti.addEventListener('input', () => { c.title = ti.value; upd(); });
    wrap.append(el('label', { class: 'pl-lbl' }, 'Reel name'), ti);
    const dt = el('input', { type: 'date', value: c.date || c.start });
    dt.addEventListener('change', () => { if (!dt.value) return; c.start = c.end = c.date = dt.value; upd(); });
    const st = el('select', {}, STATUS.map(([v, l]) => el('option', { value: v }, l))); st.value = c.status;
    st.addEventListener('change', () => { c.status = st.value; upd(); });
    wrap.append(el('div', { class: 'grid2' }, el('div', {}, el('label', { class: 'pl-lbl' }, 'Post on'), dt), el('div', {}, el('label', { class: 'pl-lbl' }, 'Status'), st)));
    wrap.append(el('label', { class: 'pl-lbl' }, 'Theme'), themeSelect(c.theme, (v) => { c.theme = v; upd(); }));
    wrap.append(el('label', { class: 'pl-lbl' }, 'Colour in calendar'), el('div', { class: 'swatches', style: 'margin:0 0 6px' }, COLORS.map((col) => el('span', { class: 'sw' + (c.color === col ? ' on' : ''), style: `background:${col}`, onclick: () => { c.color = col; upd(); renderPlanner(); } }))));
    if (c.parent) { const pc = plan.find((x) => x.id === c.parent); if (pc) wrap.append(el('p', { class: 'hint' }, T('Part of the campaign') + ' ', el('button', { class: 'link', 'data-noi18n': '', onclick: () => edit(pc.id) }, pc.title))); }

    // script card
    const card = el('div', { class: 'pl-card script' });
    card.append(el('div', { class: 'pl-cardh' }, el('b', {}, 'Script'), el('span', { class: 'muted small' }, 'what to film')));
    const area = (key, rows, ph) => { const t = el('textarea', { rows, placeholder: T(ph), 'data-noi18n': '' }); t.value = sc[key] || ''; t.addEventListener('input', () => { sc[key] = t.value; upd(); }); return t; };
    card.append(el('label', { class: 'pl-lbl' }, 'Opening line (first 2 seconds)'), area('hook', 2, 'For example: "Wist je dat je zonnebril ook op sterkte kan?"'));
    card.append(el('p', { class: 'hint' }, 'Most people decide in the first 2 seconds whether they keep watching. Start with a question, a surprise or the end result, not with a hello.'));
    card.append(el('label', { class: 'pl-lbl' }, 'Shots (3–4 short clips of 2–4 seconds)'));
    const shots = el('div', { class: 'shots' });
    sc.shots.forEach((v, i) => {
      const inp = el('input', { type: 'text', value: v, placeholder: T(['Close-up of the frames on the shelf', 'Customer trying them on in the mirror', 'Detail: the lens or the logo on the temple', 'Smile at the counter'][i] || 'What do we see?'), 'data-noi18n': '' });
      inp.addEventListener('input', () => { sc.shots[i] = inp.value; upd(); });
      shots.append(el('div', { class: 'shot' }, el('span', { class: 'n' }, String(i + 1)), inp,
        sc.shots.length > 1 ? el('button', { class: 'icon', title: 'Remove this shot', 'aria-label': 'Remove this shot', onclick: () => { sc.shots.splice(i, 1); upd(); renderPlanner(); } }, '×') : null));
    });
    card.append(shots);
    if (sc.shots.length < 6) card.append(el('button', { class: 'link', onclick: () => { sc.shots.push(''); upd(); renderPlanner(); } }, '+ Add a shot'));
    card.append(el('label', { class: 'pl-lbl' }, 'Closing line'), area('close', 2, 'Maak een afspraak via www.optiekjanssen.nl'));
    const who = el('input', { type: 'text', value: sc.who || '', placeholder: T('For example: Anja and a customer'), 'data-noi18n': '' });
    who.addEventListener('input', () => { sc.who = who.value; upd(); });
    card.append(el('label', { class: 'pl-lbl' }, 'Who is in it'), who);
    const fm = el('input', { type: 'checkbox' }); fm.checked = !!sc.filmed;
    fm.addEventListener('change', () => { sc.filmed = fm.checked; if (fm.checked && (c.status === 'idea' || c.status === 'planned')) c.status = 'designing'; upd(); renderPlanner(); });
    card.append(el('label', { class: 'chk filmed' }, fm, ' ', T('Filmed')));
    card.append(el('button', { class: 'block', onclick: async () => {
      try { await navigator.clipboard.writeText(scriptText(c)); toast('Script copied. Paste it in WhatsApp or your notes to have it on your phone while filming.'); }
      catch (_) { toast('Copying is not allowed here. Select the texts and copy them by hand.'); }
    } }, 'Copy script'));
    wrap.append(card);

    const hl = el('textarea', { rows: 2, 'data-noi18n': '' }); hl.value = c.headline || ''; hl.addEventListener('input', () => { c.headline = hl.value; upd(); });
    wrap.append(el('label', { class: 'pl-lbl' }, 'Text on the cover and title card'), hl);
    const nt = el('textarea', { rows: 3, 'data-noi18n': '' }); nt.value = c.notes || ''; nt.addEventListener('input', () => { c.notes = nt.value; upd(); });
    wrap.append(el('label', { class: 'pl-lbl' }, 'Notes / idea'), nt);
    const n = pagesOf(c).length, inOther = !n && Projects.posts().some((x) => x.page.campaignId === c.id);
    wrap.append(el('button', { class: 'primary block', onclick: () => createReelDesigns(c) }, n ? 'Create the Reel pieces again' : 'Create cover + text cards'));
    if (n) wrap.append(el('button', { class: 'block', onclick: () => { switchPage(state.pages.indexOf(pagesOf(c)[0])); close(); } }, T(`Open designs (${n})`)));
    else if (inOther) { const x = Projects.posts().find((q) => q.page.campaignId === c.id); wrap.append(el('button', { class: 'block', onclick: () => openPage(x.proj.id, x.page.id) }, 'Open the Reel cover')); }
    wrap.append(el('p', { class: 'hint' }, 'How it works: film the shots on your phone, put them together in Instagram or CapCut, then lay the see-through title card and end card over the video. The cover is uploaded separately as the Reel cover.'));
    wrap.append(el('button', { class: 'block danger', onclick: () => { if (!confirm(T(`Delete the Reel "${c.title}" from the plan? (Its designs stay.)`))) return; plan = plan.filter((x) => x !== c); editId = null; save(); renderPlanner(); } }, 'Delete from plan'));
    return wrap;
  }
  const refreshMain = debounce(() => {
    const main = $('.pl-main'); if (!main) return;
    main.innerHTML = '';
    main.append(view.mode === 'month' ? monthView() : view.mode === 'year' ? yearView() : listView());
  }, 200);

  /* ---------- used by the start screen ---------- */
  function upcomingCampaigns(days) {
    const t = today(), until = iso(addDays(new Date(), days));
    return plan.filter((c) => c.status !== 'posted' && c.end >= t && (c.date || c.start) <= until && !hasDatedDesigns(c))
      .sort((a, b) => ((a.date || a.start) < (b.date || b.start) ? -1 : 1));
  }
  function nextIdea() {
    const t = today(), y = new Date().getFullYear();
    return [...suggestionsFor(y), ...suggestionsFor(y + 1)].filter((s) => (s.date || s.start) >= t && !plan.some((c) => c.suggestion === s.uid))
      .sort((a, b) => ((a.date || a.start) < (b.date || b.start) ? -1 : 1))[0] || null;
  }
  function edit(id) { editId = id; side = 'edit'; const c = plan.find((x) => x.id === id); if (c) { const d = parse(c.start); view.y = d.getFullYear(); view.m = d.getMonth(); } renderPlanner(); }

  /* ---------- for the AI assistant (js/chat.js) ----------
   * Small, safe ways to change the plan and the to-do list from code. They use the same save
   * functions as the buttons, so time stamps and the shared folder work exactly the same. */
  const ai = {
    addCampaign: (o) => { const c = newCampaign(o); if (isPlannerOpen()) renderPlanner(); return c; },
    addReel: (o) => { const c = newReel(o); if (isPlannerOpen()) renderPlanner(); return c; },
    update(id, o) {
      const c = plan.find((x) => x.id === id); if (!c) return null;
      const { script, ...rest } = o;
      for (const [k, v] of Object.entries(rest)) if (v !== undefined) c[k] = v;
      if (script && isReel(c)) c.script = Object.assign({}, c.script, script);
      if (isReel(c) && rest.date) c.start = c.end = rest.date;
      if (c.end < c.start) c.end = c.start;
      save(); if (isPlannerOpen()) renderPlanner(); return c;
    },
    remove(id) { const c = plan.find((x) => x.id === id); if (!c) return null; plan = plan.filter((x) => x !== c); save(); if (isPlannerOpen()) renderPlanner(); return c; },
    todos: () => todos,
    addTodo(o) { const t = { id: uid('t'), title: o.title, text: o.text || '', photo: null, by: o.by || 'AI', done: false, created: Date.now() }; todos.unshift(t); saveTodos(); if (isPlannerOpen()) renderPlanner(); return t; },
    updateTodo(id, o) {
      const t = todos.find((x) => x.id === id); if (!t) return null;
      if (o.title !== undefined) t.title = o.title; if (o.text !== undefined) t.text = o.text;
      if (o.done !== undefined) { t.done = o.done; t.doneAt = o.done ? Date.now() : null; }
      saveTodos(); if (isPlannerOpen()) renderPlanner(); return t;
    },
  };
  const isPlannerOpen = () => !document.getElementById('view-planner')?.classList.contains('hidden');

  return { ai, init, merge, exportShared, importShared, sharedText, open, close, render: renderPlanner, all: () => plan, suggestionsFor, CHANNELS, updateBadge, upcomingCampaigns, nextIdea, addSuggestion: fromSuggestion, edit, newReel, find: (id) => plan.find((x) => x.id === id) };
})();
window.Planner = Planner;
