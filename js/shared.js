/* Shared folder (work on the same campaigns from several computers)
 * ------------------------------------------------------------
 * Normally every campaign lives only inside this browser. When you choose a shared folder
 * (for example a folder in OneDrive, Google Drive or Dropbox), the tool also writes every
 * campaign into that folder as files:
 *
 *   campaign-<id>.ojcampaign   the whole campaign, photos included (can also be opened with "Open file")
 *   campaign-<id>.meta.json    a small summary: name, last change, preview pictures and dates
 *   campaign-<id>.deleted      left behind when a campaign is deleted, so other computers delete it too
 *   templates.json             your own templates (Pro mode)
 *   planner.json               the campaign plan and the to-do list from the Planner
 *   captions.json              saved hashtag sets (Caption panel)
 *   inbox-used.json            which photos from the "Foto's" folder have been used
 *   ai-settings.json           whether ChatGPT may use the tool (the switch in ☰ menu → AI)
 *   ai-keys.json               the AI chat's API key, if you chose "Use on all computers"
 *   Foto's/                    the photo inbox: photos saved here from a phone show up in the tool
 *
 * OneDrive (or Drive/Dropbox) copies those files to your other computers. Every 20 seconds, and
 * whenever you come back to the tool, it looks in the folder: a campaign that is newer there is
 * loaded, a campaign that is newer here is written. If the same campaign was changed on two
 * computers at once, nothing is thrown away: the other version is kept as a copy.
 *
 * This uses the browser's "File System Access" feature (Chrome and Edge). The browser remembers
 * the folder, but for safety it asks for permission again with one click each time you open the tool.
 */
