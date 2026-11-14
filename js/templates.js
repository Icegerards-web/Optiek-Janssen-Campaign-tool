/* My templates (Pro mode)
 * ------------------------------------------------------------
 * A template you save is simply a copy of a page: its background and its list of elements
 * (photo frames, waves, shapes, texts, logo), plus the size it was made in. When you use it on a
 * page of another size, the tool recalculates every element, exactly like "Same design, other
 * size" does. Photos are left out unless you tick "keep photos", so the frames stay empty and
 * ready for a new photo.
 *
 * Built-in templates can't be changed directly, but you can hide them, or open one, change it and
 * save it as your own version.
 *
 * Your templates are stored in this browser and, with a shared folder, in templates.json, so
 * colleagues get them too. Like the planner, each template keeps its last-change time, so two
 * computers' lists are combined template by template.
 */
'use strict';
const MyTemplates = (() => {
  let list = [], hidden = {}, deleted = {};
  let editingId = null, manage = false;

  async function init() {
    try { const s = await DB.get('myTemplates'); if (s) { const o = JSON.parse(s); list = o.list || []; hidden = o.hidden || {}; deleted = o.deleted || {}; } } catch (_) { /* */ }
  }
  function persist() {
    DB.set('myTemplates', JSON.stringify({ list, hidden, deleted })).catch(() => {});
    if (window.Shared) Shared.soon();
  }

  // Turn a saved template into the same shape the built-in ones have
  function asTemplate(c) {
    return { id: c.id, name: c.name, bg: c.bg, custom: true, images: c.images, build: (W, H) => adaptElements(c.elements, c.w, c.h, W, H, 1) };
  }
  const isHidden = (id) => !!(hidden[id] && hidden[id].on);
  function all(includeHidden = false) {
    return [...list.map(asTemplate), ...TEMPLATES.filter((t) => includeHidden || !isHidden(t.id))];
  }
  const find = (id) => { const c = list.find((x) => x.id === id); return c ? asTemplate(c) : null; };

  function fromPage(keepPhotos) {
    const p = cur();
    const els = clone(p.elements).filter((e) => !e.hidden);
    const imgs = {};
    for (const e of els) {
      if (e.type !== 'image' || !e.imgId || e.imgId.startsWith('__')) continue;
      if (keepPhotos && images[e.imgId]) imgs[e.imgId] = images[e.imgId];
      else { e.imgId = null; e.panX = 0; e.panY = 0; e.zoom = 1; }
    }
    return { w: p.w, h: p.h, bg: p.bg || '#FFFFFF', elements: els, images: keepPhotos ? imgs : undefined };
  }
  function saveNew(name, keepPhotos) {
    const c = Object.assign({ id: uid('tp'), name: name || T('My template'), updated: Date.now() }, fromPage(keepPhotos));
    list.unshift(c); persist();
    return c;
  }
  function update(id, keepPhotos) {
    const c = list.find((x) => x.id === id); if (!c) return;
    Object.assign(c, fromPage(keepPhotos), { updated: Date.now() }); persist();
  }
  function rename(id, name) { const c = list.find((x) => x.id === id); if (c && name) { c.name = name; c.updated = Date.now(); persist(); } }
  function remove(id) { list = list.filter((x) => x.id !== id); deleted[id] = Date.now(); if (editingId === id) editingId = null; persist(); }
  function setHidden(id, on) { hidden[id] = { on, updated: Date.now() }; persist(); }

  /* ---------- shared folder ---------- */
  function exportShared() { return { list, hidden, deleted }; }
  const sharedText = (o) => JSON.stringify({ list: o?.list || [], hidden: o?.hidden || {}, deleted: o?.deleted || {} });
  function importShared(r) {
    if (!r) return false;
    let changed = false;
    for (const [id, t] of Object.entries(r.deleted || {})) if (!(deleted[id] >= t)) deleted[id] = t;
    for (const it of r.list || []) {
      if (deleted[it.id] >= (it.updated || 0)) continue;
      const i = list.findIndex((x) => x.id === it.id);
      if (i < 0) { list.push(it); changed = true; } else if ((it.updated || 0) > (list[i].updated || 0)) { list[i] = it; changed = true; }
    }
    const n = list.length; list = list.filter((c) => !(deleted[c.id] >= (c.updated || 0))); if (list.length !== n) changed = true;
    for (const [id, h] of Object.entries(r.hidden || {})) if (!hidden[id] || (h.updated || 0) > (hidden[id].updated || 0)) { hidden[id] = h; changed = true; }
    if (changed) { DB.set('myTemplates', JSON.stringify({ list, hidden, deleted })).catch(() => {}); renderTemplates(); }
    return changed;
  }

  /* ---------- on screen (Templates panel, Pro mode) ---------- */
  function saveForm(onDone) {
    const name = el('input', { type: 'text', placeholder: T('Template name'), 'data-noi18n': '' });
    const keep = { on: false };
    const form = el('div', { class: 'tplform' }, name,
      el('label', { class: 'chk' }, (() => { const c = el('input', { type: 'checkbox' }); c.addEventListener('change', () => { keep.on = c.checked; }); return c; })(), ' ', T('Keep the photos in the template')),
      el('div', { class: 'btnrow' },
        el('button', { class: 'primary', onclick: () => { const c = saveNew(name.value.trim(), keep.on); toast(T(`Template "${c.name}" saved`)); onDone(); } }, T('Save template')),
        el('button', { onclick: onDone }, T('Cancel'))));
    setTimeout(() => name.focus(), 0);
    return form;
  }
  // The block at the top of the Templates panel
  let formOpen = false;
  function panel() {
    const box = el('div', { class: 'pro-only mytpl' });
    if (editingId) {
      const c = list.find((x) => x.id === editingId);
      if (c) {
        const keep = { on: !!c.images };
        box.append(el('div', { class: 'tpledit' },
          el('div', {}, el('b', {}, T('Editing template')), el('br'), el('span', { 'data-noi18n': '' }, c.name)),
          el('p', { class: 'hint' }, 'Change the page, then save. The template gets exactly what is on this page now.'),
          el('div', { class: 'btnrow' },
            el('button', { class: 'primary', onclick: () => { update(c.id, keep.on); editingId = null; toast(T(`Template "${c.name}" updated`)); renderTemplates(); } }, T('Save changes')),
            el('button', { onclick: () => { editingId = null; renderTemplates(); } }, T('Stop editing')))));
      } else editingId = null;
    }
    if (formOpen) box.append(saveForm(() => { formOpen = false; renderTemplates(); }));
    else if (!editingId) box.append(el('div', { class: 'btnrow' },
      el('button', { class: 'block', onclick: () => { formOpen = true; renderTemplates(); } }, '+ ', T('Save this page as template')),
      el('button', { class: 'block' + (manage ? ' on' : ''), onclick: () => { manage = !manage; renderTemplates(); } }, manage ? T('Done managing') : T('Manage templates'))));
    if (manage) box.append(el('p', { class: 'hint' }, 'Manage mode: rename, change, hide or delete templates. Click "Done managing" to use them again.'));
    return box;
  }
  // The buttons under a template tile in manage mode
  function tileActions(t) {
    const acts = el('div', { class: 'tplacts' });
    const b = (label, fn, cls) => el('button', { class: cls || '', onclick: (ev) => { ev.stopPropagation(); fn(); } }, T(label));
    if (t.custom) {
      acts.append(
        b('Edit', () => { applyTemplate(t, true); editingId = t.id; manage = false; setTool('templates'); renderTemplates(); }),
        b('Rename', () => { const n = prompt(T('New name for this template:'), t.name); if (n) { rename(t.id, n.trim()); renderTemplates(); } }),
        b('Delete', () => { if (confirm(T(`Delete the template "${t.name}"?`))) { remove(t.id); renderTemplates(); } }, 'danger'));
    } else {
      acts.append(
        b('Edit a copy', () => { applyTemplate(t, true); const c = saveNew(T(t.name) + ' (' + T('my version') + ')', false); editingId = c.id; manage = false; setTool('templates'); renderTemplates(); }),
        isHidden(t.id) ? b('Show', () => { setHidden(t.id, false); renderTemplates(); }) : b('Hide', () => { setHidden(t.id, true); renderTemplates(); }));
    }
    return acts;
  }
  return {
    init, all, find, panel, tileActions, isHidden, exportShared, importShared, sharedText,
    get manage() { return manage; }, set manage(v) { manage = v; },
  };
})();
window.MyTemplates = MyTemplates;
