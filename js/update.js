/* Updates from GitHub
 * ------------------------------------------------------------
 * The newest version of the tool lives in the GitHub repository below. "Check for updates" asks
 * GitHub which files the newest version has, and compares them with the files in your tool folder.
 * Only files that are different are downloaded and written into the tool folder; then the tool
 * restarts itself. Your campaigns, planner and templates are not touched: they live in the browser
 * and the shared folder, not in the tool folder.
 *
 * How it knows a file is different: Git gives every file a fingerprint (a "SHA-1 hash", a 40-character
 * code calculated from the file's exact content). The tool calculates the same fingerprint for your
 * local file. Same code = same file, so nothing needs downloading.
 *
 * Writing into the tool folder needs the same browser permission as the shared folder (Chrome / Edge):
 * the first time, you pick the tool folder (the one with index.html in it).
 * If the tool folder is in OneDrive, one update reaches every computer that uses that folder.
 */
'use strict';
const Updater = (() => {
  const REPO = 'Icegerards-web/Optiek-Janssen-Campaign-tool', BRANCH = 'main';
  const API = `https://api.github.com/repos/${REPO}`;
  const supported = typeof window.showDirectoryPicker === 'function';
  let latest = null, installed = null, status = 'idle', progress = '';

  async function init() {
    try { installed = JSON.parse((await DB.get('installedVersion')) || 'null'); } catch (_) { installed = null; }
    // check by itself at most every 6 hours (GitHub allows 60 checks an hour without an account)
    let last = 0; try { last = +(localStorage.getItem('oj-update-checked') || 0); } catch (_) { /* */ }
    if (Date.now() - last > 6 * 3600e3) check(true);
    render();
  }
  async function check(quiet) {
    status = 'checking'; render();
    try {
      const r = await fetch(`${API}/commits/${BRANCH}`, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
      if (!r.ok) throw new Error(r.status === 403 ? 'limit' : 'http');
      const c = await r.json();
      latest = { sha: c.sha, date: c.commit?.committer?.date || c.commit?.author?.date, message: (c.commit?.message || '').split('\n')[0] };
      try { localStorage.setItem('oj-update-checked', String(Date.now())); } catch (_) { /* */ }
      status = installed && installed.sha === latest.sha ? 'current' : 'available';
      if (!quiet && status === 'current') toast('You have the newest version');
    } catch (e) {
      status = 'offline';
      if (!quiet) toast(e.message === 'limit' ? 'GitHub is busy. Try again in an hour.' : 'Could not reach GitHub. Are you online?');
    }
    render();
  }

  /* ---------- the tool folder ---------- */
  async function toolFolder() {
    let h = null; try { h = await DB.get('toolDir'); } catch (_) { /* */ }
    if (h) {
      let p = 'prompt'; try { p = await h.queryPermission({ mode: 'readwrite' }); } catch (_) { /* */ }
      if (p !== 'granted') { try { p = await h.requestPermission({ mode: 'readwrite' }); } catch (_) { p = 'denied'; } }
      if (p === 'granted' && await looksLikeTool(h)) return h;
    }
    toast('Choose the folder of this tool: the one with index.html in it.');
    try { h = await window.showDirectoryPicker({ id: 'oj-tool', mode: 'readwrite' }); } catch (_) { return null; }
    if (!(await looksLikeTool(h))) { toast('That is not the tool folder: index.html and the js folder should be in it.'); return null; }
    await DB.set('toolDir', h).catch(() => {});
    return h;
  }
  async function looksLikeTool(h) {
    try { await h.getFileHandle('index.html'); const js = await h.getDirectoryHandle('js'); await js.getFileHandle('app.js'); return true; } catch (_) { return false; }
  }
  async function fileAt(root, path, create) {
    const parts = path.split('/'); let d = root;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create });
    return d.getFileHandle(parts[parts.length - 1], { create });
  }
  // Git's fingerprint of a file: SHA-1 of "blob <size>\0" followed by the content
  async function gitSha(buf) {
    const head = new TextEncoder().encode(`blob ${buf.byteLength}\0`);
    const all = new Uint8Array(head.length + buf.byteLength); all.set(head); all.set(new Uint8Array(buf), head.length);
    const h = await crypto.subtle.digest('SHA-1', all);
    return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const SKIP = /^(\.github\/|\.gitignore$|\.gitattributes$)/;

  async function install() {
    if (!supported) return toast('Updating needs Chrome or Edge');
    if (!latest) await check(true);
    if (!latest) return;
    const root = await toolFolder(); if (!root) return;
    status = 'installing'; progress = T('Looking at the files…'); render();
    try {
      const r = await fetch(`${API}/git/trees/${latest.sha}?recursive=1`, { cache: 'no-store' });
      if (!r.ok) throw new Error('tree');
      const tree = (await r.json()).tree.filter((x) => x.type === 'blob' && !SKIP.test(x.path) && !x.path.includes('..'));
      const todo = [];
      for (const f of tree) {
        let same = false;
        try { const fh = await fileAt(root, f.path, false); same = (await gitSha(await (await fh.getFile()).arrayBuffer())) === f.sha; } catch (_) { /* new file */ }
        if (!same) todo.push(f);
      }
      // download everything first, so a broken connection never leaves a half-updated tool
      const got = [];
      for (const [i, f] of todo.entries()) {
        progress = T(`Downloading ${i + 1} of ${todo.length}…`); render();
        const res = await fetch(`https://raw.githubusercontent.com/${REPO}/${latest.sha}/${f.path.split('/').map(encodeURIComponent).join('/')}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('download');
        const buf = await res.arrayBuffer();
        if ((await gitSha(buf)) !== f.sha) throw new Error('check');
        got.push([f.path, buf]);
      }
      progress = T('Installing…'); render();
      for (const [path, buf] of got) { const w = await (await fileAt(root, path, true)).createWritable(); await w.write(buf); await w.close(); }
      installed = { sha: latest.sha, date: latest.date, message: latest.message };
      await DB.set('installedVersion', JSON.stringify(installed));
      if (Projects.dirty) await Projects.saveCurrent();
      status = 'current'; render();
      toast(got.length ? T(`Updated ${got.length} files. Restarting…`) : T('Everything was already up to date'));
      if (got.length && !window.__ojNoReload) setTimeout(() => location.reload(), 1200);
    } catch (e) {
      status = 'available'; render();
      toast(e.message === 'check' ? 'A download was damaged, nothing was changed. Try again.' : 'The update failed, nothing was changed. Try again later.');
    }
  }

  /* ---------- on screen ---------- */
  const when = (d) => (d ? new Date(d).toLocaleDateString(LANG === 'nl' ? 'nl-NL' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  function panel() {
    const box = el('div', { class: 'sharedbox' });
    const v = installed ? `${T('Installed:')} ${when(installed.date)} (${installed.sha.slice(0, 7)})` : T('Installed: from a zip file (version unknown)');
    box.append(el('p', { class: 'hint', 'data-noi18n': '' }, v));
    if (status === 'checking') box.append(el('p', { class: 'hint' }, 'Checking…'));
    if (status === 'installing') box.append(el('p', { class: 'hint', 'data-noi18n': '' }, progress));
    if (status === 'offline') box.append(el('p', { class: 'hint' }, 'Could not reach GitHub.'));
    if (status === 'current') box.append(el('p', { class: 'hint' }, '✓ ', T('You have the newest version.')));
    if (status === 'available' && latest) {
      box.append(el('p', { class: 'hint', 'data-noi18n': '' }, `${T('New version from')} ${when(latest.date)}: ${latest.message}`));
      box.append(el('button', { class: 'primary block', onclick: install }, T('Update now')));
    }
    if (status !== 'installing') box.append(el('button', { class: 'block', onclick: () => check(false) }, T('Check for updates')));
    return box;
  }
  function render() {
    const m = document.getElementById('updateMenu'); if (m) m.replaceChildren(panel());
    // The Updates section in the ☰ menu is folded; open it by itself when there is something to do
    const sec = document.getElementById('updateSec'); if (sec && (status === 'available' || status === 'installing')) sec.open = true;
    const b = document.getElementById('updateBanner');
    if (b) {
      b.replaceChildren();
      const show = status === 'available' && latest && supported;
      b.classList.toggle('hidden', !show);
      if (show) b.append(el('div', {}, el('b', {}, T('A new version of the tool is ready')), el('br'), el('span', { 'data-noi18n': '' }, latest.message)),
        el('button', { class: 'primary', onclick: install }, T('Update now')));
    }
  }
  return { init, check, install, render };
})();
window.Updater = Updater;
