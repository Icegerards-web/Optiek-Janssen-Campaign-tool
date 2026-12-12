/* Caption panel
 * ------------------------------------------------------------
 * A post isn't finished when the picture is: it also needs the text under it. These are a few
 * extra text fields stored with each page (like the planning date), so they're saved, shared and
 * opened together with the design:
 *
 *   first line   the part people see before "… more". It has to make them tap.
 *   text         the rest of the caption
 *   call to action, hashtag sets, a location reminder and an image description (alt text)
 *
 * The tool doesn't write captions itself (it works offline). "Copy AI instruction" makes a ready
 * instruction with this post's headline and theme for your AI assistant; paste its answer back in
 * and the fields fill themselves.
 * Hashtag sets are shared through the shared folder (captions.json), set by set, newest wins.
 */
'use strict';
const Captions = (() => {
  const CTAS = [
    'Maak een afspraak via de link in onze bio',
    'Plan je oogmeting via www.optiekjanssen.nl',
    'Kom langs in onze winkel in Geleen',
    'Stuur ons een DM met je vraag',
    'Tag iemand die dit moet zien',
    'Bewaar deze post voor later',
  ];
  const DEFAULT_SETS = [
    { id: 'hs-local', name: 'Lokaal', tags: '#geleen #sittardgeleen #limburg #zuidlimburg #opticien #optiekjanssen' },
    { id: 'hs-glasses', name: 'Brillen', tags: '#bril #nieuwebril #brillen #eyewear #monturen' },
    { id: 'hs-sun', name: 'Zonnebrillen', tags: '#zonnebril #zonnebrilopsterkte #sunglasses' },
    { id: 'hs-lenses', name: 'Lenzen', tags: '#lenzen #contactlenzen #daglenzen' },
    { id: 'hs-family', name: 'Familiebedrijf', tags: '#familiebedrijf #driegeneraties #lokaalondernemen' },
  ];
  const LOCATION = 'Optiek Janssen, Geleen';
  let sets = [], deleted = {};

  async function init() {
    try { const s = await DB.get('hashtagSets'); if (s) { const o = JSON.parse(s); sets = o.sets || []; deleted = o.deleted || {}; } } catch (_) { /* */ }
    if (!sets.length && !Object.keys(deleted).length) sets = DEFAULT_SETS.map((x) => Object.assign({ updated: 1 }, x));
  }
  function persist() { DB.set('hashtagSets', JSON.stringify({ sets, deleted })).catch(() => {}); if (window.Shared) Shared.soon(); }
  function exportShared() { return { sets, deleted }; }
  const sharedText = (o) => JSON.stringify({ sets: o?.sets || [], deleted: o?.deleted || {} });
  function importShared(r) {
    if (!r) return false;
    let changed = false;
    for (const [id, t] of Object.entries(r.deleted || {})) if (!(deleted[id] >= t)) { deleted[id] = t; changed = true; }
    for (const it of r.sets || []) {
      if (deleted[it.id] >= (it.updated || 0)) continue;
      const i = sets.findIndex((x) => x.id === it.id);
      if (i < 0) { sets.push(it); changed = true; } else if ((it.updated || 0) > (sets[i].updated || 0)) { sets[i] = it; changed = true; }
    }
    const n = sets.length; sets = sets.filter((x) => !(deleted[x.id] >= (x.updated || 0))); if (n !== sets.length) changed = true;
    if (changed) { DB.set('hashtagSets', JSON.stringify({ sets, deleted })).catch(() => {}); if (document.querySelector('.rail button[data-tool=caption].active')) render(); }
    return changed;
  }

  const post = (p) => (p.post = p.post || { hook: '', body: '', cta: '', tags: [], extraTags: '', location: false, alt: '' });
  function hashtags(p) {
    const c = p.post; if (!c) return '';
    const all = [...(c.tags || []).map((id) => sets.find((x) => x.id === id)?.tags || ''), c.extraTags || ''].join(' ');
    return [...new Set(all.split(/[\s,]+/).filter((t) => t.startsWith('#') && t.length > 1))].join(' ');
  }
  function captionText(p) {
    const c = p.post; if (!c) return '';
    return [c.hook, c.body, c.cta, hashtags(p)].map((x) => (x || '').trim()).filter(Boolean).join('\n\n');
  }
  // the text file that export puts beside the image
  function fullText(p) {
    const cap = captionText(p); if (!cap) return '';
    const c = p.post, out = [cap];
    if (c.alt) out.push('', '— ' + T('Image description (alt text)') + ' —', c.alt);
    out.push('', '— ' + T('Location') + ' —', LOCATION);
    return out.join('\n');
  }
  function headlineOf(p) {
    const texts = p.elements.filter((e) => e.type === 'text');
    const h = texts.find((e) => e.role === 'headline') || texts.sort((a, b) => b.size - a.size)[0];
    return h ? h.text.replace(/\s*\n\s*/g, ' ') : '';
  }
  function aiInstruction(p) {
    const th = themeInfo(p.theme);
    return [
      'Schrijf een Instagram-bijschrift voor Optiek Janssen: een opticien in Geleen, al 70 jaar een familiebedrijf (drie generaties), met merken die je nergens anders in de regio vindt.',
      `Tekst op de afbeelding: "${headlineOf(p) || '(geen)'}"`,
      th ? `Thema van deze post: ${T(th.t)}` : '',
      p.reel ? 'Het is een Reel (korte video).' : '',
      'Doelgroep: vooral 18 tot 35 jaar, uit Geleen, Sittard en omgeving.',
      'Doel: mensen nieuwsgierig maken en een afspraak voor een oogmeting laten maken.',
      'Toon: persoonlijk, luchtig, je-vorm, geen reclametaal, hooguit 1 emoji.',
      '',
      'Geef je antwoord precies in deze vorm:',
      'EERSTE REGEL: (hooguit 125 tekens, maakt nieuwsgierig, geen hashtags)',
      'TEKST: (2 tot 4 korte zinnen)',
      'AFBEELDINGSBESCHRIJVING: (1 zin die beschrijft wat er te zien is, voor blinden en slechtzienden)',
      '',
      'Zet er geen hashtags en geen oproep tot actie in, die voeg ik zelf toe.',
    ].filter((x, i, a) => x || a[i - 1]).join('\n');
  }
  // Read the AI's answer back into the fields
  function parseAnswer(c, txt) {
    const grab = (label) => { const m = txt.match(new RegExp(label + '\\s*:\\s*([\\s\\S]*?)(?=\\n\\s*(EERSTE REGEL|TEKST|AFBEELDINGSBESCHRIJVING)\\s*:|$)', 'i')); return m ? m[1].trim() : null; };
    const hook = grab('EERSTE REGEL'), body = grab('TEKST'), alt = grab('AFBEELDINGSBESCHRIJVING');
    if (hook == null && body == null) { c.body = txt.trim(); return false; }
    if (hook != null) c.hook = hook; if (body != null) c.body = body; if (alt != null) c.alt = alt;
    return true;
  }
  async function copy(text, okMsg) {
    try { await navigator.clipboard.writeText(text); toast(okMsg); } catch (_) { toast('Copying is not allowed here. Select the texts and copy them by hand.'); }
  }

  function render() {
    const box = document.getElementById('tab-caption'); if (!box) return;
    const p = cur(); box.innerHTML = ''; if (!p) return;
    const c = post(p);
    const save = () => { commitSoon(); };
    box.append(el('p', { class: 'hint' }, 'The text that goes under this post. It\'s saved with the page.'));

    // first line
    const cnt = el('small', { class: 'muted' });
    const hook = el('textarea', { rows: 2, 'data-noi18n': '', placeholder: T('The line that makes people tap "more"') }); hook.value = c.hook || '';
    const count = () => { const n = (hook.value || '').length; cnt.textContent = `${n} / 125`; cnt.style.color = n > 125 ? '#c0392b' : ''; };
    hook.addEventListener('input', () => { c.hook = hook.value; count(); save(); }); count();
    box.append(el('div', { class: 'caplbl' }, el('b', {}, 'First line'), cnt), hook);
    box.append(el('p', { class: 'hint' }, 'Instagram shows about 125 characters before "… more". Ask a question or say something surprising.'));

    const body = el('textarea', { rows: 5, 'data-noi18n': '' }); body.value = c.body || '';
    body.addEventListener('input', () => { c.body = body.value; save(); });
    box.append(el('div', { class: 'caplbl' }, el('b', {}, 'Text')), body);

    // call to action
    const sel = el('select', {}, el('option', { value: '' }, '–'), CTAS.map((x) => el('option', { value: x, 'data-noi18n': '' }, x)), el('option', { value: '__own' }, 'Own text…'));
    const own = el('input', { type: 'text', 'data-noi18n': '', value: c.cta || '' });
    const isOwn = c.cta && !CTAS.includes(c.cta);
    sel.value = isOwn ? '__own' : (c.cta || ''); own.classList.toggle('hidden', !isOwn);
    sel.addEventListener('change', () => { if (sel.value === '__own') { own.classList.remove('hidden'); own.focus(); c.cta = own.value; } else { own.classList.add('hidden'); c.cta = sel.value; } save(); });
    own.addEventListener('input', () => { c.cta = own.value; save(); });
    box.append(el('div', { class: 'caplbl' }, el('b', {}, 'Call to action')), sel, own);

    // hashtags
    box.append(el('div', { class: 'caplbl' }, el('b', {}, 'Hashtags'), el('small', { class: 'muted' }, 'click the sets you want')));
    const chips = el('div', { class: 'chips' });
    for (const hs of sets) {
      const on = (c.tags || []).includes(hs.id);
      chips.append(el('button', { class: on ? 'on' : '', title: hs.tags, 'data-noi18n': '', onclick: () => { c.tags = on ? c.tags.filter((x) => x !== hs.id) : [...(c.tags || []), hs.id]; save(); render(); } }, hs.name));
    }
    box.append(chips);
    const extra = el('input', { type: 'text', 'data-noi18n': '', placeholder: T('Extra, e.g. a brand: #rayban'), value: c.extraTags || '' });
    extra.addEventListener('input', () => { c.extraTags = extra.value; save(); prev(); });
    box.append(extra);
    const tagPrev = el('div', { class: 'tagprev', 'data-noi18n': '' });
    const prev = () => { const h = hashtags(p), n = h ? h.split(' ').length : 0; tagPrev.textContent = h || T('No hashtags yet'); tagPrev.title = n > 8 ? T('Instagram advises 3 to 5 hashtags that really fit') : ''; tagPrev.classList.toggle('warn', n > 8); };
    prev(); box.append(tagPrev);
    box.append(setsEditor());

    // location + alt
    const loc = el('input', { type: 'checkbox' }); loc.checked = !!c.location; loc.addEventListener('change', () => { c.location = loc.checked; save(); });
    box.append(el('label', { class: 'chk', style: 'margin-top:10px' }, loc, ' ', T('Location added in Instagram:') + ' ', el('b', { 'data-noi18n': '' }, LOCATION)));
    box.append(el('p', { class: 'hint' }, 'Posts with a location are shown more to people nearby.'));
    const alt = el('textarea', { rows: 2, 'data-noi18n': '' }); alt.value = c.alt || '';
    alt.addEventListener('input', () => { c.alt = alt.value; save(); });
    box.append(el('div', { class: 'caplbl' }, el('b', {}, 'Image description (alt text)')), alt);
    box.append(el('p', { class: 'hint' }, 'For people who can\'t see the picture. In Instagram: Advanced settings → Accessibility → Write alt text.'));

    // AI help
    const ai = el('div', { class: 'section' }, el('h3', {}, 'Write it with AI'));
    ai.append(el('p', { class: 'hint' }, '1. Copy the instruction (it already contains this post\'s headline and theme). 2. Paste it in your AI assistant. 3. Paste its answer below.'));
    ai.append(el('button', { class: 'block', onclick: () => copy(aiInstruction(p), 'AI instruction copied. Paste it in your AI assistant.') }, 'Copy AI instruction'));
    const ans = el('textarea', { rows: 3, 'data-noi18n': '', placeholder: T('Paste the AI answer here') });
    ai.append(ans, el('button', { class: 'block', onclick: () => { if (!ans.value.trim()) return; const ok = parseAnswer(c, ans.value); commit(); render(); toast(ok ? 'Caption filled in from the AI answer' : 'Could not find the parts, so the whole answer was put in Text'); } }, 'Fill in from the answer'));
    box.append(ai);

    // done
    box.append(el('button', { class: 'primary block', style: 'margin-top:12px', onclick: () => { const t = captionText(p); if (!t) return toast('The caption is still empty'); copy(t, 'Caption copied. Paste it in Instagram.'); } }, 'Copy caption'));
    box.append(el('p', { class: 'hint' }, 'Export also saves the caption as a .txt file beside the image (you can switch that off in the Export menu).'));
  }
  let editSets = false;
  function setsEditor() {
    const wrap = el('div');
    wrap.append(el('button', { class: 'link', onclick: () => { editSets = !editSets; render(); } }, editSets ? T('Done with hashtag sets') : T('Change hashtag sets…')));
    if (!editSets) return wrap;
    for (const hs of sets) {
      const nm = el('input', { type: 'text', value: hs.name, 'data-noi18n': '' }), tg = el('textarea', { rows: 2, 'data-noi18n': '' }); tg.value = hs.tags;
      const upd = () => { hs.name = nm.value; hs.tags = tg.value; hs.updated = Date.now(); persist(); };
      nm.addEventListener('change', () => { upd(); render(); }); tg.addEventListener('change', upd);
      wrap.append(el('div', { class: 'hsedit' }, el('div', { class: 'btnrow' }, nm, el('button', { class: 'danger', title: 'Delete', onclick: () => { if (!confirm(T('Delete this hashtag set?'))) return; deleted[hs.id] = Date.now(); sets = sets.filter((x) => x !== hs); persist(); render(); } }, '×')), tg));
    }
    wrap.append(el('button', { class: 'block', onclick: () => { sets.push({ id: uid('hs'), name: T('New set'), tags: '#', updated: Date.now() }); persist(); render(); } }, '+ New hashtag set'));
    wrap.append(el('p', { class: 'hint' }, 'With a shared folder, colleagues get the same sets.'));
    return wrap;
  }
  // for the AI assistant (js/chat.js)
  const ai = {
    sets: () => sets.map(({ id, name, tags }) => ({ id, name, tags })),
    saveSet(o) {
      let s = o.id && sets.find((x) => x.id === o.id);
      if (!s) { s = { id: o.id || uid('hs'), name: T('New set'), tags: '#' }; sets.push(s); }
      if (o.name !== undefined) s.name = o.name; if (o.tags !== undefined) s.tags = o.tags;
      s.updated = Date.now(); persist(); return { id: s.id, name: s.name, tags: s.tags };
    },
    post, captionText, headlineOf, CTAS, LOCATION,
  };
  return { ai, init, render, fullText, captionText, exportShared, importShared, sharedText, aiInstruction, parseAnswer };
})();
window.Captions = Captions;
