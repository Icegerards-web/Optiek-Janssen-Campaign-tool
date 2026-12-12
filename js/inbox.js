/* Photo inbox
 * ------------------------------------------------------------
 * Inside the shared folder there is a folder called "Foto's". Save photos from your phone into it
 * (for example with the OneDrive app: "Upload" or automatic camera upload into that folder), and they
 * show up in the Photos panel by themselves, on every computer.
 *
 * It works with the same round as the shared folder: every 20 seconds the tool looks in the folder.
 * The photos stay in the folder; only a photo you click is copied into the campaign. Which photos
 * have been used is remembered in inbox-used.json, so colleagues see it too.
 */
'use strict';
const Inbox = (() => {
  const FOLDER = "Foto's";
  const IMG = /\.(jpe?g|png|webp|heic|heif)$/i;
  let items = [], used = {}, hideUsed = false, connected = false, picking = false, picked = new Set();
  const urls = new Map(); // key -> preview address of the file (only made once)
  const keyOf = (name, size) => `${name}|${size}`;

  async function init() {
    try { used = JSON.parse((await DB.get('inboxUsed')) || '{}'); } catch (_) { used = {}; }
  }
  const persist = () => DB.set('inboxUsed', JSON.stringify(used)).catch(() => {});

  // Called by the shared folder round (shared.js) with the shared folder
  async function scan(dir) {
    connected = true;
    let sub; try { sub = await dir.getDirectoryHandle(FOLDER, { create: true }); } catch (_) { return; }
    // used photos, combined with what other computers marked
    try {
      const fh = await dir.getFileHandle('inbox-used.json').catch(() => null);
      const remote = fh ? JSON.parse(await (await fh.getFile()).text()) : {};
      let changed = false, mine = false;
      for (const [k, t] of Object.entries(remote)) if (!used[k]) { used[k] = t; changed = true; }
      for (const k of Object.keys(used)) if (!remote[k]) mine = true;
      if (changed) persist();
      if (mine || !fh) { const w = await (await dir.getFileHandle('inbox-used.json', { create: true })).createWritable(); await w.write(JSON.stringify(used)); await w.close(); }
    } catch (_) { /* try again next round */ }
    const list = [];
    for await (const [name, h] of sub.entries()) {
      if (h.kind !== 'file' || !IMG.test(name) || name.startsWith('.')) continue;
      try { const f = await h.getFile(); list.push({ name, size: f.size, lm: f.lastModified, h, key: keyOf(name, f.size) }); } catch (_) { /* still downloading */ }
    }
    list.sort((a, b) => b.lm - a.lm);
    const before = items.map((x) => x.key).join(), after = list.map((x) => x.key).join();
    items = list;
    if (before !== after) { render(); const n = items.filter((x) => !used[x.key]).length; if (before && n) toast(T(`${n} new photos in the photo inbox`)); }
  }
  const isUsed = (it) => !!used[it.key];
  function markUsed(it) {
    used[it.key] = Date.now(); persist();
    if (window.Shared && Shared.connected()) Shared.soon();
  }
  async function infoFor(it) {
    const f = await it.h.getFile();
    const info = await importFile(f);
    if (info) markUsed(it);
    return info;
  }
  async function preview(it, img) {
    if (urls.has(it.key)) { img.src = urls.get(it.key); return; }
    if (/\.(heic|heif)$/i.test(it.name)) return; // converted only when you use it (it's slow)
    try { const u = URL.createObjectURL(await it.h.getFile()); urls.set(it.key, u); img.src = u; } catch (_) { /* */ }
  }

  function render() {
    const box = document.getElementById('inboxBox'); if (!box) return;
    box.innerHTML = '';
    const sec = el('div', { class: 'section inbox' });
    if (!connected || !(window.Shared && Shared.connected())) {
      sec.classList.add('pro-only'); // nothing to show yet: keep the simple screen calm
      sec.append(el('h3', {}, 'Photo inbox'), el('p', { class: 'hint' }, 'Connect a shared folder (☰ menu) and save photos from your phone in its "Foto\'s" folder. They then appear here by themselves.'));
      box.append(sec); return;
    }
    const fresh = items.filter((x) => !isUsed(x));
    sec.append(el('h3', {}, T('Photo inbox') + (fresh.length ? ` (${fresh.length} ${T('new')})` : '')));
    if (!items.length) { sec.append(el('p', { class: 'hint' }, 'Empty. Save photos from your phone in the "Foto\'s" folder inside the shared folder.')); box.append(sec); return; }
    const shown = items.filter((x) => !hideUsed || !isUsed(x)).slice(0, 60);
    const grid = el('div', { class: 'photos inboxgrid' });
    for (const it of shown) {
      const img = el('img', { alt: '', loading: 'lazy' });
      const heic = /\.(heic|heif)$/i.test(it.name);
      const tile = el('div', { class: 'ph' + (isUsed(it) ? ' used' : '') + (picked.has(it.key) ? ' picked' : ''), title: it.name, 'data-noi18n': '' }, img,
        heic && !urls.has(it.key) ? el('span', { class: 'fmt' }, 'HEIC') : null,
        isUsed(it) ? el('span', { class: 'usedmark', title: T('Already used') }, '✓') : null);
      tile.addEventListener('click', async () => {
        if (picking) { picked.has(it.key) ? picked.delete(it.key) : picked.add(it.key); render(); return; }
        const info = await infoFor(it); if (!info) return;
        placePhoto(info, photoTarget()); render();
      });
      preview(it, img);
      grid.append(tile);
    }
    sec.append(grid);
    const hu = el('input', { type: 'checkbox' }); hu.checked = hideUsed; hu.addEventListener('change', () => { hideUsed = hu.checked; render(); });
    sec.append(el('label', { class: 'chk' }, hu, ' ', T('Hide photos that are already used')));
    if (!picking) sec.append(el('button', { class: 'block', onclick: () => { picking = true; picked.clear(); render(); } }, 'Select photos to make a post of each…'));
    else {
      sec.append(el('p', { class: 'hint' }, 'Click the photos you want. Each one becomes its own copy of this page.'));
      sec.append(el('div', { class: 'btnrow' },
        el('button', { class: 'primary', disabled: picked.size ? null : '', onclick: async () => {
          const chosen = items.filter((x) => picked.has(x.key)); picking = false; picked.clear(); render();
          const infos = []; for (const it of chosen) { const info = await infoFor(it); if (info) infos.push(info); }
          if (infos.length) await postsFromPhotos(infos, { story: !!document.querySelector('.batch input[type=checkbox]')?.checked });
          render();
        } }, T(`Make ${picked.size} posts`)),
        el('button', { onclick: () => { picking = false; picked.clear(); render(); } }, 'Cancel')));
    }
    sec.append(el('p', { class: 'hint' }, 'Click a photo to use it in the selected frame. The photo stays in the folder.'));
    box.append(sec);
  }
  // for the AI assistant and the ChatGPT bridge (js/chat.js)
  const ai = {
    list: () => items.map((it) => ({ file: it.name, used: isUsed(it), added: new Date(it.lm).toISOString().slice(0, 10) })),
    async use(name) { const it = items.find((x) => x.name === name); if (!it) return null; const info = await infoFor(it); render(); return info; },
  };
  return { ai, init, scan, render };
})();
window.Inbox = Inbox;