'use strict';
const Shared = (() => {
  const supported = typeof window.showDirectoryPicker === 'function';
  let dir = null, handle = null, status = supported ? 'off' : 'unsupported', lastSync = 0, busy = false, again = false, timer = null;
  const metaCache = new Map(); // file name -> { lm, data } so unchanged summaries are not read again

  const connected = () => !!dir;
  const fileName = (id, ext) => `campaign-${id}.${ext}`;

  async function readText(name) {
    try { const fh = await dir.getFileHandle(name); return await (await fh.getFile()).text(); } catch (_) { return null; }
  }
  async function readJSON(name) { const t = await readText(name); try { return t ? JSON.parse(t) : null; } catch (_) { return null; } }
  async function writeText(name, text) {
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable(); await w.write(text); await w.close();
  }

  /* ---------- connecting ---------- */
  async function init() {
    if (!supported) return render();
    try { handle = await DB.get('sharedDir'); } catch (_) { handle = null; }
    if (!handle) return render();
    let perm = 'prompt';
    try { perm = await handle.queryPermission({ mode: 'readwrite' }); } catch (_) { /* */ }
    if (perm === 'granted') await connect(handle); else { status = 'ask'; render(); armAutoConnect(); }
  }
  // The browser only lets a page ask for folder permission right after you click or type something.
  // So instead of making you find the Connect button, the very first click or key press anywhere in
  // the tool asks for it. In the browser's question, choose "Allow on every visit" (Chrome and Edge
  // offer this once you've allowed the folder before) and from then on it connects all by itself.
  let armed = false;
  function armAutoConnect() {
    if (armed) return; armed = true;
    const go = () => {
      document.removeEventListener('pointerdown', go, true); document.removeEventListener('keydown', go, true);
      armed = false;
      if (status === 'ask' && handle) reconnect();
    };
    document.addEventListener('pointerdown', go, true); document.addEventListener('keydown', go, true);
  }
  async function choose() {
    try {
      const h = await window.showDirectoryPicker({ id: 'oj-shared', mode: 'readwrite' });
      await DB.set('sharedDir', h).catch(() => {});
      handle = h; await connect(h);
      toast(T(`Connected to the shared folder "${h.name}"`));
    } catch (e) { if (e && e.name !== 'AbortError') toast('The folder could not be opened'); }
  }
  let requesting = false;
  async function reconnect() {
    if (!handle) return choose();
    if (requesting) return; requesting = true;
    try {
      const perm = await handle.requestPermission({ mode: 'readwrite' });
      if (perm === 'granted') await connect(handle); else toast('No permission for the shared folder');
    } catch (_) { toast('The folder could not be opened'); }
    requesting = false;
  }
  async function disconnect() {
    dir = null; handle = null; status = 'off'; clearInterval(timer); timer = null;
    await DB.del('sharedDir').catch(() => {});
    render(); toast('Disconnected. Campaigns stay in this browser and in the folder.');
  }
  async function connect(h) {
    dir = h; status = 'syncing'; render();
    await sync();
    clearInterval(timer); timer = setInterval(sync, 20000);
  }

  /* ---------- syncing ---------- */
  const soon = debounce(() => { if (dir) sync(); }, 2500);

  async function remoteState() {
    const metas = new Map(), gone = new Set();
    let plannerSeen = false;
    for await (const [name, fh] of dir.entries()) {
      if (fh.kind !== 'file') continue;
      let m;
      if ((m = name.match(/^campaign-(.+)\.deleted$/))) { gone.add(m[1]); continue; }
      if (name === 'planner.json') { plannerSeen = true; continue; }
      if (!(m = name.match(/^campaign-(.+)\.meta\.json$/))) continue;
      try {
        const f = await fh.getFile(), c = metaCache.get(name);
        if (c && c.lm === f.lastModified && c.size === f.size) { metas.set(m[1], c.data); continue; }
        const data = JSON.parse(await f.text());
        metaCache.set(name, { lm: f.lastModified, size: f.size, data }); metas.set(m[1], data);
      } catch (_) { /* half-written or not yet downloaded: try again next time */ }
    }
    return { metas, gone, plannerSeen };
  }

  async function pull(meta) {
    const data = await readJSON(fileName(meta.id, 'ojcampaign'));
    if (!data || !data.pages) return null;
    return data;
  }
  async function storeLocal(data, meta) {
    await DB.set('proj:' + meta.id, JSON.stringify(data));
    const e = { id: meta.id, name: meta.name, updated: meta.updated, pages: meta.pages, syncedAt: meta.updated };
    const old = Projects.entry(meta.id);
    if (old) Object.assign(old, e); else Projects.index.push(e);
  }
  async function push(entry) {
    const s = await DB.get('proj:' + entry.id); if (!s) return;
    const data = JSON.parse(s); data.updated = entry.updated;
    await writeText(fileName(entry.id, 'ojcampaign'), JSON.stringify(data));
    // the summary is written last, so another computer never sees a summary without its campaign
    await writeText(fileName(entry.id, 'meta.json'), JSON.stringify({ id: entry.id, name: entry.name, updated: entry.updated, pages: entry.pages }));
    entry.syncedAt = entry.updated;
  }

  async function sync() {
    if (!dir) return;
    if (busy) { again = true; return; }
    busy = true; status = 'syncing'; render();
    try {
      if (Projects.dirty) await Projects.saveCurrent(); // save what you're doing first
      const { metas, gone } = await remoteState();
      let indexChanged = false, reloadCurrent = null;

      // 1. Campaigns deleted on another computer
      for (const id of gone) {
        if (id === state.id || !Projects.entry(id)) continue;
        Projects.index = Projects.index.filter((p) => p.id !== id);
        await DB.del('proj:' + id).catch(() => {}); indexChanged = true;
      }
      // 2. Campaigns that are new or newer in the folder
      for (const [id, meta] of metas) {
        if (gone.has(id)) continue;
        const local = Projects.entry(id);
        const synced = local ? (local.syncedAt || 0) : 0;
        if (local && meta.updated <= synced) continue;
        if (local && meta.updated === local.updated) { local.syncedAt = meta.updated; indexChanged = true; continue; }
        const data = await pull(meta); if (!data) continue;
        const changedHere = local && local.updated > synced;
        if (changedHere) {
          // Changed on both computers: keep ours, and keep theirs as a copy
          const copyId = uid('j'), name = `${meta.name} (${T('other computer')})`;
          data.id = copyId; data.name = name;
          await storeLocal(data, Object.assign({}, meta, { id: copyId, name, updated: Date.now() }));
          const e = Projects.entry(copyId); e.syncedAt = 0; // write the copy to the folder too
          local.syncedAt = meta.updated;
          toast(T(`"${meta.name}" was changed on two computers. The other version is kept as a copy.`));
        } else {
          await storeLocal(data, meta);
          if (id === state.id) reloadCurrent = data;
        }
        indexChanged = true;
      }
      // 3. Campaigns that are new or newer here
      for (const e of [...Projects.index]) {
        if (gone.has(e.id)) continue;
        const remote = metas.get(e.id);
        if (!remote || e.updated > (e.syncedAt || 0)) { await push(e); indexChanged = true; }
      }
      if (indexChanged) await DB.set('projects', JSON.stringify(Projects.index)).catch(() => {});

      // 4. The plan
      if (window.Planner) {
        const remote = await readJSON('planner.json');
        Planner.importShared(remote);
        const text = Planner.sharedText(Planner.exportShared());
        if (!remote || Planner.sharedText(remote) !== text) await writeText('planner.json', text);
      }

      // 5b. Saved hashtag sets
      if (window.Captions) {
        const remote = await readJSON('captions.json');
        Captions.importShared(remote);
        const text = Captions.sharedText(Captions.exportShared());
        if (!remote || Captions.sharedText(remote) !== text) await writeText('captions.json', text);
      }

      // 5. Your own templates
      if (window.MyTemplates) {
        const remote = await readJSON('templates.json');
        MyTemplates.importShared(remote);
        const text = MyTemplates.sharedText(MyTemplates.exportShared());
        if (!remote || MyTemplates.sharedText(remote) !== text) await writeText('templates.json', text);
      }

      // 6. The photo inbox (the "Foto's" folder)
      if (window.Inbox) await Inbox.scan(dir);

      if (reloadCurrent) {
        const view = state.current, page = state.pages[view]?.id;
        loadProject(reloadCurrent);
        const i = state.pages.findIndex((p) => p.id === page); if (i >= 0 && i !== state.current) switchPage(i);
        toast('Updated with changes from another computer');
      }
      if (indexChanged) {
        if (!$('#view-home').classList.contains('hidden')) renderHome();
        if (!$('#view-planner').classList.contains('hidden') && window.Planner) Planner.render();
        if (window.Planner) Planner.updateBadge();
      }
      status = 'ok'; lastSync = Date.now();
    } catch (e) {
      console.warn('Shared folder sync failed', e);
      status = 'error';
      if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) { dir = null; status = 'ask'; armAutoConnect(); }
    }
    busy = false; render();
    if (again) { again = false; sync(); }
  }

  async function removed(id) {
    if (!dir) return;
    try {
      await writeText(fileName(id, 'deleted'), String(Date.now()));
      for (const ext of ['ojcampaign', 'meta.json']) await dir.removeEntry(fileName(id, ext)).catch(() => {});
    } catch (_) { /* */ }
  }

  /* ---------- on screen ---------- */
  function hhmm(t) { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
  function statusText() {
    switch (status) {
      case 'unsupported': return T('Needs Chrome or Edge');
      case 'off': return T('Not connected: campaigns are only saved in this browser.');
      case 'ask': return T(`Click Connect to open the shared folder "${handle?.name || ''}".`);
      case 'syncing': return T('Syncing…');
      case 'error': return T('Could not reach the shared folder. Trying again soon.');
      default: return T(`Connected to "${dir?.name || ''}". Last checked at ${hhmm(lastSync)}.`);
    }
  }
  // The block in the menu (top right) and the banner on Home
  function panel() {
    const box = el('div', { class: 'sharedbox' });
    box.append(el('p', { class: 'hint', 'data-noi18n': '' }, statusText()));
    if (status === 'unsupported') return box;
    if (status === 'ask') box.append(el('button', { class: 'primary block', onclick: reconnect }, T('Connect')));
    if (!dir && status !== 'ask') box.append(el('button', { class: 'block', onclick: choose }, T('Choose shared folder…')));
    if (dir) box.append(el('div', { class: 'row2' },
      el('button', { onclick: () => sync() }, T('Check now')),
      el('button', { onclick: choose }, T('Other folder…')),
      el('button', { onclick: () => { if (confirm(T('Stop using the shared folder on this computer?'))) disconnect(); } }, T('Disconnect'))));
    if (status === 'ask') box.append(el('button', { class: 'linkbtn', onclick: choose }, T('Choose another folder')));
    return box;
  }
  function render() {
    const m = document.getElementById('sharedMenu'); if (m) m.replaceChildren(panel());
    const b = document.getElementById('sharedBanner');
    if (b) {
      b.replaceChildren();
      if (status === 'ask') {
        b.classList.remove('hidden');
        b.append(el('div', {}, el('b', {}, T('Shared folder')), el('br'), T('Click anywhere to connect. Tip: choose "Allow on every visit" and this step disappears.')),
          el('button', { class: 'primary', onclick: reconnect }, T('Connect')));
      } else b.classList.add('hidden');
    }
    const dot = document.getElementById('syncDot');
    if (dot) { dot.className = 'syncdot ' + (dir ? (status === 'error' ? 'err' : status === 'syncing' ? 'busy' : 'ok') : status === 'ask' ? 'warn' : 'off'); dot.title = statusText(); }
  }

  window.addEventListener('focus', () => { if (dir) sync(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && dir) sync(); });
  // Small settings files in the shared folder (used for the ChatGPT on/off switch, see js/chat.js)
  const readSetting = async (name) => (dir ? readJSON(name) : null);
  const writeSetting = async (name, data) => { if (!dir) throw new Error('No shared folder'); await writeText(name, JSON.stringify(data)); };
  // Write a file (for example an exported PNG) into a sub folder of the shared folder
  async function writeFile(sub, name, blob) {
    if (!dir) throw new Error('No shared folder');
    const d = await dir.getDirectoryHandle(sub, { create: true });
    const w = await (await d.getFileHandle(name, { create: true })).createWritable(); await w.write(blob); await w.close();
  }
  return { writeFile, init, choose, reconnect, disconnect, sync, soon, removed, connected, render, readSetting, writeSetting, _setDir: (h) => connect(h) };
})();
window.Shared = Shared;
