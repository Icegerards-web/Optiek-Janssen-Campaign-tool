/* Reel video editor (only for Reel pages)
 * ------------------------------------------------------------
 * A very simple video editor: put clips (videos or photos) after each other, trim them, choose a
 * transition between them, put a short text on a clip, and add the Reel's title card and end card
 * and some music. The result is exported as one 1080 × 1920 video.
 *
 * How it works:
 * - The edit itself is a small list ("clip 1: this file, from 2.0 s to 5.5 s, fade in, text …"),
 *   saved with the Reel cover page, so it's undone, saved and shared like the rest of the design.
 * - The video files themselves are big, so they're NOT put in the campaign or the shared folder.
 *   They're kept in this browser's own storage on this computer. On another computer the tool asks
 *   you to add the same file again ("missing here").
 * - Playing and exporting: 30 times a second the tool works out which clip(s) are on screen at that
 *   moment, lets the browser play those videos from the right point, and draws their current picture
 *   on a canvas, with the transition (fading, sliding, zooming) and the cards on top. Export records
 *   that canvas plus the sound with the browser's built-in recorder, in real time: a 20-second Reel
 *   takes 20 seconds to export.
 */
'use strict';
const ReelVideo = (() => {
  const W = 1080, H = 1920, TD = 0.6; // transition length in seconds
  const TRANS = [['cut', 'Cut'], ['fade', 'Fade'], ['black', 'Dip to black'], ['slide', 'Slide'], ['zoom', 'Zoom in']];
  let root = null, cv = null, x = null, page = null, data = null;
  const media = new Map();   // key -> { url, kind, w, h, dur, missing }
  const els = new Map();     // clip id -> <video> or <img> used for drawing
  let actx = null, master = null, dest = null; const gains = new Map(); let music = null, musicGain = null;
  let t = 0, playing = false, t0 = 0, raf = 0, recording = null;
  let segs = [], total = 0, cards = { title: null, end: null };

  const ease = (p) => { p = Math.max(0, Math.min(1, p)); return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; };
  const fmt = (s) => { s = Math.max(0, s); const m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`; };
  const hostPage = () => state.pages.find((p) => p.reel === 'cover') || (cur() && cur().reel ? cur() : null);
  const defaults = () => ({ clips: [], title: { on: true, dur: 3 }, end: { on: true, dur: 3 }, music: null, musicVol: 0.7, clipSound: true });

  /* ---------- media (kept in this browser, not in the campaign) ---------- */
  async function addFiles(files) {
    for (const f of files) {
      const kind = f.type.startsWith('video/') ? 'video' : (isImageFile(f) ? 'image' : null);
      if (!kind) continue;
      let file = f;
      if (kind === 'image' && isHeic(f)) { file = await HEIC.toJpeg(f); if (!file) continue; }
      const key = uid('m');
      await DB.set('media:' + key, file).catch(() => toast('This file could not be stored in the browser'));
      const m = await loadMedia(key, file, kind);
      if (!m) continue;
      data.clips.push({ id: uid('c'), key, name: f.name, kind, src: kind === 'video' ? m.dur : 3, in: 0, out: kind === 'video' ? Math.min(m.dur, 8) : 3, trans: data.clips.length ? 'fade' : 'cut', text: '', mute: false });
    }
    commit(); prepare(); render(); seek(t);
  }
  async function loadMedia(key, blob, kind) {
    if (media.has(key)) return media.get(key);
    const url = URL.createObjectURL(blob);
    const m = { url, kind, w: 0, h: 0, dur: 0 };
    try {
      if (kind === 'video') {
        const v = document.createElement('video'); v.preload = 'metadata'; v.muted = true; v.src = url;
        await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; });
        m.w = v.videoWidth; m.h = v.videoHeight; m.dur = isFinite(v.duration) ? v.duration : 10;
      } else {
        const im = await loadImage(url); m.w = im.naturalWidth; m.h = im.naturalHeight;
      }
    } catch (_) { toast('This file can\'t be played in the browser. Try an MP4 (H.264) video.'); return null; }
    media.set(key, m); return m;
  }
  async function loadAll() {
    for (const c of data.clips) {
      if (media.has(c.key)) continue;
      const blob = await DB.get('media:' + c.key).catch(() => null);
      if (blob) await loadMedia(c.key, blob, c.kind); else media.set(c.key, { missing: true });
    }
    if (data.music && !media.has(data.music.key)) {
      const blob = await DB.get('media:' + data.music.key).catch(() => null);
      media.set(data.music.key, blob ? { url: URL.createObjectURL(blob), kind: 'audio' } : { missing: true });
    }
  }
  async function relink(c, f) {
    await DB.set('media:' + c.key, f).catch(() => {});
    media.delete(c.key); els.delete(c.id);
    await loadMedia(c.key, f, c.kind); prepare(); render(); seek(t);
  }

  /* ---------- sound ---------- */
  function audio() {
    if (actx) return;
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      master = actx.createGain(); dest = actx.createMediaStreamDestination();
      master.connect(actx.destination); master.connect(dest);
    } catch (_) { actx = null; }
  }
  function route(el) {
    if (!actx || gains.has(el)) return;
    try { const s = actx.createMediaElementSource(el), g = actx.createGain(); g.gain.value = 0; s.connect(g); g.connect(master); gains.set(el, g); } catch (_) { /* */ }
  }

  /* ---------- the timeline ---------- */
  const lenOf = (c) => Math.max(0.3, (c.out || 0) - (c.in || 0));
  function prepare() {
    // the cards are drawn from the Reel's own title card and end card pages
    const draw = (p) => { if (!p) return null; const c = document.createElement('canvas'); c.width = W; c.height = H; const k = W / p.w; c.getContext('2d').scale(1, 1); renderPage(c.getContext('2d'), p, k); return { canvas: c, transparent: !!p.transparent }; };
    cards.title = data.title.on ? draw(state.pages.find((p) => p.reel === 'title')) : null;
    cards.end = data.end.on ? draw(state.pages.find((p) => p.reel === 'end')) : null;
    // clip elements
    for (const c of data.clips) {
      const m = media.get(c.key);
      if (!m || m.missing || els.has(c.id)) continue;
      if (c.kind === 'video') {
        const v = document.createElement('video'); v.src = m.url; v.preload = 'auto'; v.playsInline = true; v.crossOrigin = 'anonymous';
        v.addEventListener('seeked', () => { if (!playing) drawAt(t); });
        els.set(c.id, v); route(v);
      } else { const im = new Image(); im.src = m.url; im.onload = () => { if (!playing) drawAt(t); }; els.set(c.id, im); }
    }
    if (data.music && !music) { const m = media.get(data.music.key); if (m && !m.missing) { music = new Audio(m.url); route(music); musicGain = gains.get(music); } }
    // where every clip starts and ends
    segs = []; let end = 0;
    const list = data.clips.filter((c) => { const m = media.get(c.key); return m && !m.missing; }).map((c) => ({ c, kind: c.kind, len: lenOf(c) }));
    if (cards.title && !cards.title.transparent) list.unshift({ kind: 'card', card: cards.title, len: data.title.dur, c: { trans: 'cut' } });
    if (cards.end && !cards.end.transparent) list.push({ kind: 'card', card: cards.end, len: data.end.dur, c: { trans: 'fade' } });
    list.forEach((s, i) => {
      const tr = i ? (s.c.trans || 'cut') : 'cut';
      const td = tr === 'cut' ? 0 : Math.min(TD, s.len / 2, segs[i - 1].len / 2);
      s.tr = tr; s.td = td;
      s.start = i ? (tr === 'black' || tr === 'cut' ? end : end - td) : 0;
      s.end = s.start + s.len; end = s.end; segs.push(s);
    });
    total = end;
  }

  function drawSource(src, a, sc, dx, kenburns) {
    const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height;
    if (!sw || !sh) return;
    const k = Math.max(W / sw, H / sh) * sc * kenburns, dw = sw * k, dh = sh * k;
    x.globalAlpha = a; x.drawImage(src, (W - dw) / 2 + dx, (H - dh) / 2, dw, dh); x.globalAlpha = 1;
  }
  function drawText(txt, a) {
    if (!txt) return;
    x.save(); x.globalAlpha = a; x.textAlign = 'center'; x.font = `800 84px "Barlow Condensed"`;
    x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = 24; x.fillStyle = '#fff';
    const lines = txt.split('\n'); lines.forEach((l, i) => x.fillText(l, W / 2, H * 0.62 + i * 92));
    x.restore();
  }
  function drawAt(time) {
    if (!x) return;
    x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
    segs.forEach((s, i) => {
      if (time < s.start || time >= s.end) return;
      const local = time - s.start;
      let a = 1, dx = 0, sc = 1;
      if (s.td && local < s.td) {
        const p = ease(local / s.td);
        if (s.tr === 'fade' || s.tr === 'black') a = p;
        else if (s.tr === 'slide') dx = (1 - p) * W;
        else if (s.tr === 'zoom') { a = p; sc = 1.25 - 0.25 * p; }
      }
      const nx = segs[i + 1];
      if (nx && nx.tr === 'black' && local > s.len - nx.td) a *= Math.max(0, (s.len - local) / nx.td);
      if (s.kind === 'card') drawSource(s.card.canvas, a, sc, dx, 1);
      else {
        const e = els.get(s.c.id); if (e) drawSource(e, a, sc, dx, s.kind === 'image' ? 1 + 0.08 * local / s.len : 1);
        drawText(s.c.text, a);
      }
    });
    // see-through cards on top of the video
    if (cards.title && cards.title.transparent && time < data.title.dur) { x.globalAlpha = Math.max(0, Math.min(1, ease(time / 0.4), (data.title.dur - time) / 0.4)); x.drawImage(cards.title.canvas, 0, 0); x.globalAlpha = 1; }
    if (cards.end && cards.end.transparent && time > total - data.end.dur) { x.globalAlpha = Math.min(1, ease((time - (total - data.end.dur)) / 0.5)); x.drawImage(cards.end.canvas, 0, 0); x.globalAlpha = 1; }
    x.globalAlpha = 1;
  }
  // let the right videos play from the right point, at the right volume
  function syncMedia(time, play) {
    segs.forEach((s) => {
      if (s.kind !== 'video') return;
      const v = els.get(s.c.id); if (!v) return;
      const on = time >= s.start - 0.05 && time < s.end;
      const want = (s.c.in || 0) + Math.max(0, time - s.start);
      const g = gains.get(v);
      if (!on) { if (!v.paused) v.pause(); if (g) g.gain.value = 0; return; }
      if (play) {
        if (v.paused) { v.currentTime = want; v.play().catch(() => {}); }
        else if (Math.abs(v.currentTime - want) > 0.3) v.currentTime = want;
      } else if (Math.abs(v.currentTime - want) > 0.04) v.currentTime = want;
      if (g) {
        let a = 1; const local = time - s.start;
        if (s.td && local < s.td) a = local / s.td;
        if (s.end - time < TD) { const i = segs.indexOf(s), nx = segs[i + 1]; if (nx && nx.td) a = Math.min(a, (s.end - time) / nx.td); }
        g.gain.value = data.clipSound && !s.c.mute && play ? Math.max(0, Math.min(1, a)) : 0;
      }
    });
    if (music) {
      if (play) { if (music.paused) { music.currentTime = time; music.play().catch(() => {}); } else if (Math.abs(music.currentTime - time) > 0.3) music.currentTime = time; }
      else if (!music.paused) music.pause();
      if (musicGain) musicGain.gain.value = play ? data.musicVol * Math.max(0, Math.min(1, (total - time) / 1.2)) : 0;
    }
  }
  function stopAll() { for (const e of els.values()) if (e.pause) e.pause(); if (music) music.pause(); }

  /* ---------- play / scrub / export ---------- */
  function seek(time) { t = Math.max(0, Math.min(total, time)); syncMedia(t, false); drawAt(t); updTime(); }
  function play() {
    if (!total) return toast('Add a video or photo first');
    audio(); if (actx && actx.state === 'suspended') actx.resume();
    if (t >= total - 0.05) t = 0;
    playing = true; t0 = performance.now() - t * 1000; setPlayBtn();
    const step = () => {
      if (!playing) return;
      t = (performance.now() - t0) / 1000;
      if (t >= total) { t = total; pause(); if (recording) recording.stop(); return; }
      syncMedia(t, true); drawAt(t); updTime();
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }
  function pause() { playing = false; cancelAnimationFrame(raf); stopAll(); for (const g of gains.values()) g.gain.value = 0; setPlayBtn(); updTime(); }
  async function exportVideo() {
    if (!total) return toast('Add a video or photo first');
    if (!window.MediaRecorder || !cv.captureStream) return toast('This browser can\'t make videos. Use Chrome or Edge.');
    audio(); if (actx && actx.state === 'suspended') await actx.resume();
    pause(); seek(0);
    // MP4 with H.264 video is what Instagram wants. Chrome and Edge record AAC sound; plain Chromium only Opus.
    const types = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,opus', 'video/mp4;codecs=avc1,opus', 'video/webm;codecs=vp9,opus', 'video/webm'];
    const mime = types.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const stream = new MediaStream([...cv.captureStream(30).getVideoTracks(), ...(dest ? dest.stream.getAudioTracks() : [])]);
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 10e6 } : {});
    const chunks = []; rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
    const done = new Promise((r) => (rec.onstop = r));
    recording = rec; root.classList.add('recording');
    await new Promise((r) => setTimeout(r, 300)); // let the first clip load
    rec.start(250); play();
    await done; recording = null; root.classList.remove('recording');
    stream.getVideoTracks().forEach((tr) => tr.stop());
    const type = (rec.mimeType || mime || 'video/webm').split(';')[0], ext = type.includes('mp4') ? 'mp4' : 'webm';
    download(new Blob(chunks, { type }), `${safeName(state.name)}_reel_1080x1920.${ext}`);
    toast(ext === 'mp4' ? 'Reel video saved to your Downloads folder (MP4).' : 'Reel saved as WebM. Instagram doesn\'t take WebM: open it in CapCut first, or use Chrome / Edge for MP4.');
  }

  /* ---------- on screen ---------- */
  let timeLbl, scrub, playBtn;
  function updTime() { if (timeLbl) timeLbl.textContent = `${fmt(t)} / ${fmt(total)}`; if (scrub) { scrub.max = String(total || 0); scrub.value = String(t); } }
  function setPlayBtn() { if (playBtn) playBtn.textContent = T(playing ? 'Pause' : 'Play'); }
  async function open() {
    page = hostPage();
    if (!page) return toast('The video editor is for Reel pages. Make a Reel first (Home → Reel).');
    if (!page.reelVideo) page.reelVideo = defaults();
    data = page.reelVideo;
    audio();
    root = el('div', { class: 'rv-modal', role: 'dialog', 'aria-label': 'Reel video' });
    document.body.append(root);
    document.addEventListener('keydown', onKey);
    await loadAll(); prepare(); render(); seek(0);
  }
  function close() {
    pause(); document.removeEventListener('keydown', onKey);
    root?.remove(); root = null; cv = null; x = null;
    commit();
  }
  function onKey(ev) {
    if (!root || ['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target.tagName)) return;
    if (ev.key === ' ') { ev.preventDefault(); playing ? pause() : play(); }
    if (ev.key === 'Escape') close();
  }
  const changed = () => { commitSoon(); prepare(); seek(Math.min(t, total)); updTime(); };
  function pick(accept, multi, cb) {
    const i = el('input', { type: 'file', accept }); if (multi) i.multiple = true;
    i.onchange = () => cb([...i.files]); i.click();
  }
  function render() {
    if (!root) return;
    const keepScroll = root.querySelector('.rv-side')?.scrollTop || 0;
    root.innerHTML = '';
    const head = el('div', { class: 'rv-head' }, el('b', {}, 'Reel video'), el('span', { class: 'muted' }, 'Put clips after each other, choose transitions, export as one video.'), el('div', { class: 'spacer' }),
      el('button', { class: 'primary', onclick: exportVideo }, 'Export video'), el('button', { onclick: close }, 'Close'));
    cv = el('canvas', { width: W, height: H, class: 'rv-canvas' }); x = cv.getContext('2d');
    playBtn = el('button', { class: 'primary', onclick: () => (playing ? pause() : play()) });
    scrub = el('input', { type: 'range', min: '0', step: '0.01', class: 'rv-scrub' });
    scrub.addEventListener('input', () => { if (playing) pause(); seek(parseFloat(scrub.value)); });
    timeLbl = el('span', { class: 'rv-time', 'data-noi18n': '' });
    const left = el('div', { class: 'rv-left' }, el('div', { class: 'rv-stage' }, cv), el('div', { class: 'rv-ctl' }, playBtn, scrub, timeLbl),
      el('p', { class: 'hint rec-only' }, 'Recording… keep this tab open until it\'s done.'));
    const side = el('div', { class: 'rv-side' });
    side.append(el('button', { class: 'primary block', onclick: () => pick('video/*,image/*,.heic,.heif', true, addFiles) }, '+ Add videos or photos'));
    side.append(el('p', { class: 'hint' }, 'Tip: 3 to 5 short clips of 2 to 4 seconds. The videos stay on this computer; only the edit is saved in the campaign.'));
    if (!data.clips.length) side.append(el('p', { class: 'hint' }, 'No clips yet.'));
    data.clips.forEach((c, i) => side.append(clipCard(c, i)));
    side.append(cardsBox(), musicBox());
    root.append(head, el('div', { class: 'rv-body' }, left, side));
    side.scrollTop = keepScroll;
    setPlayBtn(); drawAt(t); updTime();
  }
  function clipCard(c, i) {
    const m = media.get(c.key) || {};
    const card = el('div', { class: 'rv-clip' + (m.missing ? ' missing' : '') });
    const thumb = c.kind === 'video' && !m.missing ? el('video', { src: m.url + '#t=' + (c.in || 0), muted: '', preload: 'metadata', class: 'rv-thumb' })
      : el('div', { class: 'rv-thumb', style: m.url ? `background-image:url(${m.url})` : '' });
    card.append(el('div', { class: 'rv-clip-h' }, el('span', { class: 'n' }, String(i + 1)), thumb,
      el('div', { class: 'grow' }, el('b', { 'data-noi18n': '' }, c.name), el('div', { class: 'muted small', 'data-noi18n': '' }, m.missing ? T('Missing on this computer') : `${lenOf(c).toFixed(1)} s`)),
      el('div', { class: 'rv-btns' },
        el('button', { class: 'icon', title: 'Move up', disabled: i ? null : '', onclick: () => { data.clips.splice(i - 1, 0, data.clips.splice(i, 1)[0]); changed(); render(); } }, '↑'),
        el('button', { class: 'icon', title: 'Move down', disabled: i < data.clips.length - 1 ? null : '', onclick: () => { data.clips.splice(i + 1, 0, data.clips.splice(i, 1)[0]); changed(); render(); } }, '↓'),
        el('button', { class: 'icon', title: 'Remove this clip', onclick: () => { data.clips.splice(i, 1); els.delete(c.id); changed(); render(); } }, '✕'))));
    if (m.missing) { card.append(el('button', { class: 'block', onclick: () => pick(c.kind === 'video' ? 'video/*' : 'image/*', false, (f) => f[0] && relink(c, f[0])) }, 'Add this file again')); return card; }
    if (c.kind === 'video') {
      const src = m.dur || c.src || 10;
      const rin = el('input', { type: 'range', min: '0', max: String(src), step: '0.1', value: String(c.in) });
      const rout = el('input', { type: 'range', min: '0', max: String(src), step: '0.1', value: String(c.out) });
      const lbl = el('span', { class: 'muted small', 'data-noi18n': '' });
      const upd = () => { lbl.textContent = `${(+c.in).toFixed(1)} s → ${(+c.out).toFixed(1)} s`; };
      rin.addEventListener('input', () => { c.in = Math.min(+rin.value, c.out - 0.3); rin.value = c.in; upd(); changed(); seekClip(c, 0); });
      rout.addEventListener('input', () => { c.out = Math.max(+rout.value, c.in + 0.3); rout.value = c.out; upd(); changed(); seekClip(c, lenOf(c) - 0.05); });
      upd();
      card.append(el('div', { class: 'rv-row' }, el('label', {}, 'Start'), rin), el('div', { class: 'rv-row' }, el('label', {}, 'End'), rout), lbl);
      const mu = el('input', { type: 'checkbox' }); mu.checked = !c.mute; mu.addEventListener('change', () => { c.mute = !mu.checked; changed(); });
      card.append(el('label', { class: 'chk' }, mu, ' ', T('Sound of this clip')));
    } else {
      const len = el('input', { type: 'number', min: '1', max: '15', step: '0.5', value: String(c.out - c.in) });
      len.addEventListener('change', () => { c.in = 0; c.out = Math.max(1, Math.min(15, +len.value || 3)); changed(); render(); });
      card.append(el('div', { class: 'rv-row' }, el('label', {}, 'Seconds'), len));
    }
    if (i) {
      const tr = el('select', {}, TRANS.map(([k, l]) => el('option', { value: k }, l))); tr.value = c.trans || 'cut';
      tr.addEventListener('change', () => { c.trans = tr.value; changed(); seekClip(c, -0.4); });
      card.append(el('div', { class: 'rv-row' }, el('label', {}, 'Transition'), tr));
    }
    const tx = el('input', { type: 'text', value: c.text || '', placeholder: T('Text on screen (optional)'), 'data-noi18n': '' });
    tx.addEventListener('input', () => { c.text = tx.value; commitSoon(); drawAt(t); });
    card.append(tx);
    return card;
  }
  // jump the preview to a moment inside a clip, to see a trim or a transition
  function seekClip(c, off) { const s = segs.find((q) => q.c === c); if (s) { if (playing) pause(); seek(s.start + (off < 0 ? Math.max(0, s.td + off) : off)); } }
  function cardsBox() {
    const box = el('div', { class: 'section' }, el('h3', {}, 'Title card and end card'));
    const has = (k) => state.pages.some((p) => p.reel === k);
    for (const [k, lbl] of [['title', 'Title card at the start'], ['end', 'End card at the end']]) {
      const cb = el('input', { type: 'checkbox' }); cb.checked = data[k].on; cb.disabled = !has(k);
      cb.addEventListener('change', () => { data[k].on = cb.checked; changed(); });
      const d = el('input', { type: 'number', min: '1', max: '8', step: '0.5', value: String(data[k].dur), style: 'width:70px' });
      d.addEventListener('change', () => { data[k].dur = Math.max(1, Math.min(8, +d.value || 3)); changed(); });
      box.append(el('div', { class: 'rv-row' }, el('label', { class: 'chk' }, cb, ' ', T(lbl)), d, el('span', { class: 'muted small' }, 's')));
    }
    box.append(el('p', { class: 'hint' }, 'These are the Reel title card and end card pages of this campaign. See-through cards are laid over the video; a card with a background gets its own few seconds.'));
    return box;
  }
  function musicBox() {
    const box = el('div', { class: 'section' }, el('h3', {}, 'Sound'));
    const cs = el('input', { type: 'checkbox' }); cs.checked = data.clipSound; cs.addEventListener('change', () => { data.clipSound = cs.checked; changed(); });
    box.append(el('label', { class: 'chk' }, cs, ' ', T('Keep the sound of the clips')));
    if (data.music) {
      const m = media.get(data.music.key) || {};
      const vol = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(data.musicVol) });
      vol.addEventListener('input', () => { data.musicVol = +vol.value; commitSoon(); });
      box.append(el('div', { class: 'rv-row' }, el('span', { 'data-noi18n': '' }, '♪ ' + data.music.name + (m.missing ? ` (${T('missing on this computer')})` : '')),
        el('button', { class: 'icon', title: 'Remove the music', onclick: () => { data.music = null; if (music) { music.pause(); music = null; } changed(); render(); } }, '✕')));
      box.append(el('div', { class: 'rv-row' }, el('label', {}, 'Volume'), vol));
    } else box.append(el('button', { class: 'block', onclick: () => pick('audio/*', false, async (f) => {
      if (!f[0]) return; const key = uid('m'); await DB.set('media:' + key, f[0]).catch(() => {});
      media.set(key, { url: URL.createObjectURL(f[0]), kind: 'audio' }); data.music = { key, name: f[0].name }; music = null; changed(); render();
    }) }, '+ Add music'));
    box.append(el('p', { class: 'hint' }, 'Only use music you may use. Or skip it here and pick a song in Instagram when you post: that also helps the Reel get found.'));
    return box;
  }
  return { open, close, frameAt: (time) => { t = time; drawAt(time); }, _state: () => ({ segs: segs.map((s) => [s.kind, s.tr, +s.start.toFixed(2), +s.end.toFixed(2)]), total }) };
})();
window.ReelVideo = ReelVideo;
