/* Optiek Janssen Campaign Maker
 * ------------------------------------------------------------
 * How it works, in short:
 *  - A design ("page") is just a list of elements (photo, text, shape, wave, logo)
 *    stored as plain data, e.g. {type:'text', text:'Vakantie!', x:60, y:1200, size:150, ...}.
 *  - Every time something changes, the whole list is drawn again, bottom to top,
 *    onto an HTML <canvas> at the real output size (e.g. 1080x1920 px).
 *  - Exporting simply draws the same list on a fresh canvas and saves it as PNG/JPG.
 *  - Undo keeps copies of that list; "Save" writes it (plus your photos) to a file.
 */
'use strict';

/* ============================== Brand ============================== */
const BRAND = {
  logoBlue: '#0062A4', navy: '#235A96', sky: '#3F86D4', gold: '#E0A458', lightGold: '#F2C987',
  bronze: '#9A6A33', darkBronze: '#5E3812', cream: '#FBF7F1', white: '#FFFFFF', ink: '#1E2430',
};
/* ---------- Themes ----------
 * Every post or Reel can get one of five fixed themes (plus "sale & holidays"). Working from themes
 * solves the "no idea this week" problem, and the Planner uses them to check the mix. */
const THEMES = [
  { k: 'humor', t: 'Humor & sketches', c: '#E0A458' },
  { k: 'family', t: 'The family (70 years)', c: '#9A6A33' },
  { k: 'only', t: 'Only here (exclusive brands)', c: '#0062A4' },
  { k: 'customers', t: 'Customers', c: '#2e9d63' },
  { k: 'expert', t: 'Expertise', c: '#3F86D4' },
  { k: 'sale', t: 'Sale & holidays', c: '#c0392b' },
];
const themeInfo = (k) => THEMES.find((x) => x.k === k) || null;
function themeSelect(value, onChange) {
  const s = el('select', {}, el('option', { value: '' }, '–'), THEMES.map((x) => el('option', { value: x.k }, x.t)));
  s.value = value || ''; s.addEventListener('change', () => onChange(s.value || null));
  return s;
}
const SWATCHES = ['#0062A4', '#235A96', '#3F86D4', '#9CC3EC', '#E0A458', '#F2C987', '#9A6A33', '#5E3812', '#FFFFFF', '#1E2430', '#000000'];

const FILL_PRESETS = {
  gold:   { label: 'Gold',   type: 'linear', angle: 0,  stops: [[0, '#7C5624'], [0.22, '#C08A4A'], [0.5, '#EFB869'], [0.62, '#F6D29A'], [0.82, '#C08A4A'], [1, '#7C5624']] },
  bronze: { label: 'Bronze', type: 'radial', angle: 0,  stops: [[0, '#C99A5B'], [0.5, '#94622B'], [1, '#5E3812']] },
  softGold: { label: 'Soft gold', type: 'linear', angle: 0, stops: [[0, '#D9A25E'], [1, '#F2C987']] },
  blue:   { label: 'Blue',   type: 'linear', angle: 90, stops: [[0, '#2D6FBF'], [1, '#1A4B8C']] },
  sky:    { label: 'Light blue', type: 'linear', angle: 90, stops: [[0, '#5B9BE6'], [1, '#2F72C4']] },
  navy:   { label: 'Navy', type: 'solid', color: '#235A96' },
  white:  { label: 'White', type: 'solid', color: '#FFFFFF' },
};

const FONTS = [
  { family: 'Barlow Condensed', weights: [300, 500, 600, 700, 800], italics: [700], note: 'headlines (like "Vakantie!")' },
  { family: 'Barlow', weights: [300, 400, 700], italics: [300, 400], note: 'body text, "BESTE KLANT,"' },
  { family: 'Montserrat', weights: [300, 400, 500, 600, 700, 800, 900], italics: [400, 700, 800], note: 'bold sale text ("SALE")' },
  { family: 'Bebas Neue', weights: [400], italics: [], note: 'tall caps' },
  { family: 'Playfair Display', weights: [400, 600, 700, 900], italics: [], note: 'elegant serif' },
  { family: 'Caveat', weights: [400, 700], italics: [], note: 'handwritten' },
];

const FORMATS = [
  { group: 'Social media', items: [
    { name: 'Instagram post (square)', w: 1080, h: 1080 },
    { name: 'Instagram post (3:4, recommended)', w: 2160, h: 2880 },
    { name: 'Instagram post (portrait 4:5)', w: 1080, h: 1350 },
    { name: 'Story / Reel / TikTok (9:16)', w: 1080, h: 1920 },
    { name: 'Facebook / LinkedIn post (landscape)', w: 1200, h: 630 },
    { name: 'Facebook cover', w: 1640, h: 624 },
    { name: 'Google Business post', w: 1200, h: 900 },
  ] },
  { group: 'Print (300 dpi)', print: true, items: [
    { name: 'A6 flyer / postcard', w: 1240, h: 1748, mm: '105×148 mm' },
    { name: 'A5 flyer', w: 1748, h: 2480, mm: '148×210 mm' },
    { name: 'A4 flyer / poster', w: 2480, h: 3508, mm: '210×297 mm' },
    { name: 'DL flyer', w: 1169, h: 2480, mm: '99×210 mm' },
    { name: 'A3 poster', w: 3508, h: 4961, mm: '297×420 mm' },
  ] },
];
const MM_TO_PX = 300 / 25.4;
// Very big print sizes (banners, roll-ups) would become enormous at 300 dpi and make the browser run
// out of memory. A page may be at most 16000 px on a side and about 60 million pixels in total, so for
// large sizes the tool automatically uses a lower dpi. Banners are seen from a distance, so 150 or
// 100 dpi still prints sharp.
const MAX_SIDE = 16000, MAX_AREA = 60e6;
function printDpi(wMm, hMm) {
  for (const d of [300, 200, 150, 100, 72]) {
    const w = wMm * d / 25.4, h = hMm * d / 25.4;
    if (w <= MAX_SIDE && h <= MAX_SIDE && w * h <= MAX_AREA) return d;
  }
  return 0;
}

/* ============================== Utils ============================== */
const $ = (s, r = document) => r.querySelector(s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const clone = (o) => JSON.parse(JSON.stringify(o));
let _uid = Date.now() % 100000;
const uid = (p = 'e') => p + (++_uid).toString(36) + Math.random().toString(36).slice(2, 5);
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const k in attrs) {
    if (k === 'class') n.className = attrs[k];
    else if (k === 'style') n.style.cssText = attrs[k];
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), attrs[k]);
    else if (attrs[k] !== undefined && attrs[k] !== null) n.setAttribute(k, attrs[k]);
  }
  for (const c of kids.flat()) if (c != null) n.append(c.nodeType ? c : document.createTextNode(c));
  return n;
}
function hexToRgba(hex, a = 1) {
  let h = (hex || '#000').replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function toast(msg) {
  const t = $('#toast'); t.textContent = T(msg); t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

/* ============================== State ============================== */
// images: id -> dataURL. Elements only store the id, which keeps undo history small.
const BUILTIN_IMAGES = { __logo: OJ_ASSETS.logo, __logoWhite: OJ_ASSETS.logoWhite };
let images = {};          // user photos
const imgCache = {};      // id -> HTMLImageElement
let state = { id: null, name: 'New campaign', pages: [], current: 0 };
let selId = null;
let panMode = false;      // dragging a photo moves it *inside* its frame
let showSafe = false;
let showReelGuides = true; // the Reel guides are on by default on Reel pages
let zoom = 1;
let guides = [];          // snapping lines shown while dragging

const cur = () => state.pages[state.current];
const selected = () => (cur() ? cur().elements.find((e) => e.id === selId) : null) || null;
const TPL_IMAGES = {}; // photos inside your own templates, only for the previews
function imgSrc(id) { return BUILTIN_IMAGES[id] || images[id] || TPL_IMAGES[id]; }
function getImg(id) {
  if (!id) return null;
  let im = imgCache[id];
  if (!im) {
    const src = imgSrc(id); if (!src) return null;
    im = new Image(); im.onload = () => { requestRender(); refreshThumbs(); thumbsDirty(); }; im.src = src; imgCache[id] = im;
  }
  return im.complete && im.naturalWidth ? im : null;
}

/* ============================== Element factories ============================== */
const NO_SHADOW = () => ({ on: false, color: '#000000', opacity: 0.35, blur: 18, x: 0, y: 8 });
function mkText(text, o = {}) {
  return Object.assign({
    id: uid(), type: 'text', name: '', text, x: 80, y: 80, w: 900, h: 100, rot: 0, opacity: 1,
    font: 'Barlow Condensed', weight: 700, italic: false, size: 90, align: 'left', lineHeight: 1.1,
    letterSpacing: 0, upper: false, fill: { type: 'solid', color: BRAND.navy },
    shadow: NO_SHADOW(), stroke: { on: false, color: '#FFFFFF', width: 4 },
  }, o);
}
function mkImage(imgId, o = {}) {
  return Object.assign({
    id: uid(), type: 'image', name: '', imgId, x: 0, y: 0, w: 600, h: 600, rot: 0, opacity: 1,
    zoom: 1, panX: 0, panY: 0, mask: 'rect', radius: 40, flipX: false,
    brightness: 100, contrast: 100, saturation: 100, blur: 0, shadow: NO_SHADOW(),
  }, o);
}
function mkLogo(o = {}) { return mkImage('__logo', Object.assign({ name: 'Logo', w: 540, h: 540 * 361 / 864 }, o)); }
function mkShape(shape, o = {}) {
  return Object.assign({
    id: uid(), type: 'shape', name: '', shape, x: 200, y: 200, w: 300, h: 300, rot: 0, opacity: 1,
    fill: clone(FILL_PRESETS.bronze), radius: 40, rays: 5, points: 16,
    stroke: { on: false, color: '#FFFFFF', width: 6 }, lineW: 14, shadow: NO_SHADOW(),
  }, o);
}
function mkWave(side, o = {}) {
  return Object.assign({
    id: uid(), type: 'wave', name: '', side, x: 0, y: 0, w: 0, h: 0, rot: 0, opacity: 1,
    depth: 0.22, tilt: -0.04, curve: 0.045, bulge: 0, flip: false, segments: 1, variation: 0,
    fill: '#FFFFFF', edge: true, thickness: 0.02, edgeFill: clone(FILL_PRESETS.gold), shadow: NO_SHADOW(),
  }, o);
}
function elName(e) {
  if (e.name) return e.name;
  if (e.type === 'text') return 'Text: ' + (e.text || '').split('\n')[0].slice(0, 22);
  if (e.type === 'image') return e.imgId && e.imgId.startsWith('__logo') ? 'Logo' : (e.imgId ? 'Photo' : 'Photo frame (empty)');
  if (e.type === 'shape') return { ellipse: 'Circle', rect: 'Rectangle', swoosh: 'Gold swoosh', rays: 'Sun rays', burst: 'Burst badge', line: 'Line', ring: 'Ring' }[e.shape] || 'Shape';
  if (e.type === 'wave') return 'Wave (' + e.side + ')';
  return e.type;
}

/* ============================== Templates ============================== */
// Templates are written in fractions of the page, so they work for every format.
const TEMPLATES = [
  { id: 'frame', name: 'Photo + waves + logo', build(W, H) {
    const lw = Math.min(W * 0.48, H * 0.4 * 864 / 361), lh = lw * 361 / 864;
    return [
      mkImage(null, { name: 'Main photo', x: 0, y: 0, w: W, h: H, cover: true }),
      mkWave('top', { depth: 0.07, tilt: -0.2, curve: 0.085 }),
      mkWave('bottom', { depth: 0.22, tilt: -0.03, curve: 0.045 }),
      mkLogo({ w: lw, h: lh, x: (W - lw) / 2, y: H - H * 0.11 - lh / 2 }),
    ];
  } },
  { id: 'question', name: 'Question / info (Maandplan)', build(W, H) {
    const u = Math.min(W / 1080, H / 1350), lw = Math.min(W * 0.4, H * 0.22 * 864 / 361), lh = lw * 361 / 864, top = H * 0.73;
    return [
      mkImage(null, { name: 'Main photo', x: 0, y: 0, w: W, h: H, cover: true }),
      mkWave('top', { depth: 0.09, tilt: 0.22, curve: -0.08 }),
      mkWave('bottom', { depth: 0.3, tilt: -0.04, curve: 0.045 }),
      mkLogo({ w: lw, h: lh, x: W - lw - W * 0.04, y: H * 0.02 }),
      mkText('BESTE KLANT,', { x: 60 * u, y: top, w: W - 120 * u, size: 44 * u, font: 'Barlow', weight: 300, fill: { type: 'solid', color: BRAND.gold }, letterSpacing: 1 }),
      mkText('WIST U AL VAN ONS\nMAANDPLAN?', { role: 'headline', x: 60 * u, y: top + 60 * u, w: W - 120 * u, size: 118 * u, weight: 800, upper: true, fill: { type: 'solid', color: BRAND.logoBlue }, lineHeight: 1.05 }),
    ];
  } },
  { id: 'clean', name: 'Clean frame (no logo)', build(W, H) {
    return [
      mkImage(null, { name: 'Main photo', x: 0, y: 0, w: W, h: H, cover: true }),
      mkWave('top', { depth: 0.06, tilt: -0.2, curve: 0.085 }),
      mkWave('bottom', { depth: 0.2, tilt: -0.03, curve: 0.045 }),
    ];
  } },
  // ---- Picture-only templates (no text): photo, brand shapes and logo ----
  { id: 'window', name: 'Rounded window', build(W, H) {
    const u = Math.min(W, H) / 1080, fw = W * 0.7, fh = Math.min(H * 0.68, fw * 1.9), x = (W - fw) / 2, y = H * 0.06, b = 10 * u;
    const lw = Math.min(W * 0.4, H * 0.12 * 864 / 361), lh = lw * 361 / 864;
    return [
      mkShape('rect', { name: 'Gold border', x: x - b, y: y - b, w: fw + 2 * b, h: fh + 2 * b, radius: fw / 2 + b, fill: clone(FILL_PRESETS.gold), locked: true }),
      mkImage(null, { name: 'Main photo', x, y, w: fw, h: fh, mask: 'rounded', radius: fw / 2 }),
      mkShape('swoosh', { name: 'Gold swoosh', x: W * 0.2, y: y + fh + H * 0.02, w: W * 0.6, h: 80 * u, fill: clone(FILL_PRESETS.gold) }),
      mkLogo({ w: lw, h: lh, x: (W - lw) / 2, y: H - H * 0.035 - lh }),
    ];
  } },
  { id: 'circle', name: 'Round photo + gold ring', build(W, H) {
    const u = Math.min(W, H) / 1080, d = Math.min(W * 0.78, H * 0.6), x = (W - d) / 2, y = Math.max(H * 0.06, (H * 0.8 - d) / 2), g = d * 0.05;
    const lw = Math.min(W * 0.46, H * 0.1 * 864 / 361), lh = lw * 361 / 864;
    return [
      mkShape('ellipse', { name: 'Soft gold dot', x: W * 0.05, y: y - g * 0.4, w: d * 0.22, h: d * 0.22, fill: clone(FILL_PRESETS.softGold), opacity: 0.35 }),
      mkShape('ellipse', { name: 'Blue dot', x: W * 0.8, y: y + d * 0.72, w: d * 0.14, h: d * 0.14, fill: clone(FILL_PRESETS.sky), opacity: 0.25 }),
      mkShape('ring', { name: 'Gold ring', x: x - g, y: y - g, w: d + 2 * g, h: d + 2 * g, lineW: 9 * u, fill: clone(FILL_PRESETS.gold) }),
      mkImage(null, { name: 'Main photo', x, y, w: d, h: d, mask: 'circle' }),
      mkWave('bottom', { name: 'Blue wave', depth: 0.17, tilt: -0.04, curve: 0.04, fill: BRAND.navy }),
      mkImage('__logoWhite', { name: 'Logo', w: lw, h: lh, x: (W - lw) / 2, y: H - H * 0.085 - lh / 2 }),
    ];
  } },
  { id: 'bluewave', name: 'Photo + blue wave', build(W, H) {
    const lw = Math.min(W * 0.44, H * 0.13 * 864 / 361), lh = lw * 361 / 864;
    return [
      mkImage(null, { name: 'Main photo', x: 0, y: 0, w: W, h: H, cover: true }),
      mkWave('top', { depth: 0.05, tilt: 0.12, curve: -0.05, thickness: 0.014 }),
      mkWave('bottom', { name: 'Blue wave', depth: 0.25, tilt: 0.04, curve: -0.05, fill: BRAND.navy, thickness: 0.024 }),
      mkImage('__logoWhite', { name: 'Logo', w: lw, h: lh, x: (W - lw) / 2, y: H - H * 0.115 - lh / 2 }),
    ];
  } },
  { id: 'side', name: 'Photo + side wave', build(W, H) {
    const lw = Math.min(H * 0.42, W * 0.23 * 864 / 361), lh = lw * 361 / 864, cx = W * 0.135, cy = H * 0.5;
    return [
      mkImage(null, { name: 'Main photo', x: 0, y: 0, w: W, h: H, cover: true }),
      mkWave('left', { depth: 0.31, tilt: 0.06, curve: 0.06, thickness: 0.025 }),
      mkLogo({ w: lw, h: lh, x: cx - lw / 2, y: cy - lh / 2, rot: -90 }),
    ];
  } },
  { id: 'duo', name: 'Two photos + gold ribbon', build(W, H) {
    const u = Math.min(W, H) / 1080, sh = () => ({ on: true, color: '#3A2A10', opacity: 0.25, blur: 36, x: 0, y: 12 });
    const lw = Math.min(W * 0.36, H * 0.1 * 864 / 361), lh = lw * 361 / 864;
    return [
      mkWave('bottom', { name: 'Gold ribbon', depth: 0.21, tilt: -0.08, curve: 0.06, segments: 2, variation: 0.3, fill: 'none', thickness: 0.022 }),
      mkImage(null, { name: 'Photo 1', x: W * 0.06, y: H * 0.06, w: W * 0.54, h: H * 0.46, mask: 'rounded', radius: 34 * u, shadow: sh() }),
      mkImage(null, { name: 'Photo 2', x: W * 0.4, y: H * 0.3, w: W * 0.54, h: H * 0.44, mask: 'rounded', radius: 34 * u, shadow: sh() }),
      mkLogo({ w: lw, h: lh, x: W - W * 0.06 - lw, y: H - H * 0.045 - lh }),
    ];
  } },
  { id: 'ribbons', name: 'Photo + gold ribbons', build(W, H) {
    const u = Math.min(W, H) / 1080, lw = Math.min(W * 0.36, H * 0.09 * 864 / 361), lh = lw * 361 / 864, pw = lw * 1.3, ph = lh * 1.55;
    return [
      mkImage(null, { name: 'Main photo', x: 0, y: 0, w: W, h: H, cover: true }),
      mkWave('top', { name: 'Gold ribbon (top)', depth: 0.1, tilt: -0.1, curve: 0.06, fill: 'none', thickness: 0.016 }),
      mkWave('bottom', { name: 'Gold ribbon (bottom)', depth: 0.2, tilt: 0.06, curve: -0.06, segments: 2, variation: 0.3, fill: 'none', thickness: 0.022 }),
      mkShape('rect', { name: 'White label', x: (W - pw) / 2, y: H - H * 0.05 - ph, w: pw, h: ph, radius: ph / 2, fill: clone(FILL_PRESETS.white), shadow: { on: true, color: '#000000', opacity: 0.2, blur: 24, x: 0, y: 6 } }),
      mkLogo({ w: lw, h: lh, x: (W - lw) / 2, y: H - H * 0.05 - ph + (ph - lh) / 2 }),
    ];
  } },
  // ---- Hook-first templates: a big question or statement is the first thing a stranger sees ----
  { id: 'hook-question', name: 'Hook: big question + photo', build(W, H) {
    const u = Math.min(W / 1080, H / 1350), lw = Math.min(W * 0.34, H * 0.08 * 864 / 361), lh = lw * 361 / 864, ph = H * 0.42, pw = W * 0.84;
    return [
      mkText('WIST U DAT…', { x: 70 * u, y: H * 0.06, w: W - 140 * u, size: 46 * u, font: 'Barlow', weight: 300, letterSpacing: 2, fill: { type: 'solid', color: BRAND.gold } }),
      mkText('Waarom zie ik\n\'s avonds slechter?', { role: 'headline', x: 70 * u, y: H * 0.06 + 70 * u, w: W - 140 * u, size: 150 * u, weight: 800, lineHeight: 1, fill: { type: 'solid', color: BRAND.navy } }),
      mkImage(null, { name: 'Main photo', x: (W - pw) / 2, y: H - H * 0.12 - ph, w: pw, h: ph, mask: 'rounded', radius: 40 * u }),
      mkLogo({ w: lw, h: lh, x: (W - lw) / 2, y: H - H * 0.06 - lh / 2 }),
    ];
  } },
  { id: 'hook-statement', name: 'Hook: bold statement on blue', bg: BRAND.navy, build(W, H) {
    const u = Math.min(W / 1080, H / 1350), d = Math.min(W, H) * 0.34, lw = Math.min(W * 0.34, H * 0.08 * 864 / 361), lh = lw * 361 / 864;
    return [
      mkText('70 jaar.\nDrie generaties.\nEén familie.', { role: 'headline', x: 70 * u, y: H * 0.1, w: W - 140 * u, size: 130 * u, weight: 800, lineHeight: 1.02, fill: { type: 'solid', color: '#FFFFFF' } }),
      mkShape('swoosh', { name: 'Gold swoosh', x: 70 * u, y: H * 0.1 + 430 * u, w: W * 0.45, h: 60 * u, fill: clone(FILL_PRESETS.gold) }),
      mkShape('ring', { name: 'Gold ring', x: W - d - 70 * u - 12 * u, y: H - d - H * 0.14 - 12 * u, w: d + 24 * u, h: d + 24 * u, lineW: 8 * u, fill: clone(FILL_PRESETS.gold) }),
      mkImage(null, { name: 'Main photo', x: W - d - 70 * u, y: H - d - H * 0.14, w: d, h: d, mask: 'circle' }),
      mkImage('__logoWhite', { name: 'Logo', w: lw, h: lh, x: 70 * u, y: H - H * 0.07 - lh / 2 }),
    ];
  } },
  { id: 'hook-photo', name: 'Hook: text over photo', build(W, H) {
    const u = Math.min(W / 1080, H / 1350), lw = Math.min(W * 0.34, H * 0.08 * 864 / 361), lh = lw * 361 / 864;
    return [
      mkImage(null, { name: 'Main photo', x: 0, y: 0, w: W, h: H, cover: true }),
      mkShape('rect', { name: 'Dark band', x: 0, y: H * 0.52, w: W, h: H * 0.48, radius: 0, fill: { type: 'solid', color: '#10233D' }, opacity: 0.6 }),
      mkText('Deze bril vind je\nnergens anders in de regio', { role: 'headline', x: 70 * u, y: H * 0.56, w: W - 140 * u, size: 110 * u, weight: 800, lineHeight: 1.02, fill: { type: 'solid', color: '#FFFFFF' } }),
      mkShape('swoosh', { name: 'Gold swoosh', x: 70 * u, y: H * 0.56 + 250 * u, w: W * 0.4, h: 50 * u, fill: clone(FILL_PRESETS.gold) }),
      mkImage('__logoWhite', { name: 'Logo', w: lw, h: lh, x: W - lw - 60 * u, y: H - H * 0.06 - lh / 2 }),
    ];
  } },
  { id: 'hook-myth', name: 'Hook: myth or fact?', bg: '#FFFFFF', build(W, H) {
    const u = Math.min(W / 1080, H / 1350), lw = Math.min(W * 0.34, H * 0.08 * 864 / 361), lh = lw * 361 / 864, bw = 330 * u, bh = 96 * u;
    return [
      mkWave('top', { name: 'Gold ribbon', depth: 0.07, tilt: -0.2, curve: 0.085, fill: 'none', thickness: 0.012 }),
      mkShape('rect', { name: 'Label', x: 70 * u, y: H * 0.16, w: bw, h: bh, radius: bh / 2, fill: clone(FILL_PRESETS.gold) }),
      mkText('FABEL OF FEIT?', { x: 70 * u, y: H * 0.16 + 24 * u, w: bw, size: 42 * u, font: 'Montserrat', weight: 800, align: 'center', fill: { type: 'solid', color: BRAND.ink } }),
      mkText('"Van een computerscherm\nwordt je zicht slechter."', { role: 'headline', x: 70 * u, y: H * 0.16 + bh + 50 * u, w: W - 140 * u, size: 104 * u, weight: 800, lineHeight: 1.05, fill: { type: 'solid', color: BRAND.navy } }),
      mkText('Swipe of lees het antwoord in de tekst ↓', { x: 70 * u, y: H * 0.16 + bh + 330 * u, w: W - 140 * u, size: 44 * u, font: 'Barlow', weight: 400, fill: { type: 'solid', color: BRAND.bronze } }),
      mkWave('bottom', { depth: 0.16, tilt: -0.03, curve: 0.045, fill: BRAND.navy }),
      mkImage('__logoWhite', { name: 'Logo', w: lw, h: lh, x: (W - lw) / 2, y: H - H * 0.07 - lh / 2 }),
    ];
  } },
  { id: 'blank', name: 'Blank with logo', build(W, H) {
    const lw = Math.min(W * 0.5, H * 0.5 * 864 / 361), lh = lw * 361 / 864;
    return [mkLogo({ w: lw, h: lh, x: (W - lw) / 2, y: (H - lh) / 2 })];
  } },
];
// Carousel (multi-picture post): one wide page that is cut into slides on export,
// so waves and lines run seamlessly from one slide into the next.
const CAROUSEL_TEMPLATES = [
  { id: 'c-wave', name: 'Photo per slide + flowing wave', build(sw, H, n) {
    const W = sw * n, u = Math.min(sw / 1080, H / 1350), lw = Math.min(sw * 0.5, H * 0.2 * 864 / 361), lh = lw * 361 / 864;
    const els = [];
    for (let i = 0; i < n; i++) els.push(mkImage(null, { name: `Photo slide ${i + 1}`, slot: i, x: i * sw, y: 0, w: sw, h: H }));
    els.push(mkWave('top', { depth: 0.06, tilt: 0, curve: 0.03, segments: n, variation: 0.4, thickness: 0.016 }));
    els.push(mkWave('bottom', { depth: 0.24, tilt: 0, curve: 0.045, segments: n + 1, variation: 0.45, thickness: 0.022 }));
    els.push(mkLogo({ w: lw, h: lh, x: (sw - lw) / 2, y: H - H * 0.115 - lh / 2 }));
    els.push(mkText('Nieuwe collectie', { role: 'headline', x: 60 * u, y: H * 0.06 + 30 * u, w: sw - 120 * u, size: 110 * u, weight: 800, fill: { type: 'solid', color: '#FFFFFF' }, shadow: { on: true, color: '#000000', opacity: 0.45, blur: 24, x: 0, y: 6 } }));
    els.push(mkText('Swipe →', { x: sw - 300 * u, y: H * 0.06 + 160 * u, w: 240 * u, size: 44 * u, font: 'Barlow', weight: 400, align: 'right', fill: { type: 'solid', color: '#FFFFFF' }, shadow: { on: true, color: '#000000', opacity: 0.4, blur: 14, x: 0, y: 3 } }));
    els.push(mkText('Kom langs of maak een afspraak via\nwww.optiekjanssen.nl', { x: (n - 1) * sw + 60 * u, y: H - H * 0.17, w: sw - 120 * u, size: 46 * u, weight: 600, align: 'center', lineHeight: 1.25, fill: { type: 'solid', color: BRAND.navy } }));
    return els;
  } },
  { id: 'c-ribbon', name: 'Framed photos + gold ribbon', build(sw, H, n) {
    const W = sw * n, u = Math.min(sw / 1080, H / 1350), lw = Math.min(sw * 0.42, H * 0.16 * 864 / 361), lh = lw * 361 / 864;
    const els = [];
    els.push(mkWave('bottom', { name: 'Gold ribbon', depth: 0.5, tilt: 0, curve: 0.13, segments: n + 1, variation: 0.35, fill: 'none', thickness: 0.03 }));
    for (let i = 0; i < n; i++) {
      const fw = sw * 0.72, fh = H * 0.6, off = (i % 2 ? 1 : -1) * H * 0.05;
      els.push(mkImage(null, { name: `Photo slide ${i + 1}`, x: i * sw + (sw - fw) / 2, y: (H - fh) / 2 + off + H * 0.04, w: fw, h: fh, mask: 'rounded', radius: 36 * u, shadow: { on: true, color: '#3A2A10', opacity: 0.28, blur: 40, x: 0, y: 14 } }));
    }
    els.push(mkWave('top', { name: 'Gold ribbon (front)', depth: 0.42, tilt: 0.06, curve: -0.1, segments: n, variation: 0.5, fill: 'none', thickness: 0.012 }));
    els.push(mkLogo({ w: lw, h: lh, x: 60 * u, y: H * 0.035 }));
    els.push(mkText('BESTE KLANT,', { x: sw * 0.14, y: H - H * 0.13, w: sw * 0.8, size: 40 * u, font: 'Barlow', weight: 300, fill: { type: 'solid', color: BRAND.gold }, letterSpacing: 1 }));
    els.push(mkText('Ontdek onze nieuwe monturen', { role: 'headline', x: sw * 0.14, y: H - H * 0.13 + 50 * u, w: sw * 0.8, size: 64 * u, weight: 800, fill: { type: 'solid', color: BRAND.navy } }));
    return els;
  } },
  { id: 'c-pano', name: 'One panorama photo + wave', build(sw, H, n) {
    const W = sw * n, u = Math.min(sw / 1080, H / 1350), lw = Math.min(sw * 0.5, H * 0.2 * 864 / 361), lh = lw * 361 / 864;
    return [
      mkImage(null, { name: 'Panorama photo', x: 0, y: 0, w: W, h: H, cover: true }),
      mkWave('top', { depth: 0.06, tilt: 0.04, curve: 0.04, segments: n, variation: 0.3, thickness: 0.016 }),
      mkWave('bottom', { depth: 0.25, tilt: -0.03, curve: 0.055, segments: n + 1, variation: 0.4 }),
      mkLogo({ w: lw, h: lh, x: (sw - lw) / 2, y: H - H * 0.12 - lh / 2 }),
      mkText('Kom langs of maak een afspraak via\nwww.optiekjanssen.nl', { x: (n - 1) * sw + 60 * u, y: H - H * 0.17, w: sw - 120 * u, size: 46 * u, weight: 600, align: 'center', lineHeight: 1.25, fill: { type: 'solid', color: BRAND.navy } }),
    ];
  } },
  // "5 tips": the first slide is the hook, the last slide is the call to action
  { id: 'c-tips', name: 'Tips: hook first, call to action last', build(sw, H, n) {
    const u = Math.min(sw / 1080, H / 1350), lw = Math.min(sw * 0.44, H * 0.16 * 864 / 361), lh = lw * 361 / 864, tips = Math.max(1, n - 2);
    const els = [mkWave('bottom', { name: 'Gold ribbon', depth: 0.1, tilt: 0, curve: 0.04, segments: n, variation: 0.35, fill: 'none', thickness: 0.016 })];
    els.push(mkText(`${tips} TIPS`, { x: 80 * u, y: H * 0.14, w: sw - 160 * u, size: 54 * u, font: 'Barlow', weight: 300, letterSpacing: 3, fill: { type: 'solid', color: BRAND.gold } }));
    els.push(mkText('Zo houd je je ogen\nfit achter een scherm', { role: 'headline', x: 80 * u, y: H * 0.14 + 80 * u, w: sw - 160 * u, size: 128 * u, weight: 800, lineHeight: 1.02, fill: { type: 'solid', color: BRAND.navy } }));
    els.push(mkText('Swipe →', { x: sw - 330 * u, y: H - H * 0.2, w: 250 * u, size: 54 * u, font: 'Barlow', weight: 400, align: 'right', fill: { type: 'solid', color: BRAND.bronze } }));
    const sample = ['Kijk elke 20 minuten 20 seconden in de verte', 'Knipper bewust vaker', 'Zet je scherm op een armlengte', 'Zorg voor licht van opzij, niet van achter je scherm', 'Laat je ogen elke twee jaar meten'];
    for (let i = 0; i < tips; i++) {
      const x = (i + 1) * sw;
      els.push(mkText(String(i + 1), { name: `Tip ${i + 1} number`, x: x + 80 * u, y: H * 0.14, w: 300 * u, size: 260 * u, font: 'Playfair Display', weight: 700, lineHeight: 1, fill: clone(FILL_PRESETS.gold) }));
      els.push(mkText(sample[i % sample.length], { name: `Tip ${i + 1}`, x: x + 80 * u, y: H * 0.14 + 320 * u, w: sw - 160 * u, size: 84 * u, weight: 800, lineHeight: 1.05, fill: { type: 'solid', color: BRAND.navy } }));
      els.push(mkText('Een korte uitleg in één of twee zinnen.', { name: `Tip ${i + 1} text`, x: x + 80 * u, y: H * 0.14 + 560 * u, w: sw - 160 * u, size: 46 * u, font: 'Barlow', weight: 400, lineHeight: 1.3, fill: { type: 'solid', color: BRAND.ink } }));
    }
    const lx = (n - 1) * sw;
    els.push(mkLogo({ w: lw, h: lh, x: lx + (sw - lw) / 2, y: H * 0.22 }));
    els.push(mkText('Twijfel je over je ogen?', { x: lx + 80 * u, y: H * 0.22 + lh + 80 * u, w: sw - 160 * u, size: 90 * u, weight: 800, align: 'center', lineHeight: 1.05, fill: { type: 'solid', color: BRAND.navy } }));
    els.push(mkShape('rect', { name: 'Button', x: lx + sw * 0.15, y: H * 0.22 + lh + 260 * u, w: sw * 0.7, h: 120 * u, radius: 60 * u, fill: { type: 'solid', color: BRAND.navy } }));
    els.push(mkText('Maak een afspraak', { x: lx + sw * 0.15, y: H * 0.22 + lh + 284 * u, w: sw * 0.7, size: 62 * u, weight: 800, align: 'center', fill: { type: 'solid', color: '#FFFFFF' } }));
    els.push(mkText('www.optiekjanssen.nl', { x: lx + 80 * u, y: H * 0.22 + lh + 420 * u, w: sw - 160 * u, size: 46 * u, font: 'Barlow', weight: 400, align: 'center', fill: { type: 'solid', color: BRAND.navy } }));
    return els;
  } },
];
function newCarousel(n, sw, sh, tplId) {
  const t = CAROUSEL_TEMPLATES.find((x) => x.id === tplId) || CAROUSEL_TEMPLATES[0];
  return { id: uid('p'), name: T(`Carousel (${n} slides)`), w: sw * n, h: sh, slices: n, bg: '#FFFFFF', elements: t.build(sw, sh, n) };
}
const slideW = (p) => p.w / (p.slices || 1);

/* ---------- Reel kit ----------
 * A Reel is a video, and this tool doesn't edit video. What it makes are the pictures that go
 * with the video: a cover (the still image people see in your profile grid) and text overlays
 * (a title card for the start and an end card with the logo and "Maak een afspraak").
 * The overlays have a transparent background: everything that isn't text, logo or shape stays
 * see-through, so in Instagram or CapCut you lay the PNG over your own video.
 * All pieces are 1080 × 1920 (9:16), the size of a phone screen. */
const REEL_SAFE = { top: 0.115, bottom: 0.22, right: 0.13 }; // parts of the screen Instagram covers with buttons and the caption
const REEL_TEMPLATES = [
  { id: 'r-cover', reelPart: 'cover', name: 'Reel cover: photo + wave', build(W, H) {
    const u = W / 1080, lw = W * 0.38, lh = lw * 361 / 864;
    return [
      mkImage(null, { name: 'Main photo', x: 0, y: 0, w: W, h: H, cover: true }),
      mkWave('bottom', { depth: 0.26, tilt: -0.03, curve: 0.04 }),
      mkLogo({ w: lw, h: lh, x: (W - lw) / 2, y: H * 0.81 - lh / 2 }),
      mkText('Nieuwe collectie', { role: 'headline', x: 70 * u, y: H * 0.17, w: W - 140 * u, size: 130 * u, weight: 800, align: 'center', lineHeight: 1.02, fill: { type: 'solid', color: '#FFFFFF' }, shadow: { on: true, color: '#000000', opacity: 0.5, blur: 28, x: 0, y: 6 } }),
      mkShape('swoosh', { name: 'Gold swoosh', x: W * 0.28, y: H * 0.17 + 165 * u, w: W * 0.44, h: 60 * u, fill: clone(FILL_PRESETS.gold) }),
    ];
  } },
  { id: 'r-cover-window', reelPart: 'cover', name: 'Reel cover: rounded window', build(W, H) {
    const u = W / 1080, fw = W * 0.72, fh = H * 0.5, x = (W - fw) / 2, y = H * 0.3, b = 10 * u;
    const lw = W * 0.36, lh = lw * 361 / 864;
    return [
      mkText('Nieuwe collectie', { role: 'headline', x: 70 * u, y: H * 0.15, w: W - 140 * u, size: 120 * u, weight: 800, align: 'center', lineHeight: 1.02, fill: { type: 'solid', color: BRAND.navy } }),
      mkShape('rect', { name: 'Gold border', x: x - b, y: y - b, w: fw + 2 * b, h: fh + 2 * b, radius: fw / 2 + b, fill: clone(FILL_PRESETS.gold), locked: true }),
      mkImage(null, { name: 'Main photo', x, y, w: fw, h: fh, mask: 'rounded', radius: fw / 2 }),
      mkLogo({ w: lw, h: lh, x: (W - lw) / 2, y: H * 0.835 - lh / 2 }),
    ];
  } },
  { id: 'r-title', reelPart: 'title', transparent: true, name: 'Title card: big text', build(W, H) {
    const u = W / 1080;
    return [
      mkText('Nieuwe collectie', { role: 'headline', x: 70 * u, y: H * 0.16, w: W - 140 * u, size: 130 * u, weight: 800, align: 'center', lineHeight: 1.02, fill: { type: 'solid', color: '#FFFFFF' }, shadow: { on: true, color: '#000000', opacity: 0.55, blur: 30, x: 0, y: 6 } }),
      mkShape('swoosh', { name: 'Gold swoosh', x: W * 0.28, y: H * 0.16 + 165 * u, w: W * 0.44, h: 60 * u, fill: clone(FILL_PRESETS.gold) }),
    ];
  } },
  { id: 'r-title-band', reelPart: 'title', transparent: true, name: 'Title card: blue band', build(W, H) {
    const u = W / 1080, x = 60 * u, w = W - x - W * REEL_SAFE.right - 20 * u, y = H * 0.55, h = 230 * u;
    return [
      mkShape('rect', { name: 'Blue band', x, y, w, h, radius: 34 * u, fill: { type: 'solid', color: BRAND.navy }, opacity: 0.92, shadow: { on: true, color: '#000000', opacity: 0.25, blur: 30, x: 0, y: 8 } }),
      mkShape('rect', { name: 'Gold line', x: x + 40 * u, y: y + 34 * u, w: 90 * u, h: 8 * u, radius: 4 * u, fill: clone(FILL_PRESETS.gold) }),
      mkText('OPTIEK JANSSEN', { x: x + 150 * u, y: y + 18 * u, w: w - 190 * u, size: 34 * u, font: 'Barlow', weight: 300, letterSpacing: 2, fill: { type: 'solid', color: BRAND.lightGold } }),
      mkText('Zonnebril op sterkte', { role: 'headline', x: x + 40 * u, y: y + 72 * u, w: w - 80 * u, size: 92 * u, weight: 800, lineHeight: 1.02, fill: { type: 'solid', color: '#FFFFFF' } }),
    ];
  } },
  { id: 'r-end', reelPart: 'end', transparent: true, name: 'End card: logo + button', build(W, H) {
    const u = W / 1080, lw = W * 0.62, lh = lw * 361 / 864, bw = W * 0.7, bh = 130 * u, by = H * 0.5;
    const sh = (o) => ({ on: true, color: '#000000', opacity: o, blur: 30, x: 0, y: 6 });
    return [
      mkImage('__logoWhite', { name: 'Logo', w: lw, h: lh, x: (W - lw) / 2, y: H * 0.36 - lh / 2, shadow: sh(0.45) }),
      mkShape('rect', { name: 'Gold button', x: (W - bw) / 2, y: by, w: bw, h: bh, radius: bh / 2, fill: clone(FILL_PRESETS.gold), shadow: sh(0.3) }),
      mkText('Maak een afspraak', { role: 'cta', x: (W - bw) / 2, y: by + 26 * u, w: bw, size: 68 * u, weight: 800, align: 'center', fill: { type: 'solid', color: BRAND.ink } }),
      mkText('www.optiekjanssen.nl', { x: 70 * u, y: by + bh + 40 * u, w: W - 140 * u, size: 50 * u, font: 'Barlow', weight: 400, align: 'center', fill: { type: 'solid', color: '#FFFFFF' }, shadow: sh(0.6) }),
    ];
  } },
  { id: 'r-end-solid', reelPart: 'end', name: 'End card: full screen', build(W, H) {
    const u = W / 1080, lw = W * 0.62, lh = lw * 361 / 864, bw = W * 0.7, bh = 130 * u, by = H * 0.5;
    return [
      mkWave('top', { depth: 0.12, tilt: -0.15, curve: 0.07, fill: BRAND.navy }),
      mkLogo({ w: lw, h: lh, x: (W - lw) / 2, y: H * 0.36 - lh / 2 }),
      mkShape('rect', { name: 'Blue button', x: (W - bw) / 2, y: by, w: bw, h: bh, radius: bh / 2, fill: { type: 'solid', color: BRAND.navy } }),
      mkText('Maak een afspraak', { role: 'cta', x: (W - bw) / 2, y: by + 26 * u, w: bw, size: 68 * u, weight: 800, align: 'center', fill: { type: 'solid', color: '#FFFFFF' } }),
      mkText('www.optiekjanssen.nl', { x: 70 * u, y: by + bh + 40 * u, w: W - 140 * u, size: 50 * u, font: 'Barlow', weight: 400, align: 'center', fill: { type: 'solid', color: BRAND.navy } }),
    ];
  } },
];
const REEL_PARTS = { cover: 'Reel cover', title: 'Reel title card', end: 'Reel end card' };
// The three pieces of a Reel, as pages. headline / cta fill in the texts (from the planner script).
function newReelKit(o = {}) {
  const make = (tplId, part) => {
    const t = REEL_TEMPLATES.find((x) => x.id === tplId);
    const p = { id: uid('p'), name: T(REEL_PARTS[part]), w: 1080, h: 1920, bg: t.bg || '#FFFFFF', reel: part, elements: t.build(1080, 1920) };
    if (t.transparent) p.transparent = true;
    const hl = p.elements.find((e) => e.role === 'headline');
    if (hl && o.headline) { hl.text = o.headline; fitTextToWidth(hl); }
    const cta = p.elements.find((e) => e.role === 'cta');
    if (cta && o.cta) { cta.text = o.cta; fitTextToWidth(cta); }
    return p;
  };
  return [make('r-cover', 'cover'), make('r-title', 'title'), make('r-end', 'end')];
}

// Old template names (removed templates) still work, e.g. in campaigns planned earlier.
const TEMPLATE_ALIAS = { announce: 'question', sale: 'question' };
const findTemplate = (id) => (window.MyTemplates && MyTemplates.find(id)) || TEMPLATES.find((t) => t.id === (TEMPLATE_ALIAS[id] || id)) || REEL_TEMPLATES.find((t) => t.id === id);
function newPage(w, h, tplId) {
  const tpl = findTemplate(tplId);
  if (tpl && tpl.images) Object.assign(images, tpl.images);
  return { id: uid('p'), name: 'Page', w, h, bg: (tpl && tpl.bg) || '#FFFFFF', elements: tpl ? tpl.build(w, h) : [] };
}

/* ============================== Rendering ============================== */
// S = extra scale factor (thumbnails/export at 2x). Shadows are in device pixels, so they get multiplied by S.
function makeFill(ctx, f, w, h, ox = 0, oy = 0) {
  if (!f) return '#000';
  if (f.type === 'solid' || !f.stops) return f.color || '#000';
  let g;
  if (f.type === 'radial') {
    g = ctx.createRadialGradient(ox - w * 0.22, oy - h * 0.28, 0, ox, oy, Math.max(w, h) * 0.62);
  } else {
    const a = (f.angle || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    const len = (Math.abs(w * c) + Math.abs(h * s)) / 2;
    g = ctx.createLinearGradient(ox - c * len, oy - s * len, ox + c * len, oy + s * len);
  }
  for (const [p, col] of f.stops) g.addColorStop(clamp(p, 0, 1), col);
  return g;
}
function applyShadow(ctx, sh, S) {
  if (sh && sh.on) {
    ctx.shadowColor = hexToRgba(sh.color, sh.opacity);
    ctx.shadowBlur = sh.blur * S; ctx.shadowOffsetX = sh.x * S; ctx.shadowOffsetY = sh.y * S;
  }
}
function clearShadow(ctx) { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; }

function fontString(e) { return `${e.italic ? 'italic ' : ''}${e.weight} ${e.size}px "${e.font}"`; }
function layoutText(ctx, e) {
  ctx.font = fontString(e);
  try { ctx.letterSpacing = (e.letterSpacing || 0) + 'px'; } catch (_) { /* older browser */ }
  const txt = e.upper ? (e.text || '').toUpperCase() : (e.text || '');
  const lines = [];
  for (const para of txt.split('\n')) {
    const words = para.split(' ');
    let line = '';
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (line && ctx.measureText(test).width > e.w) { lines.push(line); line = w; } else line = test;
    }
    lines.push(line);
  }
  e.h = Math.max(e.size * 0.6, lines.length * e.size * e.lineHeight);
  return lines;
}
// Shrink the font until every line fits the text box (used when a headline is filled in automatically)
function fitTextToWidth(e) {
  const c = document.createElement('canvas').getContext('2d');
  const longest = () => { c.font = fontString(e); try { c.letterSpacing = (e.letterSpacing || 0) + 'px'; } catch (_) { /* */ }
    return Math.max(...(e.upper ? e.text.toUpperCase() : e.text).split('\n').map((l) => c.measureText(l).width)); };
  for (let i = 0; i < 3; i++) { const w = longest(); if (w <= e.w) break; e.size = Math.floor(e.size * e.w / w * 0.98); }
}
function drawText(ctx, e, S) {
  const lines = layoutText(ctx, e), lh = e.size * e.lineHeight, w = e.w, h = e.h;
  ctx.textBaseline = 'middle';
  ctx.textAlign = e.align;
  const x = e.align === 'left' ? -w / 2 : e.align === 'right' ? w / 2 : 0;
  ctx.fillStyle = makeFill(ctx, e.fill, w, h);
  lines.forEach((ln, i) => {
    const y = -h / 2 + lh * (i + 0.5) + e.size * 0.04;
    if (e.stroke && e.stroke.on && e.stroke.width > 0) {
      applyShadow(ctx, e.shadow, S);
      ctx.lineJoin = 'round'; ctx.strokeStyle = e.stroke.color; ctx.lineWidth = e.stroke.width * 2;
      ctx.strokeText(ln, x, y); clearShadow(ctx);
    } else applyShadow(ctx, e.shadow, S);
    ctx.fillText(ln, x, y);
    clearShadow(ctx);
  });
  try { ctx.letterSpacing = '0px'; } catch (_) { /* */ }
}
function roundRectPath(ctx, x, y, w, h, r) {
  r = clamp(r, 0, Math.min(w, h) / 2);
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function maskPath(ctx, e) {
  const w = e.w, h = e.h; ctx.beginPath();
  if (e.mask === 'circle') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (e.mask === 'rounded') roundRectPath(ctx, -w / 2, -h / 2, w, h, e.radius);
  else ctx.rect(-w / 2, -h / 2, w, h);
}
function drawImageContent(ctx, e, S) {
  const w = e.w, h = e.h, img = getImg(e.imgId);
  ctx.save(); maskPath(ctx, e); ctx.clip();
  if (!img) {
    const g = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    g.addColorStop(0, '#c9d6e6'); g.addColorStop(1, '#8fa6c2');
    ctx.fillStyle = g; ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const fs = Math.max(14, Math.min(w, h) * 0.045);
    ctx.font = `600 ${fs}px "Barlow"`;
    ctx.fillText(T('Drop a photo here'), 0, -fs * 0.7);
    ctx.font = `400 ${fs * 0.7}px "Barlow"`;
    ctx.fillText(T('or select this frame and click "Replace photo"'), 0, fs * 0.5);
  } else {
    const iw = img.naturalWidth, ih = img.naturalHeight;
    const sc = Math.max(w / iw, h / ih) * (e.zoom || 1);
    const dw = iw * sc, dh = ih * sc;
    const dx = -dw / 2 - (e.panX || 0) * (dw - w) / 2, dy = -dh / 2 - (e.panY || 0) * (dh - h) / 2;
    const f = [];
    if (e.brightness !== 100) f.push(`brightness(${e.brightness}%)`);
    if (e.contrast !== 100) f.push(`contrast(${e.contrast}%)`);
    if (e.saturation !== 100) f.push(`saturate(${e.saturation}%)`);
    if (e.blur > 0) f.push(`blur(${e.blur * S}px)`);
    if (f.length) ctx.filter = f.join(' ');
    if (e.flipX) ctx.scale(-1, 1);
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.filter = 'none';
  }
  ctx.restore();
}
function drawImageEl(ctx, e, S) {
  if (e.shadow && e.shadow.on) {
    // Draw the photo onto a scratch canvas first, then stamp it with a shadow so the
    // shadow follows the real shape (also works for cut-out PNGs like product photos).
    const k = S * Math.min(1, 1600 / Math.max(e.w, e.h));
    const oc = document.createElement('canvas');
    oc.width = Math.max(1, Math.ceil(e.w * k)); oc.height = Math.max(1, Math.ceil(e.h * k));
    const o = oc.getContext('2d');
    o.setTransform(k, 0, 0, k, e.w * k / 2, e.h * k / 2);
    drawImageContent(o, e, S);
    applyShadow(ctx, e.shadow, S);
    ctx.drawImage(oc, -e.w / 2, -e.h / 2, e.w, e.h);
    clearShadow(ctx);
  } else drawImageContent(ctx, e, S);
}
function shapePath(ctx, e) {
  const w = e.w, h = e.h; ctx.beginPath();
  switch (e.shape) {
    case 'ellipse': case 'ring': ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case 'rect': roundRectPath(ctx, -w / 2, -h / 2, w, h, e.radius); break;
    case 'swoosh': {
      // A crescent brush stroke: thick in the middle, pointed ends
      const ax = -w / 2, ay = h * 0.3, bx = w / 2, by = -h * 0.3;
      ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo(0, -h * 0.5, bx, by);
      ctx.quadraticCurveTo(0, h * 0.05, ax, ay);
      ctx.closePath(); break;
    }
    case 'burst': {
      const n = Math.max(5, e.points | 0);
      for (let i = 0; i < n * 2; i++) {
        const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? 0.86 : 1;
        const px = Math.cos(a) * w / 2 * rr, py = Math.sin(a) * h / 2 * rr;
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.closePath(); break;
    }
    case 'line': ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); break;
    case 'rays': {
      const n = Math.max(1, e.rays | 0), ox = -w / 2, R = w, amax = Math.atan2(h / 2 * 0.92, w);
      for (let i = 0; i < n; i++) {
        const a = n === 1 ? 0 : -amax + (2 * amax * i) / (n - 1);
        const c = Math.cos(a), s = Math.sin(a);
        ctx.moveTo(ox + c * R * 0.42, s * R * 0.42); ctx.lineTo(ox + c * R * 0.95, s * R * 0.95);
      }
      break;
    }
  }
}
function drawShape(ctx, e, S) {
  shapePath(ctx, e);
  const paint = makeFill(ctx, e.fill, e.w, e.h);
  applyShadow(ctx, e.shadow, S);
  if (e.shape === 'line' || e.shape === 'rays' || e.shape === 'ring') {
    ctx.lineCap = 'round'; ctx.lineWidth = e.lineW; ctx.strokeStyle = paint; ctx.stroke();
  } else {
    ctx.fillStyle = paint; ctx.fill();
    clearShadow(ctx);
    if (e.stroke && e.stroke.on && e.stroke.width > 0) { ctx.lineWidth = e.stroke.width; ctx.strokeStyle = e.stroke.color; ctx.stroke(); }
  }
  clearShadow(ctx);
}

/* --- Waves: the signature curved white band with a golden edge --- */
// Worked out in a local frame: x runs along the edge (0..L), y goes inward from the page edge.
function waveFrame(e, W, H) {
  const vertical = e.side === 'left' || e.side === 'right';
  const L = vertical ? H : W, T = vertical ? W : H;
  let m;
  switch (e.side) {
    case 'bottom': m = [1, 0, 0, -1, 0, H]; break;
    case 'left': m = [0, 1, 1, 0, 0, 0]; break;
    case 'right': m = [0, 1, -1, 0, W, 0]; break;
    default: m = [1, 0, 0, 1, 0, 0];
  }
  return { L, T, m };
}
// The curve is a chain of S-shaped Bezier segments. With 1 segment you get one gentle S;
// with more segments (used for carousels) it keeps flowing smoothly, like one long ribbon.
function waveSegments(e, L, T, off) {
  const n = Math.max(1, Math.round(e.segments || 1));
  const d = e.depth * T, t = e.tilt * T, s = e.curve * T, b = (e.bulge || 0) * T, v = e.variation || 0;
  const base = (u) => d - t / 2 + t * u;
  const amp = (i) => s * (1 + v * Math.sin(i * 2.399 + 0.7));   // optional variation per segment
  const yAt = (u) => base(u) + ((u === 0 || u === 1) ? off * 0.3 : b + off); // ends taper the golden edge
  const segs = [];
  for (let i = 0; i < n; i++) {
    const u0 = i / n, u1 = (i + 1) / n, m = (base(u0) + base(u1)) / 2 + b + off;
    segs.push({ x0: u0 * L, y0: yAt(u0), cx1: (u0 + 1 / (3 * n)) * L, cy1: m + amp(i), cx2: (u1 - 1 / (3 * n)) * L, cy2: m - amp(i + 1), x1: u1 * L, y1: yAt(u1) });
  }
  return segs;
}
function wavePaths(e, W, H) {
  const { L, T } = waveFrame(e, W, H);
  const k = waveSegments(e, L, T, 0), th = (e.thickness || 0) * T, g = waveSegments(e, L, T, th);
  const region = new Path2D();
  region.moveTo(-2, -2); region.lineTo(-2, k[0].y0);
  for (const q of k) region.bezierCurveTo(q.cx1, q.cy1, q.cx2, q.cy2, q.x1, q.y1);
  region.lineTo(L + 2, k[k.length - 1].y1); region.lineTo(L + 2, -2); region.closePath();
  const band = new Path2D();
  band.moveTo(-2, g[0].y0); band.lineTo(g[0].x0, g[0].y0);
  for (const q of g) band.bezierCurveTo(q.cx1, q.cy1, q.cx2, q.cy2, q.x1, q.y1);
  band.lineTo(L + 2, g[g.length - 1].y1); band.lineTo(L + 2, k[k.length - 1].y1);
  for (let i = k.length - 1; i >= 0; i--) { const q = k[i]; band.bezierCurveTo(q.cx2, q.cy2, q.cx1, q.cy1, q.x0, q.y0); }
  band.lineTo(-2, k[0].y0); band.closePath();
  return { region, band, L, T };
}
function applyWaveTransform(ctx, e, W, H) {
  const { L, m } = waveFrame(e, W, H);
  ctx.transform(...m);
  if (e.flip) { ctx.translate(L, 0); ctx.scale(-1, 1); }
}
function drawWave(ctx, e, page, S) {
  ctx.save();
  applyWaveTransform(ctx, e, page.w, page.h);
  const { region, band, L, T } = wavePaths(e, page.w, page.h);
  applyShadow(ctx, e.shadow, S);
  if (e.edge && e.thickness > 0) {
    ctx.fillStyle = makeFill(ctx, e.edgeFill, L, T * 0.3, L / 2, e.depth * T);
    ctx.fill(band);
  }
  clearShadow(ctx);
  if (e.fill && e.fill !== 'none') { ctx.fillStyle = e.fill; ctx.fill(region); }
  ctx.restore();
}

function drawElement(ctx, e, page, S) {
  ctx.save();
  ctx.globalAlpha = e.opacity == null ? 1 : e.opacity;
  if (e.type === 'wave') { drawWave(ctx, e, page, S); ctx.restore(); return; }
  if (e.type === 'text') layoutText(ctx, e);
  ctx.translate(e.x + e.w / 2, e.y + e.h / 2);
  ctx.rotate((e.rot || 0) * Math.PI / 180);
  if (e.type === 'text') drawText(ctx, e, S);
  else if (e.type === 'image') drawImageEl(ctx, e, S);
  else if (e.type === 'shape') drawShape(ctx, e, S);
  ctx.restore();
}
// oy = start row (in output pixels) when only a strip of the page is drawn, for very large exports
function renderPage(ctx, page, S = 1, oy = 0) {
  ctx.save();
  ctx.setTransform(S, 0, 0, S, 0, -oy);
  // A transparent page (Reel overlay) gets no background: the empty parts stay see-through in the PNG
  if (page.transparent) ctx.clearRect(0, 0, page.w, page.h);
  else { ctx.fillStyle = page.bg || '#fff'; ctx.fillRect(0, 0, page.w, page.h); }
  for (const e of page.elements) if (!e.hidden) drawElement(ctx, e, page, S);
  ctx.restore();
}

/* ============================== Main canvas & overlay ============================== */
const cv = $('#cv'), ctx = cv.getContext('2d');
let renderQueued = false;
function requestRender() {
  if (renderQueued) return; renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; draw(); });
}
function viewScale() { return cv.getBoundingClientRect().width / cv.width || 1; }
function draw() {
  const page = cur(); if (!page) return;
  if (cv.width !== page.w || cv.height !== page.h) { cv.width = page.w; cv.height = page.h; applyZoom(); }
  cv.classList.toggle('transparent', !!page.transparent);
  renderPage(ctx, page, 1);
  drawOverlay();
}
function corners(e) {
  const cx = e.x + e.w / 2, cy = e.y + e.h / 2, a = (e.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const R = (lx, ly) => ({ x: cx + lx * c - ly * s, y: cy + lx * s + ly * c });
  return { R, cx, cy, a };
}
function handlesFor(e) {
  const { R } = corners(e), hw = e.w / 2, hh = e.h / 2, vs = viewScale();
  const list = [];
  const pts = e.type === 'text'
    ? [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, 0], [1, 0]]
    : [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]];
  for (const [hx, hy] of pts) list.push({ kind: 'resize', hx, hy, ...R(hx * hw, hy * hh) });
  list.push({ kind: 'rot', ...R(0, -hh - 34 / vs) });
  return list;
}
function drawOverlay() {
  const page = cur(), vs = viewScale(), px = 1 / vs;
  ctx.save();
  if (showSafe) {
    ctx.fillStyle = 'rgba(255,0,80,.12)';
    const top = page.h * 0.13, bot = page.h * 0.18;
    ctx.fillRect(0, 0, page.w, top); ctx.fillRect(0, page.h - bot, page.w, bot);
    ctx.fillStyle = 'rgba(255,0,80,.7)'; ctx.font = `600 ${14 * px}px Barlow`; ctx.textAlign = 'center';
    ctx.fillText(T('App buttons / profile area: keep text out of here'), page.w / 2, top - 10 * px);
    ctx.fillText(T('Caption / reply area: keep text out of here'), page.w / 2, page.h - bot + 22 * px);
  }
  if (page.reel && page.reel !== 'cover' && showReelGuides) {
    // Reel guides: the parts Instagram covers with its buttons and caption while the video plays
    const top = page.h * REEL_SAFE.top, bot = page.h * REEL_SAFE.bottom, rw = page.w * REEL_SAFE.right;
    ctx.fillStyle = 'rgba(255,0,80,.12)';
    ctx.fillRect(0, 0, page.w, top); ctx.fillRect(0, page.h - bot, page.w, bot); ctx.fillRect(page.w - rw, top, rw, page.h - top - bot);
    ctx.fillStyle = 'rgba(255,0,80,.75)'; ctx.font = `600 ${14 * px}px Barlow`; ctx.textAlign = 'center';
    ctx.fillText(T('Instagram covers this part (name, buttons, caption)'), page.w / 2, top - 10 * px);
    ctx.fillText(T('Caption and music: keep text out of here'), page.w / 2, page.h - bot + 22 * px);
  }
  if (page.reel === 'cover' && showReelGuides) {
    // The cover: your profile grid shows only the middle 3:4 part of it
    {
      const gh = page.w * 4 / 3, gy = (page.h - gh) / 2;
      ctx.fillStyle = 'rgba(26,115,232,.10)'; ctx.fillRect(0, 0, page.w, gy); ctx.fillRect(0, gy + gh, page.w, page.h - gy - gh);
      ctx.save(); ctx.strokeStyle = 'rgba(26,115,232,.85)'; ctx.lineWidth = 2 * px; ctx.setLineDash([10 * px, 8 * px]);
      ctx.strokeRect(px, gy, page.w - 2 * px, gh);
      ctx.fillStyle = 'rgba(26,115,232,.9)'; ctx.textAlign = 'left'; ctx.font = `700 ${13 * px}px Barlow`;
      ctx.fillText(T('Profile grid shows only this part (3:4)'), 12 * px, gy + 20 * px);
      ctx.restore();
    }
  }
  if (page.slices > 1) {
    const sw = slideW(page);
    ctx.save(); ctx.strokeStyle = 'rgba(26,115,232,.75)'; ctx.lineWidth = 2 * px; ctx.setLineDash([10 * px, 8 * px]);
    ctx.font = `700 ${12 * px}px Barlow`; ctx.textAlign = 'left';
    for (let i = 0; i < page.slices; i++) {
      if (i) { ctx.beginPath(); ctx.moveTo(i * sw, 0); ctx.lineTo(i * sw, page.h); ctx.stroke(); }
      const label = `${i + 1}`, tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(26,115,232,.8)'; ctx.fillRect(i * sw + sw / 2 - tw / 2 - 7 * px, page.h - 26 * px, tw + 14 * px, 19 * px);
      ctx.fillStyle = '#fff'; ctx.fillText(label, i * sw + sw / 2 - tw / 2, page.h - 12 * px);
    }
    ctx.restore();
  }
  const e = selected();
  if (e && !e.hidden) {
    ctx.strokeStyle = '#1a73e8'; ctx.lineWidth = 1.5 * px;
    if (e.type === 'wave') {
      ctx.save(); applyWaveTransform(ctx, e, page.w, page.h);
      const { region } = wavePaths(e, page.w, page.h);
      ctx.setLineDash([8 * px, 6 * px]); ctx.lineWidth = 2 * px; ctx.stroke(region); ctx.restore();
    } else {
      const { R } = corners(e), hw = e.w / 2, hh = e.h / 2;
      const p = [R(-hw, -hh), R(hw, -hh), R(hw, hh), R(-hw, hh)];
      ctx.beginPath(); p.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath();
      if (panMode && e.type === 'image') { ctx.setLineDash([6 * px, 4 * px]); ctx.strokeStyle = '#f0a020'; ctx.lineWidth = 3 * px; }
      ctx.stroke(); ctx.setLineDash([]);
      if (!e.locked && !panMode) {
        const hs = handlesFor(e), top = R(0, -hh);
        const rot = hs[hs.length - 1];
        ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(rot.x, rot.y); ctx.stroke();
        for (const h of hs) {
          ctx.beginPath();
          if (h.kind === 'rot') ctx.arc(h.x, h.y, 7 * px, 0, Math.PI * 2);
          else ctx.rect(h.x - 5 * px, h.y - 5 * px, 10 * px, 10 * px);
          ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke();
        }
      }
    }
  }
  if (guides.length) {
    ctx.strokeStyle = '#ff2d8a'; ctx.lineWidth = 1 * px; ctx.setLineDash([]);
    for (const g of guides) {
      ctx.beginPath();
      if (g.x != null) { ctx.moveTo(g.x, 0); ctx.lineTo(g.x, page.h); } else { ctx.moveTo(0, g.y); ctx.lineTo(page.w, g.y); }
      ctx.stroke();
    }
  }
  ctx.restore();
}

/* ============================== Zoom ============================== */
function fitZoom() {
  const st = $('#stage'), page = cur(); if (!page) return;
  const zw = (st.clientWidth - 70) / page.w, zh = (st.clientHeight - 70) / page.h;
  zoom = clamp(Math.min(zw, zh), 0.05, 4); applyZoom();
}
function applyZoom() {
  const page = cur(); if (!page) return;
  cv.style.width = page.w * zoom + 'px'; cv.style.height = page.h * zoom + 'px';
  $('#zoomLbl').textContent = Math.round(zoom * 100) + '%';
  $('#sizeLbl').textContent = `${formatName(page)} · ${page.w} × ${page.h} px`;
  requestRender();
}

/* ============================== History (undo/redo) ============================== */
let history = [], future = [];
let lastSnap = null;
function snapshot() { return JSON.stringify({ pages: state.pages, current: state.current }); }
function commit() {
  const s = snapshot();
  if (s === lastSnap) return;
  if (lastSnap) { history.push(lastSnap); state.pristine = false; }
  if (history.length > 100) history.shift();
  future = []; lastSnap = s;
  refreshThumbs(); renderLayers(); renderGuideSoon(); autosave();
}
function restore(s) {
  const o = JSON.parse(s); state.pages = o.pages; state.current = clamp(o.current, 0, o.pages.length - 1);
  lastSnap = s;
  if (!selected()) selId = null;
  panMode = false;
  fitZoomIfSizeChanged(); renderAll(); autosave();
}
function undo() { if (!history.length) return toast('Nothing to undo'); future.push(lastSnap); restore(history.pop()); }
function redo() { if (!future.length) return; history.push(lastSnap); restore(future.pop()); }
let lastSize = '';
function fitZoomIfSizeChanged() { const p = cur(); const k = p.w + 'x' + p.h; if (k !== lastSize) { lastSize = k; cv.width = p.w; cv.height = p.h; fitZoom(); } }

/* ============================== Selection & editing actions ============================== */
function select(id) { selId = id; panMode = false; renderProps(); renderLayers(); requestRender(); }
function addElement(e, { selectIt = true } = {}) {
  cur().elements.push(e);
  if (selectIt) selId = e.id;
  commit(); renderProps(); requestRender();
  return e;
}
function deleteSelected() {
  const e = selected(); if (!e) return;
  cur().elements = cur().elements.filter((x) => x.id !== e.id);
  selId = null; commit(); renderProps(); requestRender();
}
function duplicateSelected() {
  const e = selected(); if (!e) return;
  const c = clone(e); c.id = uid();
  if (c.type !== 'wave') { c.x += 30; c.y += 30; }
  const arr = cur().elements; arr.splice(arr.indexOf(e) + 1, 0, c);
  selId = c.id; commit(); renderProps(); requestRender();
}
function moveLayer(e, dir) {
  const arr = cur().elements, i = arr.indexOf(e);
  let j = dir === 'top' ? arr.length - 1 : dir === 'bottom' ? 0 : i + dir;
  j = clamp(j, 0, arr.length - 1); if (i === j) return;
  arr.splice(i, 1); arr.splice(j, 0, e); commit(); requestRender(); renderLayers();
}
function centerOnPage(e, axis) {
  const p = cur();
  if (axis !== 'y') e.x = (p.w - e.w) / 2;
  if (axis !== 'x') e.y = (p.h - e.h) / 2;
  commit(); requestRender(); syncProps();
}

/* ============================== Photos ============================== */
function readFileAsDataURL(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
}
function loadImage(src) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
}
// Very large photos are scaled down (max 4000 px) to keep the tool fast. PNGs stay PNG (keeps transparency).
const isHeic = (f) => /image\/hei[cf]/i.test(f.type) || /\.(heic|heif)$/i.test(f.name || '');
const isImageFile = (f) => f.type.startsWith('image/') || isHeic(f) || /\.(jpe?g|png|webp|gif)$/i.test(f.name || '');
async function importFile(file) {
  if (!isImageFile(file)) return null;
  if (isHeic(file)) { file = await HEIC.toJpeg(file); if (!file) return null; }
  let src = await readFileAsDataURL(file);
  let im;
  try { im = await loadImage(src); } catch (_) { toast('This image type can\'t be opened (iPhone HEIC? Export it as JPG first).'); return null; }
  const max = 4000;
  if (Math.max(im.naturalWidth, im.naturalHeight) > max) {
    const k = max / Math.max(im.naturalWidth, im.naturalHeight);
    const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    src = file.type === 'image/png' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.92);
    im = await loadImage(src);
  }
  const id = uid('img');
  images[id] = src; imgCache[id] = im;
  renderPhotoLibrary();
  return { id, w: im.naturalWidth, h: im.naturalHeight };
}
function placePhoto(info, target) {
  const page = cur();
  if (target && target.type === 'image') {
    target.imgId = info.id; target.zoom = 1; target.panX = 0; target.panY = 0;
    selId = target.id; commit(); renderProps(); requestRender(); return;
  }
  // New photo: fit it nicely, keeping its proportions
  const sw = slideW(page), k = Math.min(sw * 0.7 / info.w, page.h * 0.7 / info.h);
  const w = info.w * k, h = info.h * k;
  addElement(mkImage(info.id, { x: page.slices > 1 ? (sw - w) / 2 : (page.w - w) / 2, y: (page.h - h) / 2, w, h }));
}
// Choose what an uploaded photo should go into: the selected frame, an empty frame, or a new element
function photoTarget() {
  const s = selected();
  if (s && s.type === 'image' && !s.imgId?.startsWith('__')) return s;
  return cur().elements.find((e) => e.type === 'image' && !e.imgId) || null;
}
async function handleFiles(files, target) {
  let t = target === undefined ? photoTarget() : target;
  for (const f of files) {
    const info = await importFile(f);
    if (!info) continue;
    placePhoto(info, t);
    t = target === undefined || target ? cur().elements.find((e) => e.type === 'image' && !e.imgId) || null : null;
  }
}

/* ============================== Pointer interaction ============================== */
function toCanvas(ev) {
  const r = cv.getBoundingClientRect();
  return { x: (ev.clientX - r.left) * (cv.width / r.width), y: (ev.clientY - r.top) * (cv.height / r.height) };
}
function local(e, p) {
  const { cx, cy, a } = corners(e), dx = p.x - cx, dy = p.y - cy, c = Math.cos(-a), s = Math.sin(-a);
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}
function hitEl(e, p) {
  if (e.type === 'wave') {
    const page = cur(); ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    applyWaveTransform(ctx, e, page.w, page.h);
    const { region, band } = wavePaths(e, page.w, page.h);
    let hit = ctx.isPointInPath(band, p.x, p.y);
    if (!hit && e.fill !== 'none') hit = ctx.isPointInPath(region, p.x, p.y);
    if (!hit && e.fill === 'none') { ctx.lineWidth = 16 / viewScale(); hit = ctx.isPointInStroke(band, p.x, p.y); }
    ctx.restore(); return hit;
  }
  const l = local(e, p), tol = 4 / viewScale();
  return Math.abs(l.x) <= e.w / 2 + tol && Math.abs(l.y) <= e.h / 2 + tol;
}
function hitTest(p) {
  const els = cur().elements;
  for (let i = els.length - 1; i >= 0; i--) { const e = els[i]; if (!e.hidden && !e.locked && hitEl(e, p)) return e; }
  return null;
}
function hitHandle(e, p) {
  const r = 9 / viewScale();
  for (const h of handlesFor(e)) if (Math.hypot(h.x - p.x, h.y - p.y) <= r) return h;
  return null;
}
let drag = null;
cv.addEventListener('pointerdown', (ev) => {
  const p = toCanvas(ev), sel = selected();
  cv.setPointerCapture(ev.pointerId);
  if (sel && sel.type !== 'wave' && !sel.locked && !panMode) {
    const h = hitHandle(sel, p);
    if (h) { drag = { mode: h.kind === 'rot' ? 'rotate' : 'resize', h, start: p, orig: clone(sel), moved: false }; return; }
  }
  if (panMode && sel && sel.type === 'image' && hitEl(sel, p)) { drag = { mode: 'pan', start: p, orig: clone(sel), moved: false }; return; }
  const hit = hitTest(p);
  if (!hit) { if (selId) select(null); return; }
  if (hit.id !== selId) select(hit.id);
  drag = { mode: hit.type === 'wave' ? 'wave' : 'move', start: p, orig: clone(hit), moved: false };
});
cv.addEventListener('pointermove', (ev) => {
  const p = toCanvas(ev);
  if (!drag) {
    const s = selected();
    let cur_ = 'default';
    if (s && !panMode && s.type !== 'wave' && hitHandle(s, p)) cur_ = hitHandle(s, p).kind === 'rot' ? 'grab' : 'nwse-resize';
    else if (panMode && s && hitEl(s, p)) cur_ = 'grab';
    else if (hitTest(p)) cur_ = 'move';
    cv.style.cursor = cur_; return;
  }
  const e = selected(); if (!e) return;
  const dx = p.x - drag.start.x, dy = p.y - drag.start.y, o = drag.orig, page = cur();
  drag.moved = true;
  if (drag.mode === 'move') {
    let nx = o.x + dx, ny = o.y + dy;
    if (!ev.altKey) ({ nx, ny } = snapMove(e, nx, ny));
    e.x = nx; e.y = ny;
  } else if (drag.mode === 'wave') {
    const d = { bottom: -dy / page.h, top: dy / page.h, left: dx / page.w, right: -dx / page.w }[e.side];
    e.depth = clamp(o.depth + d, -0.2, 1.1);
  } else if (drag.mode === 'pan') {
    const img = getImg(e.imgId); if (!img) return;
    const sc = Math.max(e.w / img.naturalWidth, e.h / img.naturalHeight) * e.zoom;
    const ox = img.naturalWidth * sc - e.w, oy = img.naturalHeight * sc - e.h;
    const l = rotVec(dx, dy, -(e.rot || 0));
    if (ox > 0.5) e.panX = clamp(o.panX - (e.flipX ? -1 : 1) * l.x / (ox / 2), -1, 1);
    if (oy > 0.5) e.panY = clamp(o.panY - l.y / (oy / 2), -1, 1);
  } else if (drag.mode === 'rotate') {
    const { cx, cy } = corners(o);
    let ang = Math.atan2(p.y - cy, p.x - cx) * 180 / Math.PI + 90;
    if (ev.shiftKey) ang = Math.round(ang / 15) * 15;
    else for (const s of [0, 90, 180, -90, 270, -180]) if (Math.abs(ang - s) < 3) ang = s;
    e.rot = Math.round(((ang + 540) % 360 - 180) * 10) / 10;
  } else if (drag.mode === 'resize') {
    resizeFrom(e, o, drag.h, p, ev.shiftKey);
  }
  requestRender(); syncProps();
});
function endDrag() {
  if (drag && drag.moved) commit();
  drag = null; guides = []; requestRender();
}
cv.addEventListener('pointerup', endDrag);
cv.addEventListener('pointercancel', endDrag);
cv.addEventListener('dblclick', (ev) => {
  const e = selected(); if (!e) return;
  if (e.type === 'text') { const ta = $('#propText'); if (ta) { ta.focus(); ta.select(); } }
  if (e.type === 'image' && !e.imgId?.startsWith('__')) {
    if (!e.imgId) { pickPhotoFor(e); return; }
    panMode = !panMode; renderProps(); requestRender();
    if (panMode) toast('Drag to move the photo inside its frame, scroll to zoom. Esc when done.');
  }
});
cv.addEventListener('wheel', (ev) => {
  const e = selected();
  if (panMode && e && e.type === 'image') {
    ev.preventDefault(); e.zoom = clamp(e.zoom * (ev.deltaY < 0 ? 1.06 : 1 / 1.06), 1, 6);
    requestRender(); syncProps(); commitSoon();
  } else if (ev.ctrlKey) {
    ev.preventDefault(); zoom = clamp(zoom * (ev.deltaY < 0 ? 1.1 : 1 / 1.1), 0.05, 4); applyZoom();
  }
}, { passive: false });
const commitSoon = debounce(commit, 400);
function rotVec(x, y, deg) { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return { x: x * c - y * s, y: x * s + y * c }; }
function resizeFrom(e, o, h, p, shift) {
  const a = o.rot || 0;
  const ocx = o.x + o.w / 2, ocy = o.y + o.h / 2;
  const anc = rotVec(-h.hx * o.w / 2, -h.hy * o.h / 2, a);
  const ax = ocx + anc.x, ay = ocy + anc.y;
  const d = rotVec(p.x - ax, p.y - ay, -a);
  let nw = h.hx ? Math.max(8, h.hx * d.x) : o.w;
  let nh = h.hy ? Math.max(8, h.hy * d.y) : o.h;
  const keepRatio = (h.hx && h.hy) && (e.type === 'image' || e.type === 'text' || shift);
  if (keepRatio) { const s = Math.max(nw / o.w, nh / o.h); nw = o.w * s; nh = o.h * s; }
  if (e.type === 'text') {
    if (h.hx && h.hy) e.size = Math.max(4, o.size * nw / o.w);
    e.w = nw; layoutText(ctx, e); nh = e.h;
  } else { e.w = nw; e.h = nh; }
  const c = rotVec(h.hx * nw / 2, h.hy * nh / 2, a);
  e.x = ax + c.x - nw / 2; e.y = ay + c.y - nh / 2;
}
function snapMove(e, nx, ny) {
  const page = cur(), th = 7 / viewScale();
  guides = [];
  const xs = [0, page.w / 2, page.w], ys = [0, page.h / 2, page.h];
  if (page.slices > 1) { const sw = slideW(page); for (let i = 0; i < page.slices; i++) xs.push(i * sw, i * sw + sw / 2); }
  for (const o of page.elements) {
    if (o === e || o.hidden || o.type === 'wave') continue;
    if (o.w >= page.w * 0.98 && o.h >= page.h * 0.98) continue;
    xs.push(o.x, o.x + o.w / 2, o.x + o.w); ys.push(o.y, o.y + o.h / 2, o.y + o.h);
  }
  const tryAxis = (pos, size, targets, key) => {
    let best = null;
    for (const off of [0, size / 2, size]) for (const t of targets) {
      const dd = t - (pos + off);
      if (Math.abs(dd) < th && (!best || Math.abs(dd) < Math.abs(best.d))) best = { d: dd, t };
    }
    if (best) { guides.push({ [key]: best.t }); return pos + best.d; }
    return pos;
  };
  if (!(e.rot % 360)) { nx = tryAxis(nx, e.w, xs, 'x'); ny = tryAxis(ny, e.h, ys, 'y'); }
  return { nx, ny };
}

/* ============================== Keyboard, paste, drag & drop ============================== */
let clipboard = null;
document.addEventListener('keydown', (ev) => {
  const tag = (ev.target.tagName || '').toLowerCase();
  const typing = tag === 'textarea' || tag === 'select' || (tag === 'input' && !['checkbox', 'range', 'color', 'button'].includes(ev.target.type));
  const mod = ev.ctrlKey || ev.metaKey;
  if (mod && ev.key.toLowerCase() === 'z' && !typing) { ev.preventDefault(); ev.shiftKey ? redo() : undo(); return; }
  if (mod && ev.key.toLowerCase() === 'y' && !typing) { ev.preventDefault(); redo(); return; }
  if (mod && ev.key.toLowerCase() === 's') { ev.preventDefault(); saveProject(); return; }
  if (typing) return;
  const e = selected();
  if (ev.key === 'Escape') { if (panMode) { panMode = false; renderProps(); requestRender(); } else select(null); return; }
  if (!e) return;
  if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); deleteSelected(); }
  else if (mod && ev.key.toLowerCase() === 'd') { ev.preventDefault(); duplicateSelected(); }
  else if (mod && ev.key.toLowerCase() === 'c') { clipboard = clone(e); toast('Copied, paste on any page with Ctrl+V'); }
  else if (ev.key.startsWith('Arrow') && e.type !== 'wave') {
    ev.preventDefault(); const st = ev.shiftKey ? 10 : 1;
    if (ev.key === 'ArrowLeft') e.x -= st; if (ev.key === 'ArrowRight') e.x += st;
    if (ev.key === 'ArrowUp') e.y -= st; if (ev.key === 'ArrowDown') e.y += st;
    requestRender(); syncProps(); commitSoon();
  } else if (ev.key === ']') moveLayer(e, 1);
  else if (ev.key === '[') moveLayer(e, -1);
});
document.addEventListener('paste', async (ev) => {
  const tag = (ev.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea') return;
  const files = [...(ev.clipboardData?.files || [])].filter(isImageFile);
  if (files.length) { ev.preventDefault(); await handleFiles(files); return; }
  if (clipboard) { const c = clone(clipboard); c.id = uid(); if (c.type !== 'wave') { c.x += 20; c.y += 20; } addElement(c); clipboard = clone(c); }
});
const stage = $('#stage');
stage.addEventListener('dragover', (ev) => { ev.preventDefault(); stage.classList.add('dragover'); });
stage.addEventListener('dragleave', () => stage.classList.remove('dragover'));
stage.addEventListener('drop', async (ev) => {
  ev.preventDefault(); stage.classList.remove('dragover');
  const files = [...ev.dataTransfer.files].filter(isImageFile);
  const libId = ev.dataTransfer.getData('text/oj-image');
  // Dropped on a photo frame? Replace that photo.
  const p = toCanvas(ev);
  const els = cur().elements; let target = null;
  for (let i = els.length - 1; i >= 0; i--) { const e = els[i]; if (!e.hidden && e.type === 'image' && !e.imgId?.startsWith('__') && hitEl(e, p)) { target = e; break; } }
  if (libId) { const im = getImg(libId) || await loadImage(imgSrc(libId)); placePhoto({ id: libId, w: im.naturalWidth, h: im.naturalHeight }, target); return; }
  if (files.length) await handleFiles(files, target);
});

/* ============================== Pages / formats ============================== */
function switchPage(i) { state.current = i; selId = null; panMode = false; fitZoomIfSizeChanged(); renderAll(); commit(); }
// Adapt a design to another size: things that filled the page keep filling it,
// everything else keeps its relative position and is scaled to fit.
function adaptElements(elements, ow, oh, nw, nh, slices = 1) {
  const sx = nw / ow, sy = nh / oh, s = Math.min(sx, sy);
  return elements.map((o) => {
    const e = clone(o); e.id = uid();
    if (e.type === 'wave') return e;
    if (e.slot != null && slices > 1) { const sw = nw / slices; e.x = e.slot * sw; e.y = 0; e.w = sw; e.h = nh; return e; }
    const full = e.type === 'image' && (e.cover || (e.w >= ow * 0.97 && e.h >= oh * 0.97));
    if (full) { e.x = 0; e.y = 0; e.w = nw; e.h = nh; return e; }
    const cx = (e.x + e.w / 2) * sx, cy = (e.y + e.h / 2) * sy;
    e.w *= s; e.h *= s;
    if (e.type === 'text') e.size *= s;
    if (e.type === 'shape') { e.lineW *= s; e.radius *= s; if (e.stroke) e.stroke.width *= s; }
    if (e.type === 'image') e.radius *= s;
    if (e.shadow) { e.shadow.blur *= s; e.shadow.x *= s; e.shadow.y *= s; }
    e.x = cx - e.w / 2; e.y = cy - e.h / 2;
    return e;
  });
}
function resizeCurrentPage(w, h, printScale) {
  const p = cur(); w = Math.round(w); h = Math.round(h);
  if (w < 50 || h < 50 || w > 25000 || h > MAX_SIDE || w * h > MAX_AREA) return toast("That size is too large or too small");
  p.elements = adaptElements(p.elements, p.w, p.h, w, h, p.slices || 1); p.w = w; p.h = h;
  if (printScale > 1) p.printScale = printScale; else delete p.printScale;
  selId = null; fitZoomIfSizeChanged(); commit(); renderAll();
  toast(`Page is now ${w} × ${h} px`); renderFormats();
}
function addPageAsFormat(w, h, name, printScale) {
  const p = cur();
  if (w < 50 || h < 50 || w > 25000 || h > MAX_SIDE || w * h > MAX_AREA) return toast("That size is too large or too small");
  const np = { id: uid('p'), name: name || p.name, w: Math.round(w), h: Math.round(h), bg: p.bg, transparent: p.transparent || undefined, theme: p.theme || undefined, slices: p.slices, campaignId: p.campaignId, elements: adaptElements(p.elements, p.w, p.h, w, h, p.slices || 1) };
  if (printScale > 1) np.printScale = printScale;
  state.pages.splice(state.current + 1, 0, np); state.current++;
  selId = null; fitZoomIfSizeChanged(); commit(); renderAll();
  toast('Added a copy in the new format. Check the text positions!');
}

/* ============================== Export ============================== */
function pageBlob(page, scale, type) {
  return new Promise((res) => {
    const c = document.createElement('canvas');
    c.width = Math.round(page.w * scale); c.height = Math.round(page.h * scale);
    renderPage(c.getContext('2d'), page, scale);
    c.toBlob(res, type === 'jpeg' ? 'image/jpeg' : 'image/png', 0.93);
  });
}
function safeName(s) { return (s || 'design').replace(/[^\w\-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, ''); }
/* Very large print files (e.g. a banner at 300 dpi, 10000 × 20000 px) don't fit in one browser canvas.
 * So the page is drawn in horizontal strips, and the strips are packed into one PNG file step by step:
 * a PNG is just rows of pixels, squeezed with the same compression as a zip file. The file also says
 * "300 dpi" inside, so the printer gets the right size. */
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(parts) { let c = 0xFFFFFFFF; for (const b of parts) for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function pngChunk(type, data) {
  const head = new Uint8Array(8), tail = new Uint8Array(4), tb = new TextEncoder().encode(type);
  new DataView(head.buffer).setUint32(0, data.length); head.set(tb, 4);
  new DataView(tail.buffer).setUint32(0, crc32([tb, data]));
  return [head, data, tail];
}
async function bigPngBlob(page, scale, dpi, onProgress) {
  const W = Math.round(page.w * scale), H = Math.round(page.h * scale);
  const rows = Math.max(16, Math.floor(16e6 / W)); // about 16 million pixels per strip
  const cs = new CompressionStream('deflate'), writer = cs.writable.getWriter();
  const out = []; const reading = (async () => { const r = cs.readable.getReader(); for (;;) { const { done, value } = await r.read(); if (done) break; out.push(value); } })();
  const c = document.createElement('canvas'); c.width = W; c.height = rows;
  const x = c.getContext('2d', { willReadFrequently: true });
  for (let y0 = 0; y0 < H; y0 += rows) {
    const n = Math.min(rows, H - y0);
    x.clearRect(0, 0, W, rows);
    renderPage(x, page, scale, y0);
    const px = x.getImageData(0, 0, W, n).data, buf = new Uint8Array(n * (W * 3 + 1));
    for (let r = 0, o = 0, i = 0; r < n; r++) { buf[o++] = 0; for (let k = 0; k < W; k++, i += 4) { buf[o++] = px[i]; buf[o++] = px[i + 1]; buf[o++] = px[i + 2]; } }
    await writer.write(buf);
    onProgress && onProgress(Math.min(1, (y0 + n) / H));
    await new Promise((r) => setTimeout(r)); // let the screen update
  }
  await writer.close(); await reading;
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
  dv.setUint32(0, W); dv.setUint32(4, H); ihdr[8] = 8; ihdr[9] = 2; // 8 bit, RGB
  const phys = new Uint8Array(9), pv = new DataView(phys.buffer), ppm = Math.round(dpi / 0.0254);
  pv.setUint32(0, ppm); pv.setUint32(4, ppm); phys[8] = 1;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), ...pngChunk('IHDR', ihdr), ...pngChunk('pHYs', phys)];
  // the compressed data is split into IDAT chunks of up to 4 MB
  let pend = [], size = 0;
  const flush = () => { if (!size) return; const d = new Uint8Array(size); let o = 0; for (const p of pend) { d.set(p, o); o += p.length; } parts.push(...pngChunk('IDAT', d)); pend = []; size = 0; };
  for (const b of out) { pend.push(b); size += b.length; if (size >= 4 << 20) flush(); }
  flush(); parts.push(...pngChunk('IEND', new Uint8Array(0)));
  return new Blob(parts, { type: 'image/png' });
}
// The scale an export really uses: print pages edited at a lower dpi are exported at full 300 dpi
function exportScale(p, want) {
  if (p.printScale > 1) return p.printScale * Math.min(want, 1);
  return Math.min(want, Math.sqrt(MAX_AREA * 1.2 / (p.w * p.h)));
}
const fitsOneCanvas = (p, scale) => p.w * scale * p.h * scale <= MAX_AREA * 1.2 && Math.max(p.w, p.h) * scale <= 16384;
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function exportPages(pages) {
  const type = $('#expType').value, want = parseFloat($('#expScale').value);
  const ext = type === 'jpeg' ? 'jpg' : 'png';
  let count = 0;
  for (const [i, p] of pages.entries()) {
    const scale = exportScale(p, want);
    if (p.transparent && p.reel && !(p.slices > 1) && fitsOneCanvas(p, scale)) {
      // Reel overlay: always PNG, because JPG can't be see-through
      const idx = state.pages.indexOf(p) + 1, blob = await pageBlob(p, scale, 'png');
      download(blob, `${safeName(state.name)}_${idx}_${safeName(p.name)}_${Math.round(p.w * scale)}x${Math.round(p.h * scale)}_transparent.png`); count++;
      if (i < pages.length - 1) await new Promise((r) => setTimeout(r, 500));
      continue;
    }
    const idx = state.pages.indexOf(p) + 1, base = `${safeName(state.name)}_${idx}_${safeName(p.name)}`;
    if (p.slices > 1) {
      // Draw the whole carousel once, then cut it into separate slide images
      const full = document.createElement('canvas');
      full.width = Math.round(p.w * scale); full.height = Math.round(p.h * scale);
      renderPage(full.getContext('2d'), p, scale);
      const sw = full.width / p.slices;
      for (let k = 0; k < p.slices; k++) {
        const c = document.createElement('canvas'); c.width = Math.round(sw); c.height = full.height;
        c.getContext('2d').drawImage(full, Math.round(k * sw), 0, c.width, c.height, 0, 0, c.width, c.height);
        const blob = await new Promise((r) => c.toBlob(r, type === 'jpeg' ? 'image/jpeg' : 'image/png', 0.93));
        download(blob, `${base}_slide${String(k + 1).padStart(2, '0')}_${c.width}x${c.height}.${ext}`); count++;
        await new Promise((r) => setTimeout(r, 400));
      }
    } else if (!fitsOneCanvas(p, scale)) {
      const W = Math.round(p.w * scale), H = Math.round(p.h * scale);
      toast(T(`Making the print file (${W} × ${H} px). This can take a minute…`));
      const blob = await bigPngBlob(p, scale, 300, (f) => toast(`Making the print file… ${Math.round(f * 100)}%`));
      download(blob, `${base}_${W}x${H}_300dpi.png`); count++;
    } else {
      const blob = await pageBlob(p, scale, type);
      download(blob, `${base}_${Math.round(p.w * scale)}x${Math.round(p.h * scale)}.${ext}`); count++;
    }
    if (i < pages.length - 1) await new Promise((r) => setTimeout(r, 500));
  }
  if ($('#expCaption')?.checked && window.Captions) {
    for (const [i, p] of pages.entries()) {
      const txt = Captions.fullText(p); if (!txt) continue;
      download(new Blob([txt], { type: 'text/plain;charset=utf-8' }), `${safeName(state.name)}_${state.pages.indexOf(p) + 1}_${safeName(p.name)}_caption.txt`);
      if (i < pages.length - 1) await new Promise((r) => setTimeout(r, 300));
    }
  }
  for (const p of pages) p.exported = true;
  commit(); renderGuide();
  toast(count > 1 ? `Exported ${count} images to your Downloads folder` : 'Exported to your Downloads folder');
}

/* ============================== Save / open / autosave ============================== */
function usedImageIds() {
  const ids = new Set(Object.keys(images));
  return [...ids];
}
function projectData(forFile = true) {
  const imgs = {}; for (const id of usedImageIds()) imgs[id] = images[id];
  return { app: 'oj-campaign-maker', version: 2, id: state.id, name: state.name, pages: state.pages, current: state.current, images: imgs, plan: forFile && window.Planner ? Planner.all() : undefined };
}
function saveProject() {
  const blob = new Blob([JSON.stringify(projectData())], { type: 'application/json' });
  download(blob, safeName(state.name) + '.ojcampaign');
  $('#settingsMenu')?.classList.add('hidden');
  toast('Saved to your Downloads folder. Open it later with "Open…"');
}
function loadProject(o) {
  if (!o || !o.pages || !o.pages.length) throw new Error('Not a campaign file');
  if (o.plan && window.Planner) Planner.merge(o.plan);
  images = o.images || {};
  for (const k in imgCache) if (!BUILTIN_IMAGES[k]) delete imgCache[k];
  state = { id: o.id || uid('j'), name: o.name || 'Campaign', pages: o.pages, current: clamp(o.current || 0, 0, o.pages.length - 1), pristine: !!o.pristine };
  $('#projName').value = state.name;
  history = []; future = []; lastSnap = null; selId = null; panMode = false; lastSize = '';
  fitZoomIfSizeChanged(); commit(); renderAll(); renderPhotoLibrary();
  DB.set('lastProject', state.id).catch(() => {});
}
// Autosave in the browser's own storage (IndexedDB), so a closed tab doesn't lose work.
const DB = {
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('oj-campaign-maker', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  },
  async get(k) { const db = await this.open(); return new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); },
  async set(k, v) { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); },
  async del(k) { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').delete(k); t.oncomplete = res; t.onerror = () => rej(t.error); }); },
};
// Every change is saved (a moment later) into this campaign's own slot in the browser database.
const autosaveNow = debounce(() => { Projects.saveCurrent(); }, 800);
function autosave() { Projects.dirty = true; autosaveNow(); }
// When a photo finishes loading, the stored preview pictures need refreshing
const thumbsDirty = debounce(() => autosave(), 1500);


/* ============================== Projects (several campaigns in the browser) ==============================
 * Every campaign is stored separately in the browser's database (IndexedDB) under "proj:<id>".
 * A small index ("projects") keeps the name, date and a tiny preview picture of every page,
 * so the start screen and the planner can show previews without opening every campaign.
 */
const Projects = {
  index: [],
  async load() {
    try { const s = await DB.get('projects'); this.index = s ? JSON.parse(s) : []; } catch (_) { this.index = []; }
  },
  entry(id) { return this.index.find((p) => p.id === id); },
  sorted() { return [...this.index].sort((a, b) => b.updated - a.updated); },
  // A small JPEG preview of a page (first slide for carousels)
  thumb(p) {
    const sw = slideW(p), k = 220 / Math.max(sw, p.h);
    const full = document.createElement('canvas'); full.width = Math.max(1, Math.round(p.w * k)); full.height = Math.max(1, Math.round(p.h * k));
    renderPage(full.getContext('2d'), p, k);
    if (p.transparent) { const b = document.createElement('canvas'); b.width = full.width; b.height = full.height; const x = b.getContext('2d'); x.fillStyle = '#4a5160'; x.fillRect(0, 0, b.width, b.height); x.drawImage(full, 0, 0); return b.toDataURL('image/jpeg', 0.78); }
    if (!(p.slices > 1)) return full.toDataURL('image/jpeg', 0.78);
    const c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = full.height;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(full, 0, 0);
    return c.toDataURL('image/jpeg', 0.78);
  },
  imagesReady(p) { return p.elements.every((e) => e.type !== 'image' || !e.imgId || getImg(e.imgId)); },
  saving: null,
  async saveCurrent() {
    if (!state.id) return;
    // A blank campaign that was opened automatically is only stored once you change something.
    if (state.pristine && !this.entry(state.id)) return;
    this.dirty = false;
    const data = projectData(false); data.updated = Date.now();
    const old = this.entry(state.id), oldThumbs = {};
    for (const p of old?.pages || []) oldThumbs[p.id] = p.thumb;
    const pages = state.pages.map((p) => ({
      id: p.id, name: p.name, w: p.w, h: p.h, slices: p.slices || 1, postDate: p.postDate || null, status: p.status || 'todo', campaignId: p.campaignId || null, reel: p.reel || null, theme: p.theme || null,
      thumb: this.imagesReady(p) || !oldThumbs[p.id] ? this.thumb(p) : oldThumbs[p.id],
    }));
    const e = { id: state.id, name: state.name, updated: data.updated, pages };
    if (old) Object.assign(old, e); else this.index.push(e);
    try {
      await DB.set('proj:' + state.id, JSON.stringify(data));
      await DB.set('projects', JSON.stringify(this.index));
      await DB.set('lastProject', state.id);
      const t = new Date(), hh = String(t.getHours()).padStart(2, '0'), mm = String(t.getMinutes()).padStart(2, '0');
      const s = $('#saveState'); if (s) s.textContent = T(window.Shared && Shared.connected() ? `Saved in shared folder at ${hh}:${mm}` : `Saved at ${hh}:${mm}`);
      if (window.Shared) Shared.soon();
    } catch (_) {
      const s = $('#saveState'); if (s) s.textContent = T('Not saved: browser storage is off');
    }
    if (window.Planner) Planner.updateBadge();
  },
  async open(id) {
    if (state.id === id) return true;
    await this.saveCurrent();
    const s = await DB.get('proj:' + id);
    if (!s) { toast('This campaign could not be found'); return false; }
    loadProject(JSON.parse(s));
    return true;
  },
  async remove(id) {
    this.index = this.index.filter((p) => p.id !== id);
    if (window.Shared) Shared.removed(id);
    await DB.del('proj:' + id).catch(() => {});
    await DB.set('projects', JSON.stringify(this.index)).catch(() => {});
  },
  // Change the planned date of a page in any campaign (also campaigns that are not open)
  async setPageDate(projId, pageId, date) {
    if (projId === state.id) {
      const p = state.pages.find((x) => x.id === pageId); if (p) { p.postDate = date; if (!p.status) p.status = 'todo'; }
      commit(); renderPages(); if (!selected()) renderProps();
      await this.saveCurrent(); return;
    }
    const s = await DB.get('proj:' + projId); if (!s) return;
    const o = JSON.parse(s); const p = o.pages.find((x) => x.id === pageId); if (!p) return;
    p.postDate = date; if (!p.status) p.status = 'todo';
    await DB.set('proj:' + projId, JSON.stringify(o));
    const ent = this.entry(projId); const pe = ent?.pages.find((x) => x.id === pageId);
    if (pe) { pe.postDate = date; pe.status = p.status; }
    if (ent) { ent.updated = o.updated = Date.now(); await DB.set('proj:' + projId, JSON.stringify(o)); }
    await DB.set('projects', JSON.stringify(this.index));
    if (window.Shared) Shared.soon();
    if (window.Planner) Planner.updateBadge();
  },
  // All pages that have a planned date, from every campaign
  posts() {
    const out = [];
    for (const pr of this.index) for (const p of pr.pages) if (p.postDate) out.push({ proj: pr, page: p });
    return out.sort((a, b) => (a.page.postDate < b.page.postDate ? -1 : 1));
  },
  undated() {
    const out = [];
    for (const pr of this.sorted()) for (const p of pr.pages) if (!p.postDate) out.push({ proj: pr, page: p });
    return out;
  },
};
async function openPage(projId, pageId) {
  const ok = await Projects.open(projId); if (!ok) return;
  const i = state.pages.findIndex((p) => p.id === pageId);
  if (i >= 0 && i !== state.current) switchPage(i);
  showView('design');
}

/* ============================== Icons ============================== */
const ICONS = {
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A10.8 10.8 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.6 6.6A17 17 0 0 0 2 12s4 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  unlock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
  up: '<path d="m6 15 6-6 6 6"/>', down: '<path d="m6 9 6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="m5 12 5 5 9-10"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>',
  text: '<path d="M5 6V4h14v2"/><path d="M12 4v16"/><path d="M9 20h6"/>',
  photo: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  shape: '<circle cx="12" cy="12" r="8"/>', wave: '<path d="M3 14c4-5 8 3 18-4"/><path d="M3 19c4-5 8 3 18-4"/>',
  logo: '<circle cx="9" cy="12" r="6"/><circle cx="15" cy="12" r="6"/>', page: '<rect x="5" y="3" width="14" height="18" rx="2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
};
function icon(n, size = 18) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true');
  s.style.width = s.style.height = size + 'px'; s.innerHTML = ICONS[n] || ''; return s;
}
// Mark a control (or a list of controls) as "Pro only": hidden in Simple mode
function P(n) { (Array.isArray(n) ? n : [n]).forEach((x) => x && x.classList && x.classList.add('pro-only')); return n; }
/* "More options" fold-out. In simple mode its contents stay folded away behind one button, so the
 * panel only shows the basics. In "All options" (Pro) mode the button is hidden and everything is
 * simply shown. Which fold-outs are open is remembered by name while the tool is open, because the
 * panel is rebuilt every time you click something. */
const openMores = new Set();
function moreBox(key, label, ...kids) {
  const box = el('div', { class: 'more' + (openMores.has(key) ? ' open' : '') });
  const btn = el('button', { class: 'more-toggle', type: 'button', 'aria-expanded': String(openMores.has(key)) },
    el('span', { class: 'chev', 'aria-hidden': 'true' }, '›'), el('span', {}, label));
  btn.addEventListener('click', () => {
    const on = box.classList.toggle('open'); btn.setAttribute('aria-expanded', String(on));
    if (on) openMores.add(key); else openMores.delete(key);
  });
  box.append(btn, el('div', { class: 'more-body' }, ...kids));
  return box;
}
const fmtDate = (s, o = { day: 'numeric', month: 'short' }) => { if (!s) return ''; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(LANG === 'nl' ? 'nl-NL' : 'en-GB', o); };

/* ============================== UI: panels ============================== */
function renderAll() {
  renderPages(); renderProps(); renderLayers(); renderFormats(); renderGuide(); requestRender();
  // the Templates panel shows the Reel pieces first on Reel pages, so redraw it when you move between a Reel page and another page
  if (tplShownFor !== !!(cur() && cur().reel)) renderTemplates();
  if (window.Captions && $('.rail button[data-tool=caption].active')) Captions.render();
  document.body.classList.toggle('reelpage', !!(cur() && cur().reel)); // the Video button only shows on Reel pages
}

// --- small control builders ---
let syncers = [];
function syncProps() { for (const s of syncers) s(); }
function row(label, ...ctl) { return el('div', { class: 'row' }, el('label', {}, label), el('div', { class: 'ctl' }, ...ctl)); }
function onEdit() { requestRender(); commitSoon(); }
function rangeCtl(obj, key, min, max, step = 1, { after } = {}) {
  const r = el('input', { type: 'range', min, max, step, value: obj[key] });
  const n = el('input', { type: 'number', min, max, step, value: round(obj[key]) });
  const set = (v) => { v = parseFloat(v); if (isNaN(v)) return; obj[key] = v; after && after(v); onEdit(); };
  r.addEventListener('input', () => { n.value = round(r.value); set(r.value); });
  n.addEventListener('input', () => { r.value = n.value; set(n.value); });
  syncers.push(() => { if (document.activeElement !== n) n.value = round(obj[key]); r.value = obj[key]; });
  return [r, n];
}
function numCtl(obj, key, { after, step = 1 } = {}) {
  const n = el('input', { type: 'number', step, value: round(obj[key]), style: 'width:100%' });
  n.addEventListener('input', () => { const v = parseFloat(n.value); if (isNaN(v)) return; obj[key] = v; after && after(v); onEdit(); });
  syncers.push(() => { if (document.activeElement !== n) n.value = round(obj[key]); });
  return n;
}
function round(v) { return Math.round(parseFloat(v) * 100) / 100; }
function colorCtl(obj, key, after) {
  const c = el('input', { type: 'color', value: obj[key] || '#000000' });
  const t = el('input', { type: 'text', value: obj[key] || '', style: 'width:80px;flex:0 0 80px', 'data-noi18n': '' });
  const set = (v) => { obj[key] = v; c.value = v; t.value = v; after && after(v); onEdit(); };
  c.addEventListener('input', () => set(c.value));
  t.addEventListener('change', () => { if (/^#[0-9a-f]{6}$/i.test(t.value)) set(t.value); });
  const sw = el('div', { class: 'swatches' }, SWATCHES.map((s) => el('span', { class: 'sw' + (String(obj[key]).toUpperCase() === s.toUpperCase() ? ' on' : ''), style: `background:${s}`, title: s, onclick: () => { set(s); sw.querySelectorAll('.sw').forEach((x) => x.classList.toggle('on', x.title === s)); } })));
  // The house-style colours are always shown. Picking any other colour (picker + #code) is for All options.
  return [row('', sw), P(row('', c, t))];
}
function colorRow(label, obj, key, after) {
  const [r, own] = colorCtl(obj, key, after); r.querySelector('label').textContent = label; return [r, own];
}
function selectCtl(obj, key, options, after) {
  const s = el('select', {}, options.map(([v, l]) => el('option', { value: v }, l)));
  s.value = String(obj[key]);
  s.addEventListener('change', () => { const v = s.value; obj[key] = isNaN(+v) || v === '' ? v : +v; after && after(obj[key]); onEdit(); });
  return s;
}
function checkCtl(obj, key, label, after) {
  const c = el('input', { type: 'checkbox' }); c.checked = !!obj[key];
  c.addEventListener('change', () => { obj[key] = c.checked; after && after(c.checked); onEdit(); });
  return el('label', { style: 'display:flex;gap:7px;align-items:center;cursor:pointer;font-size:13.5px' }, c, label);
}
function previewCss(f) {
  if (!f) return '#000';
  if (f.type === 'solid' || !f.stops) return f.color;
  const st = f.stops.map(([p, c]) => `${c} ${p * 100}%`).join(',');
  return f.type === 'radial' ? `radial-gradient(circle at 30% 25%, ${st})` : `linear-gradient(${(f.angle || 0) + 90}deg, ${st})`;
}
// Fill editor: house-style presets for everyone; gradient details only in Pro mode
function fillEditor(owner, key, title = 'Color') {
  const box = el('div');
  const build = () => {
    box.innerHTML = '';
    const f = owner[key];
    box.append(el('h3', {}, title));
    box.append(el('div', { class: 'fillpresets' }, Object.entries(FILL_PRESETS).map(([k, p]) =>
      el('span', { class: 'fp', title: p.label, style: `background:${previewCss(p)}`, onclick: () => { owner[key] = clone(p); delete owner[key].label; build(); onEdit(); } }))));
    box.append(P(row('Type', selectCtl(f, 'type', [['solid', 'Solid color'], ['linear', 'Gradient (straight)'], ['radial', 'Gradient (round)']], (t) => {
      if (t !== 'solid' && !f.stops) f.stops = [[0, f.color || BRAND.gold], [1, BRAND.darkBronze]];
      if (t === 'solid' && !f.color) f.color = f.stops ? f.stops[Math.floor(f.stops.length / 2)][1] : '#000000';
      build();
    }))));
    if (f.type === 'solid') box.append(...colorRow('Color', f, 'color'));
    else {
      const stopsRow = el('div', { class: 'ctl', style: 'flex-wrap:wrap' });
      f.stops.forEach((s, i) => {
        const c = el('input', { type: 'color', value: s[1], title: `Color ${i + 1}` });
        c.addEventListener('input', () => { s[1] = c.value; onEdit(); });
        stopsRow.append(c);
      });
      stopsRow.append(el('button', { class: 'icon', title: 'Add a color', onclick: () => { f.stops.push([1, f.stops[f.stops.length - 1][1]]); spread(f); build(); onEdit(); } }, '+'));
      if (f.stops.length > 2) stopsRow.append(el('button', { class: 'icon', title: 'Remove last color', onclick: () => { f.stops.pop(); spread(f); build(); onEdit(); } }, '−'));
      box.append(P(el('div', { class: 'row' }, el('label', {}, 'Colors'), stopsRow)));
      if (f.type === 'linear') box.append(P(row('Direction', ...rangeCtl(f, 'angle', 0, 360, 1))));
      box.append(el('p', { class: 'hint simple-only' }, 'This is a gradient. Click a block above to change it, or turn on All options to edit the colours.'));
    }
  };
  build();
  return box;
}
function spread(f) { const n = f.stops.length; f.stops.forEach((s, i) => (s[0] = n === 1 ? 0 : i / (n - 1))); }
function shadowEditor(sh, title = 'Drop shadow') {
  const box = el('div', { class: 'section' });
  const body = el('div');
  const build = () => {
    body.innerHTML = '';
    if (!sh.on) return;
    body.append(...P(colorRow('Color', sh, 'color')));
    body.append(row('Strength', ...rangeCtl(sh, 'opacity', 0, 1, 0.01)));
    body.append(P(row('Softness', ...rangeCtl(sh, 'blur', 0, 150, 1))));
    body.append(P(row('Offset X', ...rangeCtl(sh, 'x', -100, 100, 1))));
    body.append(P(row('Offset Y', ...rangeCtl(sh, 'y', -100, 100, 1))));
  };
  box.append(el('h3', {}, title), checkCtl(sh, 'on', 'Show shadow', build), el('div', { style: 'height:8px' }), body);
  build(); return box;
}
// Simple mode: one size slider that grows/shrinks the item around its centre
function simpleSize(e) {
  const base = { w: e.w, h: e.h, size: e.size, cx: e.x + e.w / 2, cy: e.y + e.h / 2 };
  const o = { k: 100 };
  const box = el('div', { class: 'section simple-only' }, el('h3', {}, e.type === 'text' ? 'Position' : 'Size & position'));
  // a text already has its own Size slider (the letter size) higher up, so no second one here
  if (e.type !== 'text') box.append(row('Size', ...rangeCtl(o, 'k', 10, 300, 1, { after: (v) => {
    const k = v / 100; e.w = base.w * k; e.h = base.h * k; if (e.type === 'text') e.size = base.size * k;
    e.x = base.cx - e.w / 2; e.y = base.cy - e.h / 2;
  } })));
  box.append(el('div', { class: 'btnrow' },
    el('button', { onclick: () => centerOnPage(e, 'x') }, '↔ Center'),
    el('button', { onclick: () => centerOnPage(e, 'y') }, '↕ Center')));
  box.append(el('p', { class: 'hint' }, 'Tip: you can also drag it on the page.'));
  return box;
}
function geometrySection(e) {
  const box = el('div', { class: 'section pro-only' }, el('h3', {}, 'Position & size'));
  box.append(el('div', { class: 'grid2' },
    el('div', {}, el('small', { class: 'muted' }, 'X'), numCtl(e, 'x')),
    el('div', {}, el('small', { class: 'muted' }, 'Y'), numCtl(e, 'y')),
    el('div', {}, el('small', { class: 'muted' }, 'Width'), numCtl(e, 'w')),
    e.type === 'text' ? el('div', {}, el('small', { class: 'muted' }, 'Height (auto)'), el('input', { type: 'number', disabled: true, value: Math.round(e.h), style: 'width:100%' }))
      : el('div', {}, el('small', { class: 'muted' }, 'Height'), numCtl(e, 'h'))));
  box.append(el('div', { style: 'height:8px' }));
  box.append(row('Rotation', ...rangeCtl(e, 'rot', -180, 180, 1)));
  box.append(row('Opacity', ...rangeCtl(e, 'opacity', 0, 1, 0.01)));
  box.append(el('div', { class: 'btnrow' },
    el('button', { onclick: () => centerOnPage(e, 'x') }, '↔ Center'),
    el('button', { onclick: () => centerOnPage(e, 'y') }, '↕ Center'),
    el('button', { onclick: () => { e.rot = 0; onEdit(); syncProps(); } }, 'Straighten')));
  return box;
}
function arrangeSection(e) {
  return el('div', { class: 'section' }, el('h3', {}, 'Arrange'),
    P(el('div', { class: 'btnrow' },
      el('button', { onclick: () => moveLayer(e, 'top'), title: 'Bring to front' }, 'To front'),
      el('button', { onclick: () => moveLayer(e, 1), title: 'Forward ( ] )' }, 'Forward'),
      el('button', { onclick: () => moveLayer(e, -1), title: 'Backward ( [ )' }, 'Backward'),
      el('button', { onclick: () => moveLayer(e, 'bottom'), title: 'Send to back' }, 'To back'))),
    el('div', { class: 'btnrow' },
      el('button', { onclick: duplicateSelected, title: 'Ctrl+D' }, 'Duplicate'),
      P(el('button', { onclick: () => { e.locked = !e.locked; if (e.locked) selId = null; commit(); renderProps(); requestRender(); } }, e.locked ? 'Unlock' : 'Lock')),
      el('button', { class: 'danger', onclick: deleteSelected, title: 'Delete key' }, 'Delete')));
}
function propHead(ic, title, sub) {
  return el('div', { class: 'prophead' }, el('span', { class: 'ic' }, icon(ic, 18)), el('div', {}, el('b', {}, title), el('small', {}, sub)));
}
function proCard() {
  return el('div', { class: 'procard simple-only' }, el('b', {}, 'Missing something?'),
    el('span', {}, '"All options" (top right) also shows layers, exact positions, own colours and other detailed settings.'),
    el('button', { onclick: () => setPro(true) }, 'Show all options'));
}
const STATUS_LABELS = [['todo', 'To do'], ['ready', 'Ready'], ['posted', 'Posted']];
function planningSection(page) {
  const box = el('div', { class: 'section' }, el('h3', {}, 'Planning'));
  const d = el('input', { type: 'date', value: page.postDate || '' });
  d.addEventListener('change', () => { page.postDate = d.value || null; if (!page.status) page.status = 'todo'; commit(); renderPages(); renderProps(); });
  box.append(row('Post on', d, page.postDate ? el('button', { class: 'icon', title: 'Remove the date', onclick: () => { page.postDate = null; commit(); renderPages(); renderProps(); } }, icon('close', 14)) : null));
  const st = page.status || 'todo';
  box.append(row('Status', el('div', { class: 'seg', style: 'flex:1' }, STATUS_LABELS.map(([k, l]) =>
    el('button', { class: st === k ? 'on' : '', onclick: () => { page.status = k; commit(); renderPages(); renderProps(); } }, l)))));
  box.append(row('Theme', themeSelect(page.theme, (v) => { page.theme = v; commit(); })));
  box.append(el('p', { class: 'hint' }, page.postDate ? 'This design shows up in the Planner on this date, with a preview.' : 'Give this design a date to see it in the Planner calendar.'));
  if (page.reel && window.Planner) {
    const item = page.campaignId && Planner.find(page.campaignId);
    if (item && item.kind === 'reel') box.append(el('button', { class: 'block', onclick: () => { showView('planner'); Planner.edit(item.id); } }, icon('calendar', 16), ' ', T('Open the Reel script')));
    else box.append(el('button', { class: 'block', onclick: () => {
      const c = Planner.newReel({ title: state.name, date: page.postDate || null });
      for (const q of state.pages) if (q.reel && !q.campaignId) { q.campaignId = c.id; if (q.reel === 'cover' && !q.postDate) { q.postDate = c.date; q.status = q.status || 'todo'; } }
      commit(); showView('planner'); Planner.edit(c.id);
    } }, icon('calendar', 16), ' ', T('Write the Reel script in the planner')));
  }
  return box;
}
function reelSection(page) {
  const box = el('div', { class: 'section' }, el('h3', {}, T(REEL_PARTS[page.reel] || 'Reel')));
  const tr = el('input', { type: 'checkbox' }); tr.checked = !!page.transparent;
  tr.addEventListener('change', () => { page.transparent = tr.checked; commit(); renderAll(); });
  box.append(el('label', { class: 'chk' }, tr, ' ', T('Transparent background (to lay over the video)')));
  const gd = el('input', { type: 'checkbox' }); gd.checked = showReelGuides;
  gd.addEventListener('change', () => { showReelGuides = gd.checked; requestRender(); });
  box.append(el('label', { class: 'chk' }, gd, ' ', T('Show Instagram guides')));
  box.append(el('button', { class: 'primary block', style: 'margin:8px 0', onclick: () => ReelVideo.open() }, icon('photo', 16), ' ', T('Open the video editor')));
  box.append(el('p', { class: 'hint' }, page.reel === 'cover'
    ? 'The cover is the still picture of your Reel in the feed and on your profile. Upload it in Instagram under "Edit cover" → "Add from camera roll". Keep the important part inside the blue dashed box: the profile grid cuts off the top and bottom.'
    : page.transparent
      ? 'The grey squares are see-through: the export is a PNG with only the text and logo. In Instagram or CapCut, add it to your video as a sticker / overlay and stretch it to full screen.'
      : 'This piece has a background, so it covers the video. Use it as the last few seconds of your Reel.'));
  return box;
}

function renderProps() {
  const box = $('#props'); box.innerHTML = ''; syncers = [];
  const e = selected(), page = cur();
  if (!page) return;
  if (!e) {
    box.append(propHead('page', 'Page', `${page.w} × ${page.h} px`));
    const nm = el('input', { type: 'text', value: page.name, 'data-noi18n': '' });
    nm.addEventListener('input', () => { page.name = nm.value; commitSoon(); renderPagesSoon(); });
    box.append(el('p', { class: 'hint simple-only', style: 'margin:0 0 10px' }, 'Click a text or photo in the design to change it.'));
    box.append(P(row('Name', nm)));
    box.append(...colorRow('Background', page, 'bg'));
    box.append(planningSection(page));
    if (page.reel) box.append(reelSection(page));
    if (page.slices > 1) {
      const cs = el('div', { class: 'section' }, el('h3', {}, 'Carousel'));
      cs.append(el('p', { class: 'hint' }, `${page.slices} slides of ${Math.round(slideW(page))} × ${page.h} px. Export gives one image per slide.`));
      cs.append(el('div', { class: 'btnrow' },
        el('button', { onclick: () => setSlides(page.slices - 1) }, '− Remove last slide'),
        el('button', { onclick: () => setSlides(page.slices + 1) }, '+ Add slide')));
      box.append(cs);
    }
    box.append(el('p', { class: 'hint pro-only', style: 'margin-top:14px' }, 'Click something in the design to change it.'));
    box.append(proCard());
    return;
  }
  const isLogo = e.type === 'image' && e.imgId?.startsWith('__logo');
  const title = { text: 'Text', image: isLogo ? 'Logo' : 'Photo', shape: 'Shape', wave: 'Wave' }[e.type];
  box.append(propHead({ text: 'text', image: isLogo ? 'logo' : 'photo', shape: 'shape', wave: 'wave' }[e.type], title, 'Selected'));

  if (e.type === 'text') {
    const ta = el('textarea', { class: 'big', id: 'propText', 'data-noi18n': '' }); ta.value = e.text;
    ta.addEventListener('input', () => { e.text = ta.value; page.textEdited = true; onEdit(); renderLayersSoon(); renderGuideSoon(); });
    box.append(ta);
    box.append(el('small', { class: 'muted', style: 'display:block;margin-bottom:6px' }, 'House styles'));
    box.append(el('div', { class: 'btnrow' },
      ...[['Headline', { font: 'Barlow Condensed', weight: 800, italic: false, fill: { type: 'solid', color: BRAND.navy }, upper: false, letterSpacing: 0, lineHeight: 1.05 }],
        ['Gold intro', { font: 'Barlow', weight: 300, italic: false, fill: { type: 'solid', color: BRAND.gold }, upper: true, letterSpacing: 1, lineHeight: 1.1 }],
        ['Body', { font: 'Barlow Condensed', weight: 600, italic: false, fill: { type: 'solid', color: BRAND.navy }, upper: false, letterSpacing: 0, lineHeight: 1.3 }],
        ['Sale', { font: 'Montserrat', weight: 800, italic: false, fill: clone(FILL_PRESETS.sky), upper: true, letterSpacing: 0, lineHeight: 1 }]]
        .map(([n, st]) => el('button', { title: 'Apply this house style', onclick: () => { Object.assign(e, clone(st)); onEdit(); renderProps(); } }, n))));
    box.append(row('Size', ...rangeCtl(e, 'size', 8, 600, 1)));
    const al = el('div', { class: 'btnrow', style: 'margin:0;flex:1' }, ['left', 'center', 'right'].map((a) =>
      el('button', { class: e.align === a ? 'on' : '', onclick: () => { e.align = a; onEdit(); renderProps(); } }, { left: 'Left', center: 'Center', right: 'Right' }[a])));
    box.append(row('Align', al));
    box.append(fillEditor(e, 'fill', 'Text color'));
    const fam = FONTS.find((f) => f.family === e.font) || FONTS[0];
    const mt = moreBox('text', 'More text options');
    const mb = mt.querySelector('.more-body');
    mb.append(row('Font', selectCtl(e, 'font', FONTS.map((f) => [f.family, f.family]), (v) => {
      const f = FONTS.find((x) => x.family === v); if (!f.weights.includes(e.weight)) e.weight = f.weights.reduce((a, b) => (Math.abs(b - e.weight) < Math.abs(a - e.weight) ? b : a));
      if (e.italic && !f.italics.includes(e.weight)) e.italic = false; renderProps();
    })));
    mb.append(el('p', { class: 'hint', style: 'margin:-4px 0 8px 94px' }, 'Good for ' + fam.note));
    const wnames = { 100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semi bold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' };
    mb.append(row('Weight', selectCtl(e, 'weight', fam.weights.map((w) => [w, wnames[w]]), () => renderProps())));
    if (fam.italics.length) mb.append(P(row('', checkCtl(e, 'italic', fam.italics.includes(e.weight) ? 'Italic' : 'Italic (not for this weight)'))));
    mb.append(P(row('Line height', ...rangeCtl(e, 'lineHeight', 0.7, 2.5, 0.01))));
    mb.append(P(row('Spacing', ...rangeCtl(e, 'letterSpacing', -10, 40, 0.5))));
    mb.append(P(row('', checkCtl(e, 'upper', 'ALL CAPS'))));
    mb.append(shadowEditor(e.shadow));
    box.append(mt);
    const ob = P(el('div', { class: 'section' }));
    const obody = el('div');
    const bo = () => { obody.innerHTML = ''; if (e.stroke.on) { obody.append(...colorRow('Color', e.stroke, 'color')); obody.append(row('Thickness', ...rangeCtl(e.stroke, 'width', 0, 40, 0.5))); } };
    ob.append(el('h3', {}, 'Outline'), checkCtl(e.stroke, 'on', 'Show outline', bo), el('div', { style: 'height:8px' }), obody); bo();
    box.append(ob);
  }

  if (e.type === 'image') {
    if (isLogo) {
      box.append(el('div', { class: 'grid2', style: 'margin-bottom:10px' },
        el('button', { class: 'logobtn' + (e.imgId === '__logo' ? ' on' : ''), style: 'height:56px', onclick: () => { e.imgId = '__logo'; onEdit(); renderProps(); } }, el('img', { src: OJ_ASSETS.logo, alt: 'Blue logo', style: 'height:30px' })),
        el('button', { class: 'logobtn dark' + (e.imgId === '__logoWhite' ? ' on' : ''), style: 'height:56px', onclick: () => { e.imgId = '__logoWhite'; onEdit(); renderProps(); } }, el('img', { src: OJ_ASSETS.logoWhite, alt: 'White logo', style: 'height:30px' }))));
    } else {
      box.append(el('div', { class: 'btnrow' },
        el('button', { class: 'primary', onclick: () => pickPhotoFor(e) }, e.imgId ? 'Replace photo' : 'Choose photo'),
        e.imgId ? el('button', { class: panMode ? 'on' : '', onclick: () => { panMode = !panMode; renderProps(); requestRender(); } }, panMode ? 'Done cropping' : 'Adjust crop') : null));
      if (panMode) box.append(el('div', { class: 'panmode-note' }, 'Crop mode: drag on the photo to move it inside its frame, scroll to zoom. Press Esc or "Done cropping" when finished.'));
      if (!e.imgId) box.append(el('p', { class: 'hint' }, 'Tip: drag a photo from your computer straight onto this frame.'));
      if (e.imgId) {
        box.append(row('Zoom', ...rangeCtl(e, 'zoom', 1, 6, 0.01)));
        box.append(P(row('Move ↔', ...rangeCtl(e, 'panX', -1, 1, 0.01))));
        box.append(P(row('Move ↕', ...rangeCtl(e, 'panY', -1, 1, 0.01))));
      }
      box.append(el('div', { class: 'btnrow' },
        el('button', { onclick: () => { e.x = 0; e.y = 0; e.w = page.w; e.h = page.h; e.rot = 0; e.cover = true; commit(); requestRender(); syncProps(); } }, 'Fill whole page'),
        e.imgId ? el('button', { onclick: () => { const im = getImg(e.imgId); if (!im) return; e.h = e.w * im.naturalHeight / im.naturalWidth; e.zoom = 1; e.panX = e.panY = 0; e.cover = false; commit(); requestRender(); syncProps(); } }, 'Original shape') : null));
      box.append(P(row('Frame', selectCtl(e, 'mask', [['rect', 'Rectangle'], ['rounded', 'Rounded corners'], ['circle', 'Circle / oval']], () => renderProps()))));
      if (e.mask === 'rounded') box.append(P(row('Corner', ...rangeCtl(e, 'radius', 0, 600, 1))));
      const adj = P(el('div', { class: 'section' }, el('h3', {}, 'Adjust photo')));
      adj.append(row('Brightness', ...rangeCtl(e, 'brightness', 30, 200, 1)));
      adj.append(row('Contrast', ...rangeCtl(e, 'contrast', 30, 200, 1)));
      adj.append(row('Saturation', ...rangeCtl(e, 'saturation', 0, 250, 1)));
      adj.append(row('Blur', ...rangeCtl(e, 'blur', 0, 40, 0.5)));
      adj.append(row('', checkCtl(e, 'flipX', 'Mirror')));
      adj.append(el('button', { onclick: () => { Object.assign(e, { brightness: 100, contrast: 100, saturation: 100, blur: 0 }); onEdit(); renderProps(); } }, 'Reset adjustments'));
      box.append(adj);
    }
    box.append(P(shadowEditor(e.shadow)));
  }

  if (e.type === 'shape') {
    box.append(row('Shape', selectCtl(e, 'shape', [['ellipse', 'Circle / oval'], ['rect', 'Rectangle'], ['burst', 'Burst badge'], ['swoosh', 'Gold swoosh'], ['rays', 'Sun rays'], ['ring', 'Ring (outline)'], ['line', 'Line']], () => renderProps())));
    if (e.shape === 'ellipse' || e.shape === 'burst') box.append(el('button', { style: 'margin-bottom:8px', onclick: () => { const s = Math.max(e.w, e.h); e.w = e.h = s; onEdit(); syncProps(); } }, 'Make perfectly round'));
    if (e.shape === 'rect') box.append(P(row('Corner', ...rangeCtl(e, 'radius', 0, 600, 1))));
    if (e.shape === 'burst') box.append(P(row('Points', ...rangeCtl(e, 'points', 5, 40, 1))));
    if (e.shape === 'rays') box.append(P(row('Rays', ...rangeCtl(e, 'rays', 1, 12, 1))));
    if (['rays', 'line', 'ring'].includes(e.shape)) box.append(row('Thickness', ...rangeCtl(e, 'lineW', 1, 80, 0.5)));
    box.append(fillEditor(e, 'fill', 'Fill'));
    if (!['rays', 'line', 'ring'].includes(e.shape)) {
      const ob = P(el('div', { class: 'section' })); const obody = el('div');
      const bo = () => { obody.innerHTML = ''; if (e.stroke.on) { obody.append(...colorRow('Color', e.stroke, 'color')); obody.append(row('Thickness', ...rangeCtl(e.stroke, 'width', 0, 60, 0.5))); } };
      ob.append(el('h3', {}, 'Outline'), checkCtl(e.stroke, 'on', 'Show outline', bo), el('div', { style: 'height:8px' }), obody); bo(); box.append(ob);
    }
    box.append(P(shadowEditor(e.shadow)));
  }

  if (e.type === 'wave') {
    box.append(el('p', { class: 'hint' }, 'The signature curved band from the house style. Drag it on the page to move it, or fine-tune below.'));
    box.append(row('Side', selectCtl(e, 'side', [['top', 'Top'], ['bottom', 'Bottom'], ['left', 'Left'], ['right', 'Right']])));
    box.append(row('Position', ...rangeCtl(e, 'depth', -0.2, 1.1, 0.005)));
    box.append(row('Tilt', ...rangeCtl(e, 'tilt', -0.6, 0.6, 0.005)));
    box.append(row('Curve', ...rangeCtl(e, 'curve', -0.2, 0.2, 0.002)));
    box.append(P(row('Bulge', ...rangeCtl(e, 'bulge', -0.2, 0.2, 0.002))));
    box.append(P(row('Waves', ...rangeCtl(e, 'segments', 1, 20, 1))));
    box.append(P(row('Variation', ...rangeCtl(e, 'variation', 0, 1, 0.01))));
    box.append(P(el('p', { class: 'hint', style: 'margin:-2px 0 8px 94px' }, '"Waves" = how many S-curves in a row. Use more for carousels so the curve flows across all slides.')));
    box.append(P(row('', checkCtl(e, 'flip', 'Mirror left ↔ right'))));
    const fillObj = { v: e.fill === 'none' ? '#FFFFFF' : e.fill };
    const mw = moreBox('wave', 'More wave options');
    const wb = mw.querySelector('.more-body');
    box.append(mw);
    wb.append(el('h3', {}, 'Fill'));
    wb.append(row('', checkCtl({ get on() { return e.fill !== 'none'; }, set on(v) { e.fill = v ? fillObj.v : 'none'; } }, 'on', 'Fill the area (uncheck for just a golden line)', () => renderProps())));
    if (e.fill !== 'none') wb.append(...colorRow('Fill color', e, 'fill'));
    const eb = el('div', { class: 'section' });
    eb.append(el('h3', {}, 'Golden edge'), checkCtl(e, 'edge', 'Show edge', () => renderProps()));
    if (e.edge) {
      eb.append(el('div', { style: 'height:8px' }), row('Thickness', ...rangeCtl(e, 'thickness', 0, 0.08, 0.001)));
      eb.append(P(fillEditor(e, 'edgeFill', 'Edge color')));
    }
    wb.append(eb);
    box.append(P(shadowEditor(e.shadow, 'Shadow under edge')));
    box.append(P(el('div', { class: 'section' }, el('h3', {}, 'Opacity'), row('Opacity', ...rangeCtl(e, 'opacity', 0, 1, 0.01)))));
  } else { box.append(simpleSize(e)); box.append(geometrySection(e)); }
  box.append(arrangeSection(e));
  box.append(proCard());
}
function setSlides(n) {
  const p = cur(), sw = slideW(p);
  if (n < 2 || n > 20) return toast('A carousel has 2 to 20 slides');
  const hasSlots = p.elements.some((e) => e.slot != null);
  if (n < p.slices) p.elements = p.elements.filter((e) => !(e.slot != null && e.slot >= n));
  if (n > p.slices && hasSlots) {
    const firstWave = p.elements.findIndex((e) => e.type === 'wave');
    for (let i = p.slices; i < n; i++) p.elements.splice(Math.max(0, firstWave), 0, mkImage(null, { name: `Photo slide ${i + 1}`, slot: i, x: i * sw, y: 0, w: sw, h: p.h }));
  }
  // keep waves flowing at the same rhythm
  for (const e of p.elements) if (e.type === 'wave' && e.segments > 1) e.segments = Math.max(1, Math.round(e.segments * n / p.slices));
  p.slices = n; p.w = Math.round(sw * n);
  fitZoomIfSizeChanged(); commit(); renderAll();
}
const renderLayersSoon = debounce(() => renderLayers(), 300);
const renderPagesSoon = debounce(() => renderPages(), 300);

/* ---------- Many photos, many posts ----------
 * The page you have open is the model. For every photo the tool copies the page (its list of
 * elements), puts that photo in the main photo frame, and, if you want, also makes the story
 * version with the same recalculation as "Same design, other size". */
function mainFrame(page) {
  const fr = page.elements.filter((e) => e.type === 'image' && !(e.imgId || '').startsWith('__'));
  return fr.sort((a, b) => b.w * b.h - a.w * a.h)[0] || null;
}
async function postsFromPhotos(infos, opt = {}) {
  const model = cur();
  if (!model || !mainFrame(model)) return toast('This page has no photo frame. Pick a template with a photo first.');
  if (model.slices > 1) return toast('Use a single post as the model, not a carousel');
  const made = [];
  infos.forEach((info, i) => {
    const p = clone(model); p.id = uid('p'); p.elements.forEach((e) => (e.id = uid()));
    p.name = `${model.name} ${i + 1}`; delete p.postDate; p.status = 'todo'; delete p.exported;
    const f = mainFrame(p); f.imgId = info.id; f.zoom = 1; f.panX = 0; f.panY = 0;
    made.push(p);
    if (opt.story && !(p.w === 1080 && p.h === 1920)) {
      made.push({ id: uid('p'), name: `${p.name} – ${T('story')}`, w: 1080, h: 1920, bg: p.bg, campaignId: p.campaignId, theme: p.theme, status: 'todo', elements: adaptElements(p.elements, p.w, p.h, 1080, 1920, 1) });
    }
  });
  // replace the model itself when it still has an empty frame (it was only the example)
  const replaceModel = !mainFrame(model).imgId;
  state.pages.splice(state.current + (replaceModel ? 0 : 1), replaceModel ? 1 : 0, ...made);
  switchPage(state.pages.indexOf(made[0]));
  toast(T(`Made ${infos.length} posts${opt.story ? ' and their story versions' : ''}. Check each one and change the texts.`));
}
async function postsFromFiles(files, opt) {
  const infos = [];
  for (const f of files) { const info = await importFile(f); if (info) infos.push(info); }
  if (infos.length) await postsFromPhotos(infos, opt);
}
function batchBox() {
  const opt = { story: true };
  const box = el('div', { class: 'section batch' }, el('h3', {}, 'Many photos, many posts'));
  box.append(el('p', { class: 'hint' }, 'Uses this page as the model: every photo gets its own copy of this design, with the photo already in the frame.'));
  const st = el('input', { type: 'checkbox' }); st.checked = true; st.addEventListener('change', () => (opt.story = st.checked));
  box.append(el('label', { class: 'chk' }, st, ' ', T('Also make the story version of each')));
  box.append(el('button', { class: 'primary block', onclick: () => {
    const inp = $('#fileImg');
    inp.onchange = async () => { const files = [...inp.files]; inp.value = ''; await postsFromFiles(files, opt); };
    inp.click();
  } }, '+ Choose photos…'));
  return box;
}
function pickPhotoFor(target) {
  const inp = $('#fileImg');
  inp.onchange = async () => { const files = [...inp.files]; inp.value = ''; await handleFiles(files, target); };
  inp.click();
}

/* ---------- Step guide (Simple mode) ---------- */
let guideHidden = false;
try { guideHidden = localStorage.getItem('oj-guide-hidden') === '1'; } catch (_) { /* */ }
function guideSteps() {
  const p = cur(); if (!p) return [];
  return [
    { k: 'templates', label: 'Template', done: p.elements.length > 0, next: 'Pick a template below. You can always change it later.' },
    { k: 'photos', label: 'Photo', done: p.elements.some((e) => e.type === 'image' && e.imgId && !e.imgId.startsWith('__')), next: 'Drag a photo from your computer onto the photo in the design, or open Photos.' },
    { k: 'text', label: 'Text', done: !!p.textEdited || !p.elements.some((e) => e.type === 'text'), next: 'Click a text in the design and type your own words on the right.' },
    { k: 'export', label: 'Download', done: !!p.exported, next: 'All set? Click Download at the top right to save the picture.' },
  ];
}
function renderGuide() {
  const box = $('#guide'); if (!box) return; box.innerHTML = '';
  if (guideHidden || !cur()) return;
  const steps = guideSteps(), next = steps.find((s) => !s.done);
  const ol = el('ol', { class: 'steps' });
  steps.forEach((s, i) => {
    ol.append(el('li', { class: 'st' + (s.done ? ' done' : s === next ? ' next' : ''), onclick: () => (s.k === 'export' ? $('#btnExport').click() : setTool(s.k)) },
      el('span', { class: 'dot' }, s.done ? icon('check', 12) : String(i + 1)), s.label));
  });
  box.append(el('div', { class: 'guide simple-only' },
    el('div', { class: 'gt' }, el('span', {}, 'Your steps'), el('button', { onclick: () => { guideHidden = true; try { localStorage.setItem('oj-guide-hidden', '1'); } catch (_) { /* */ } renderGuide(); }, title: 'Hide the steps (show them again under Help)' }, 'Hide')),
    ol, el('div', { class: 'gnext' }, next ? next.next : 'Done! Give it a date in the Planner, or make another size with the button at the bottom.')));
}
const renderGuideSoon = debounce(renderGuide, 300);

/* ---------- Tool rail ---------- */
let tool = 'templates';
const TOOL_TITLES = { caption: 'Caption', templates: 'Templates', photos: 'Photos', text: 'Text', shapes: 'Shapes & waves', format: 'Size', layers: 'Layers', help: 'Help', more: 'More' };
/* In simple mode the rail only shows the main steps. Shapes & waves and Size live under "More",
 * which is just a small panel with buttons to those same tools. */
function renderMore() {
  const box = $('#tab-more'); if (!box) return; box.innerHTML = '';
  box.append(el('p', { class: 'hint' }, 'Extra tools. You don\'t need these for a normal post.'));
  const item = (t, ic, title, sub) => el('button', { class: 'moreitem', onclick: () => setTool(t) }, el('span', { class: 'ic' }, icon(ic, 20)), el('span', {}, el('b', {}, title), el('small', {}, sub)));
  box.append(item('shapes', 'shape', 'Shapes & waves', 'Circles, badges, gold lines and the house-style wave'));
  box.append(item('format', 'page', 'Size', 'Change the size, or make a story or flyer of this design'));
}
function setTool(t) {
  if (t === 'layers' && !document.body.classList.contains('pro')) t = 'templates';
  if (t === 'more' && document.body.classList.contains('pro')) t = 'shapes';
  tool = t;
  const simple = !document.body.classList.contains('pro');
  document.querySelectorAll('.rail button[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t || (simple && b.dataset.tool === 'more' && (t === 'shapes' || t === 'format'))));
  document.querySelectorAll('aside.left .tabpane').forEach((p) => p.classList.toggle('hidden', p.id !== 'tab-' + t));
  $('#panelTitle').textContent = T(TOOL_TITLES[t]);
  if (t === 'layers') renderLayers();
  if (t === 'format') renderFormats();
  if (t === 'caption' && window.Captions) Captions.render();
  if (t === 'more') renderMore();
}

/* ---------- Templates ---------- */
let tplFilter = 'all';
var tplShownFor = null; // was the Templates panel last drawn for a Reel page?
function renderTemplates() {
  const box = $('#tab-templates'); box.innerHTML = '';
  tplShownFor = !!(cur() && cur().reel);
  box.append(el('div', { class: 'chips' }, [['all', 'All'], ['single', 'Single post'], ['carousel', 'Carousel'], ['reel', 'Reel']].map(([k, l]) =>
    el('button', { class: tplFilter === k ? 'on' : '', onclick: () => { tplFilter = k; renderTemplates(); } }, l))));
  if (tplFilter === 'reel' || (tplFilter === 'all' && cur() && cur().reel)) box.append(reelTemplates());
  if (tplFilter === 'reel') return;
  const pro = document.body.classList.contains('pro'), MT = window.MyTemplates;
  const manage = !!(pro && MT && MT.manage);
  if (MT) box.append(MT.panel());
  if (tplFilter !== 'carousel') {
    if (!manage) box.append(el('p', { class: 'hint' }, 'Click a template to use it on this page (Ctrl+Z to undo). Your photo stays.'));
    const grid = el('div', { class: 'grid2' });
    const sample = { w: 540, h: 720 };
    const list = MT ? MT.all(manage) : TEMPLATES;
    for (const t of list) {
      const c = el('canvas', { width: sample.w / 3, height: sample.h / 3 });
      if (t.images) Object.assign(TPL_IMAGES, t.images);
      const p = { w: sample.w * 2, h: sample.h * 2, bg: t.bg || '#fff', elements: t.build(sample.w * 2, sample.h * 2) };
      const draw_ = () => renderPage(c.getContext('2d'), p, 1 / 6);
      draw_(); document.fonts.ready.then(draw_);
      const hid = MT && !t.custom && MT.isHidden(t.id);
      const tile = el(manage ? 'div' : 'button', { class: 'tile tpl' + (hid ? ' hiddentpl' : '') + (manage ? ' managing' : ''), onclick: manage ? null : () => applyTemplate(t) },
        c, el('span', { 'data-noi18n': t.custom ? '' : null }, t.custom ? t.name : T(t.name)), t.custom ? el('span', { class: 'mine' }, T('Mine')) : null);
      if (manage) tile.append(MT.tileActions(t));
      grid.append(tile);
    }
    box.append(grid);
  }
  if (tplFilter !== 'single') {
    box.append(el('h3', {}, 'Carousel (multi-picture post)'));
    box.append(el('p', { class: 'hint' }, 'One design spread over several slides. The wave runs on from one slide into the next, so swiping feels like one continuous image. Export cuts it into separate slides.'));
    box.append(carouselCreator());
  }
}
// Reel pieces: cover, title cards and end cards. See-through ones are previewed on grey, like a video behind them.
function reelTemplates() {
  const wrap = el('div');
  wrap.append(el('h3', {}, 'Reel pieces'));
  wrap.append(el('p', { class: 'hint' }, 'A cover and see-through text cards to lay over your video. Click one to use it on this page.'));
  for (const [part, label] of Object.entries(REEL_PARTS)) {
    wrap.append(el('small', { class: 'muted', style: 'display:block;margin:8px 0 4px' }, T(label)));
    const grid = el('div', { class: 'grid2' });
    for (const t of REEL_TEMPLATES.filter((x) => x.reelPart === part)) {
      const c = el('canvas', { width: 120, height: 213 });
      const p = { w: 1080, h: 1920, bg: t.bg || '#fff', transparent: !!t.transparent, elements: t.build(1080, 1920) };
      const draw_ = () => { const x = c.getContext('2d'); x.fillStyle = '#4a5160'; x.fillRect(0, 0, c.width, c.height); renderPage(x, p, c.width / 1080); x.setTransform(1, 0, 0, 1, 0, 0); };
      draw_(); document.fonts.ready.then(draw_);
      grid.append(el('button', { class: 'tile tpl', onclick: () => applyTemplate(t) }, c, el('span', {}, T(t.name))));
    }
    wrap.append(grid);
  }
  wrap.append(el('button', { class: 'block', style: 'margin-top:10px', onclick: () => {
    const kit = newReelKit();
    state.pages.splice(state.current + 1, 0, ...kit); switchPage(state.current + 1);
    toast('Added a Reel cover, title card and end card');
  } }, '+ Add a complete Reel kit (3 pages)'));
  return wrap;
}
function carouselCreator() {
  const opt = { n: 4, size: '2160x2880', tpl: CAROUSEL_TEMPLATES[0].id };
  const wrap = el('div');
  const grid = el('div', { class: 'grid2' });
  const tiles = [];
  for (const t of CAROUSEL_TEMPLATES) {
    const c = el('canvas', { width: 230, height: 72 });
    const p = newCarousel(4, 2160, 2880, t.id);
    const draw_ = () => { const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); renderPage(x, p, c.height / p.h); };
    draw_(); document.fonts.ready.then(draw_);
    const tile = el('button', { class: 'tile' + (t.id === opt.tpl ? ' current' : ''), style: 'grid-column:1/-1', onclick: () => { opt.tpl = t.id; tiles.forEach((x) => x.classList.toggle('current', x === tile)); } }, c, t.name);
    tiles.push(tile); grid.append(tile);
  }
  wrap.append(grid, el('div', { style: 'height:10px' }));
  wrap.append(row('Slides', selectCtl(opt, 'n', [2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => [v, v + ' slides']))));
  wrap.append(row('Slide size', selectCtl(opt, 'size', [['2160x2880', 'Instagram 3:4 (recommended)'], ['1080x1350', 'Instagram portrait 4:5'], ['1080x1080', 'Square 1:1']])));
  wrap.append(el('button', { class: 'primary block', onclick: () => {
    const [w, h] = opt.size.split('x').map(Number);
    const np = newCarousel(opt.n, w, h, opt.tpl);
    state.pages.splice(state.current + 1, 0, np); switchPage(state.current + 1);
    toast('Carousel added. Upload several photos at once: they fill the slides in order.');
  } }, '+ Create carousel page'));
  return wrap;
}
function applyTemplate(t, quiet) {
  const p = cur();
  if (t.images) Object.assign(images, t.images); // photos saved inside one of your own templates
  // keep photos the user already placed: put the first one into the template's photo frame
  const oldPhoto = p.elements.find((e) => e.type === 'image' && e.imgId && !e.imgId.startsWith('__'));
  p.elements = t.build(p.w, p.h); p.bg = t.bg || '#FFFFFF';
  if (t.reelPart) { p.reel = t.reelPart; if (t.transparent) p.transparent = true; else delete p.transparent; }
  const frame = p.elements.find((e) => e.type === 'image' && !e.imgId);
  if (frame && oldPhoto) { frame.imgId = oldPhoto.imgId; frame.panX = oldPhoto.panX; frame.panY = oldPhoto.panY; }
  selId = null; commit(); renderAll();
  if (quiet) return;
  toast(`Template "${T(t.name)}" applied`);
  setTool('photos'); // next step: add your photo
}

/* ---------- Photos, Text, Shapes tabs ---------- */
function renderAdd() {
  // Photos + logo
  let box = $('#tab-photos'); box.innerHTML = '';
  box.append(el('div', { class: 'drop', onclick: () => pickPhotoFor(undefined) }, el('b', {}, 'Upload photos'), el('br'), 'click here, or drag files onto the design'));
  box.append(el('div', { class: 'photos', id: 'photoLib' }));
  box.append(el('p', { class: 'hint' }, 'Click a photo to put it in the selected frame (or add it). You can also drag it onto a frame.'));
  box.append(el('div', { id: 'inboxBox' }));
  if (window.Inbox) Inbox.render();
  box.append(el('h3', {}, 'Logo'));
  box.append(el('div', { class: 'grid2' },
    el('button', { class: 'tile', onclick: () => addLogo('__logo') }, el('img', { src: OJ_ASSETS.logo, alt: '', style: 'height:40px' }), 'Blue logo'),
    el('button', { class: 'tile', style: 'background:#235A96;border-color:#235A96', onclick: () => addLogo('__logoWhite') }, el('img', { src: OJ_ASSETS.logoWhite, alt: '', style: 'height:40px' }), el('span', { style: 'color:#fff' }, 'White logo'))));
  box.append(moreBox('photos', 'More photo options',
    el('button', { class: 'block', onclick: () => { const p = cur(); addElement(mkImage(null, { x: p.w * 0.2, y: p.h * 0.2, w: p.w * 0.6, h: p.w * 0.6, mask: 'rounded' })); } }, '+ Empty photo frame'),
    batchBox()));

  // Text
  box = $('#tab-text'); box.innerHTML = '';
  box.append(el('p', { class: 'hint' }, 'Add a text in one of the house styles. Then click it in the design to type your own words.'));
  const u = () => Math.min(cur().w / 1080, cur().h / 1350);
  const texts = [
    ['Headline', 'Barlow Condensed', 800, BRAND.navy, () => mkText('Vakantie!', { size: 150 * u(), weight: 800 })],
    ['Gold intro ("BESTE KLANT,")', 'Barlow', 300, BRAND.gold, () => mkText('BESTE KLANT,', { font: 'Barlow', weight: 300, size: 44 * u(), fill: { type: 'solid', color: BRAND.gold }, letterSpacing: 1 })],
    ['Body text', 'Barlow Condensed', 600, BRAND.navy, () => mkText('Wij staan vanaf 1 september weer voor u klaar.\nMaak een afspraak via www.optiekjanssen.nl', { size: 46 * u(), weight: 600, lineHeight: 1.3 })],
    ['SALE (bold gradient)', 'Montserrat', 800, BRAND.sky, () => mkText('SALE', { font: 'Montserrat', weight: 800, size: 220 * u(), fill: clone(FILL_PRESETS.sky), lineHeight: 1, w: 700 * u() })],
    ['White text with shadow', 'Barlow Condensed', 800, '#FFFFFF', () => mkText('Nieuwe collectie', { size: 110 * u(), weight: 800, fill: { type: 'solid', color: '#FFFFFF' }, shadow: { on: true, color: '#000000', opacity: 0.45, blur: 24, x: 0, y: 6 } })],
    ['Small print', 'Barlow', 300, BRAND.gold, () => mkText('*actie geldig t/m 31 augustus', { font: 'Barlow', weight: 300, italic: true, size: 30 * u(), fill: { type: 'solid', color: BRAND.gold } })],
  ];
  for (const [n, font, w, col, f] of texts) {
    const pv = el('span', { class: 'pv', style: `font-family:"${font}";font-weight:${w};color:${col};font-size:20px;${col === '#FFFFFF' ? 'text-shadow:0 1px 3px #000' : ''}` }, 'Aa');
    box.append(el('button', { class: 'addbtn', onclick: () => { const t = f(); const p = cur(); t.w = Math.min(t.w, p.w - 120 * u()); t.x = (p.w - t.w) / 2; t.y = p.h * 0.4; addElement(t); page_textEdited(); } }, pv, n));
  }

  // Shapes & waves
  box = $('#tab-shapes'); box.innerHTML = '';
  box.append(el('h3', {}, 'Shapes'));
  const S = () => Math.min(cur().w, cur().h);
  const shapes = [
    ['Bronze circle', () => mkShape('ellipse', { w: S() * 0.3, h: S() * 0.3 })],
    ['Gold circle', () => mkShape('ellipse', { w: S() * 0.3, h: S() * 0.3, fill: clone(FILL_PRESETS.gold) })],
    ['Blue circle', () => mkShape('ellipse', { w: S() * 0.3, h: S() * 0.3, fill: clone(FILL_PRESETS.blue) })],
    ['Burst badge', () => mkShape('burst', { w: S() * 0.3, h: S() * 0.3, fill: clone(FILL_PRESETS.gold), points: 18 })],
    ['Rounded box', () => mkShape('rect', { w: S() * 0.5, h: S() * 0.25, fill: { type: 'solid', color: '#FFFFFF' }, radius: S() * 0.03 })],
    ['Gold swoosh', () => mkShape('swoosh', { w: S() * 0.5, h: S() * 0.06, fill: clone(FILL_PRESETS.softGold) })],
    ['Sun rays', () => mkShape('rays', { w: S() * 0.12, h: S() * 0.18, fill: clone(FILL_PRESETS.softGold), lineW: S() * 0.009 })],
    ['Gold ring', () => mkShape('ring', { w: S() * 0.3, h: S() * 0.3, fill: clone(FILL_PRESETS.gold), lineW: S() * 0.012 })],
    ['Line', () => mkShape('line', { w: S() * 0.4, h: S() * 0.03, fill: clone(FILL_PRESETS.gold), lineW: S() * 0.006 })],
  ];
  const sg = el('div', { class: 'grid3' });
  for (const [n, f] of shapes) {
    const proto = f(); const c = el('canvas', { width: 70, height: 50, style: 'background:#eef1f5;border-radius:6px' });
    const k = Math.min(56 / proto.w, 40 / proto.h);
    const pc = c.getContext('2d'); pc.translate(35, 25); pc.scale(k, k);
    drawShape(pc, proto, k);
    sg.append(el('button', { class: 'tile', onclick: () => { const s = f(); const p = cur(); s.x = (p.w - s.w) / 2; s.y = (p.h - s.h) / 2; addElement(s); } }, c, n));
  }
  box.append(sg);
  box.append(el('button', { class: 'block', onclick: () => {
    // A ready-made discount badge: bronze circle + two lines of text
    const p = cur(), r = S() * 0.3, x = (p.w - r) / 2, y = (p.h - r) / 2;
    cur().elements.push(mkShape('ellipse', { x, y, w: r, h: r, name: 'Discount circle' }));
    cur().elements.push(mkText('20%', { x, y: y + r * 0.22, w: r, size: r * 0.34, font: 'Montserrat', weight: 800, align: 'center', fill: { type: 'solid', color: '#FFFFFF' }, lineHeight: 1 }));
    addElement(mkText('Korting*', { x, y: y + r * 0.56, w: r, size: r * 0.2, font: 'Montserrat', weight: 700, align: 'center', fill: { type: 'solid', color: '#FFFFFF' }, lineHeight: 1 }));
  } }, '+ Discount badge (circle + "20% Korting")'));
  box.append(el('h3', {}, 'Waves (house-style band)'));
  box.append(el('div', { class: 'grid2' },
    el('button', { onclick: () => addElement(mkWave('top', { depth: 0.07, tilt: -0.2, curve: 0.085 })) }, '+ Top wave'),
    el('button', { onclick: () => addElement(mkWave('bottom')) }, '+ Bottom wave'),
    el('button', { onclick: () => addElement(mkWave('left', { depth: 0.12, tilt: 0.1 })) }, '+ Left wave'),
    el('button', { onclick: () => addElement(mkWave('right', { depth: 0.12, tilt: -0.1 })) }, '+ Right wave')));
  renderPhotoLibrary();
  renderHelp();
}
function page_textEdited() { const p = cur(); if (p) { p.textEdited = true; renderGuideSoon(); } }
function addLogo(id) {
  const p = cur(), w = Math.min(p.w, p.h) * 0.45, h = w * 361 / 864;
  addElement(mkLogo({ imgId: id, w, h, x: (p.w - w) / 2, y: p.h * 0.05 }));
}
function renderPhotoLibrary() {
  const lib = $('#photoLib'); if (!lib) return;
  lib.innerHTML = '';
  for (const id of Object.keys(images)) {
    const ph = el('div', { class: 'ph', draggable: 'true', style: `background-image:url(${images[id]})`, title: 'Click to use, or drag onto a frame' },
      el('span', { class: 'x', title: 'Remove from list', onclick: (ev) => {
        ev.stopPropagation();
        const used = state.pages.some((p) => p.elements.some((e) => e.imgId === id));
        if (used) return toast('This photo is still used in a design');
        delete images[id]; delete imgCache[id]; renderPhotoLibrary(); autosave();
      } }, '✕'));
    ph.addEventListener('click', async () => { const im = getImg(id) || await loadImage(images[id]); placePhoto({ id, w: im.naturalWidth, h: im.naturalHeight }, photoTarget()); });
    ph.addEventListener('dragstart', (ev) => ev.dataTransfer.setData('text/oj-image', id));
    lib.append(ph);
  }
  if (!Object.keys(images).length) lib.append(el('div', { class: 'hint', style: 'grid-column:1/-1' }, 'No photos uploaded yet.'));
}
function renderHelp() {
  const box = $('#tab-help'); if (!box) return; box.innerHTML = '';
  box.append(el('ul', { class: 'tips' },
    el('li', {}, 'Drag a photo from your computer onto a photo frame to replace it.'),
    el('li', {}, 'Double-click a photo to move or zoom it inside its frame.'),
    el('li', {}, 'Drag a wave to move it up or down.'),
    el('li', {}, 'Use "Same design, other size" at the bottom to turn a post into a story or flyer.'),
    el('li', {}, 'Give a design a date (click an empty spot on the page, then "Planning") to see it in the Planner.'),
    el('li', {}, 'Your work is saved automatically in this browser. Use "Save as file" in the menu (top right) to keep a copy.')));
  box.append(el('h3', {}, 'Keyboard shortcuts'));
  box.append(el('ul', { class: 'tips' },
    el('li', {}, el('kbd', {}, 'Ctrl+Z'), ' ', 'undo', ' · ', el('kbd', {}, 'Ctrl+Y'), ' ', 'redo'),
    el('li', {}, el('kbd', {}, 'Ctrl+D'), ' ', 'duplicate', ' · ', el('kbd', {}, 'Delete'), ' ', 'remove'),
    el('li', {}, el('kbd', {}, 'Ctrl+C'), ' / ', el('kbd', {}, 'Ctrl+V'), ' ', 'copy and paste between pages'),
    el('li', {}, 'Arrow keys nudge (Shift = 10 px)'),
    el('li', {}, 'Shift while rotating snaps to 15°, Alt while dragging turns snapping off')));
  box.append(el('h3', {}, 'Step guide'));
  box.append(el('button', { onclick: () => { guideHidden = false; try { localStorage.removeItem('oj-guide-hidden'); } catch (_) { /* */ } renderGuide(); setPro(false); } }, 'Show the step guide again'));
}

/* ---------- Size (format) tab ---------- */
function formatName(p) {
  const n = p.slices > 1 ? p.slices : 1, w = Math.round(p.w / n);
  for (const g of FORMATS) for (const f of g.items) if (f.w === w && f.h === p.h) return T(f.name) + (n > 1 ? ' · ' + T(`${n} slides`) : '');
  return n > 1 ? T(`${n} slides`) : T('Custom size');
}
function renderFormats() {
  const box = $('#tab-format'); box.innerHTML = '';
  const p = cur(); if (!p) return;
  const n = p.slices > 1 ? p.slices : 1;
  if (n > 1) box.append(el('div', { class: 'panmode-note' }, `This page is a carousel with ${n} slides. Sizes below are per slide.`));
  box.append(el('p', { class: 'hint' }, '"Change" resizes this page. "+ Copy" keeps this page and adds the same design in the other size, so you get a post, a story and a flyer from one design.'));
  const bleed = { on: false };
  for (const g of FORMATS) {
    box.append(el('h3', {}, g.group));
    if (g.print) box.append(P(checkCtl(bleed, 'on', 'Add 3 mm bleed (ask your printer)')), el('div', { style: 'height:6px' }));
    for (const f of g.items) {
      const sz = () => { const b = g.print && bleed.on ? Math.round(6 * MM_TO_PX) : 0; return [(f.w + b) * n, f.h + b]; };
      const isCur = Math.round(p.w / n) === f.w && p.h === f.h;
      box.append(el('div', { class: 'fmt tile' + (isCur ? ' current' : ''), style: 'flex-direction:row' },
        el('div', { style: 'flex:1;text-align:left' }, f.name, el('br'), el('small', {}, `${f.w}×${f.h}${f.mm ? ' · ' + f.mm : ''}`)),
        el('button', { class: 'icon', title: 'Resize this page to this format', onclick: () => resizeCurrentPage(...sz()) }, 'Change'),
        el('button', { class: 'icon', title: 'Add a copy of this page in this format', onclick: () => addPageAsFormat(...sz(), f.name) }, '+ Copy')));
    }
  }
  box.append(el('h3', {}, 'Custom size'));
  const cs = { w: Math.round(p.w / n), h: p.h, unit: 'px' };
  const wI = numCtl(cs, 'w'), hI = numCtl(cs, 'h');
  box.append(el('div', { class: 'grid3' },
    el('div', {}, el('small', { class: 'muted' }, 'Width'), wI),
    el('div', {}, el('small', { class: 'muted' }, 'Height'), hI),
    el('div', {}, el('small', { class: 'muted' }, 'Unit'), selectCtl(cs, 'unit', [['px', 'pixels'], ['mm', 'mm (print)']]))));
  const dpiNote = el('p', { class: 'hint' });
  const dpi = () => (cs.unit === 'mm' ? printDpi(cs.w * n, cs.h) : 0);
  const px = () => {
    if (cs.unit !== 'mm') return [cs.w * n, cs.h];
    const d = dpi() || 72;
    return [cs.w * n * d / 25.4, cs.h * d / 25.4, d < 300 ? 300 / d : 0];
  };
  const note = () => {
    if (cs.unit !== 'mm') { dpiNote.textContent = T('mm sizes are converted at 300 dpi (print quality).'); return; }
    const d = dpi(), [w, h] = px();
    dpiNote.textContent = !d ? T('This size is too large for the tool.') : d === 300 ? T(`${Math.round(w)} × ${Math.round(h)} px at 300 dpi (print quality).`)
      : T(`Large size: you edit a lighter version at ${d} dpi (${Math.round(w)} × ${Math.round(h)} px). Export makes the full 300 dpi file (${Math.round(Math.round(w) * 300 / d)} × ${Math.round(Math.round(h) * 300 / d)} px).`);
  };
  box.append(el('div', { class: 'btnrow', style: 'margin-top:8px' },
    el('button', { onclick: () => { const t = cs.w; cs.w = cs.h; cs.h = t; syncProps(); } }, '⇄ Swap'),
    el('button', { class: 'primary', onclick: () => resizeCurrentPage(...px()) }, 'Change'),
    el('button', { onclick: () => { const [w, h, k] = px(); addPageAsFormat(w, h, 'Custom', k); } }, '+ Copy')));
  box.append(dpiNote); note();
  box.addEventListener('input', note); box.addEventListener('change', note); box.addEventListener('click', () => setTimeout(note));
}

/* ---------- Layers (Pro) ---------- */
function renderLayers() {
  const box = $('#tab-layers'); if (!box || !cur()) return; box.innerHTML = '';
  box.append(el('p', { class: 'hint' }, 'Top of the list = in front. Locked items can\'t be clicked on the page (handy for backgrounds).'));
  const els = [...cur().elements].reverse();
  for (const e of els) {
    box.append(el('div', { class: 'layer' + (e.id === selId ? ' sel' : ''), onclick: () => { if (e.locked) { e.locked = false; commit(); } select(e.id); } },
      el('span', { class: 'nm' + (e.hidden ? ' dim' : ''), 'data-noi18n': e.type === 'text' && !e.name ? '' : null }, e.type === 'text' && !e.name ? T('Text: ') + (e.text || '').split('\n')[0].slice(0, 22) : elName(e)),
      el('button', { title: 'Show/hide', 'aria-label': 'Show/hide', onclick: (ev) => { ev.stopPropagation(); e.hidden = !e.hidden; commit(); requestRender(); } }, icon(e.hidden ? 'eyeOff' : 'eye', 15)),
      el('button', { title: 'Lock/unlock', 'aria-label': 'Lock/unlock', onclick: (ev) => { ev.stopPropagation(); e.locked = !e.locked; if (e.locked && selId === e.id) selId = null; commit(); renderProps(); requestRender(); } }, icon(e.locked ? 'lock' : 'unlock', 15)),
      el('button', { title: 'Forward', 'aria-label': 'Forward', onclick: (ev) => { ev.stopPropagation(); moveLayer(e, 1); } }, icon('up', 15)),
      el('button', { title: 'Backward', 'aria-label': 'Backward', onclick: (ev) => { ev.stopPropagation(); moveLayer(e, -1); } }, icon('down', 15))));
  }
  if (!els.length) box.append(el('p', { class: 'hint' }, 'This page is empty.'));
}

/* ---------- Pages strip ---------- */
const thumbCanvases = new Map();
function renderPages() {
  const bar = $('#pagesBar'); bar.innerHTML = ''; thumbCanvases.clear();
  bar.append(el('div', { class: 'pbtitle' }, 'This campaign'));
  state.pages.forEach((p, i) => {
    const k = 64 / Math.max(p.w, p.h);
    const c = el('canvas', { width: Math.max(1, Math.round(p.w * k)), height: Math.max(1, Math.round(p.h * k)) });
    thumbCanvases.set(p.id, c);
    if (p.transparent) c.classList.add('transparent');
    bar.append(el('div', { class: 'pg' + (i === state.current ? ' active' : ''), title: `${p.name} (${p.w}×${p.h})`, onclick: () => i !== state.current && switchPage(i) },
      c, el('span', { class: 'nm', 'data-noi18n': '' }, p.name),
      p.postDate ? el('span', { class: 'when' + (p.status === 'ready' ? ' ready' : ''), title: T('Planned for') + ' ' + fmtDate(p.postDate, { day: 'numeric', month: 'long' }) }, fmtDate(p.postDate)) : null));
  });
  bar.append(el('button', { class: 'addsize', title: 'Make this design in another size (story, flyer, ...)', onclick: () => setTool('format') }, icon('plus', 16), 'Same design, other size'));
  const pageMenu = el('div', { class: 'popover up hidden', id: 'pageMenu' });
  bar.append(el('div', { class: 'popwrap simple-only', style: 'align-self:center' },
    el('button', { class: 'pgmore', title: 'Add, copy or delete a page', onclick: (ev) => { ev.stopPropagation(); const was = pageMenu.classList.contains('hidden'); document.querySelectorAll('.popover').forEach((x) => x.classList.add('hidden')); pageMenu.classList.toggle('hidden', !was); if (was) { const r = ev.currentTarget.getBoundingClientRect(); pageMenu.style.left = Math.max(8, Math.min(r.left, innerWidth - 240)) + 'px'; pageMenu.style.bottom = (innerHeight - r.top + 8) + 'px'; } } }, 'Page', ' ⋯'),
    pageMenu));
  bar.append(el('div', { class: 'pgbtns pro-only' },
    el('button', { title: 'Add an empty page in the same format', onclick: () => { const p = cur(); const np = newPage(p.w, p.h, 'frame'); np.name = T('Page') + ' ' + (state.pages.length + 1); state.pages.splice(state.current + 1, 0, np); switchPage(state.current + 1); } }, '+ New page'),
    el('button', { title: 'Duplicate this page', onclick: () => { const p = clone(cur()); p.id = uid('p'); p.elements.forEach((e) => (e.id = uid())); p.name += ' ' + T('copy'); state.pages.splice(state.current + 1, 0, p); switchPage(state.current + 1); } }, 'Duplicate')));
  // The same three actions go in the simple-mode "Page ⋯" menu (copied, so both stay in sync)
  bar.lastChild.querySelectorAll('button').forEach((b) => pageMenu.append(el('button', { class: 'menu-btn', onclick: () => { pageMenu.classList.add('hidden'); b.click(); } }, b.textContent)));
  bar.append(el('div', { class: 'pgbtns pro-only' },
    el('button', { class: 'danger', title: 'Delete this page', onclick: () => {
      if (state.pages.length === 1) return toast('A campaign needs at least one page');
      state.pages.splice(state.current, 1); switchPage(Math.max(0, state.current - 1)); toast('Page deleted (Ctrl+Z to undo)');
    } }, 'Delete page')));
  const del = bar.lastChild.querySelector('button');
  pageMenu.append(el('hr'), el('button', { class: 'menu-btn danger', onclick: () => { pageMenu.classList.add('hidden'); del.click(); } }, 'Delete page'));
  refreshThumbs();
}
const refreshThumbs = debounce(() => {
  for (const p of state.pages) {
    const c = thumbCanvases.get(p.id); if (!c) continue;
    renderPage(c.getContext('2d'), p, c.width / p.w);
  }
}, 250);

/* ============================== Start screen ============================== */
const NEW_TYPES = [
  { k: 'post', t: 'Instagram post', s: 'Feed, 3:4', w: 2160, h: 2880, shape: [[63, 84]] },
  { k: 'story', t: 'Story', s: 'Instagram / Facebook, 9:16', w: 1080, h: 1920, shape: [[47, 84]] },
  { k: 'reel', t: 'Reel', s: 'Cover + text for your video', w: 1080, h: 1920, reel: true, shape: [[47, 84]] },
  { k: 'a5', t: 'Flyer / poster', s: 'A5, print quality', w: 1748, h: 2480, print: true, shape: [[59, 84]] },
  // shown under "Other sizes"
  { k: 'carousel', t: 'Carousel', s: '2–10 slides, one flowing wave', w: 2160, h: 2880, carousel: 4, more: true, shape: [[36, 48], [36, 48], [36, 48]] },
  { k: 'square', t: 'Square post', s: 'Instagram / Facebook, 1:1', w: 1080, h: 1080, more: true, shape: [[72, 72]] },
  { k: 'custom', t: 'Custom size', s: 'Pixels or millimetres', w: 2160, h: 2880, more: true, custom: true },
];
function relTime(ts) {
  const d = new Date(ts), now = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff <= 0) return T('edited today');
  if (diff === 1) return T('edited yesterday');
  if (diff < 7) return T(`edited ${diff} days ago`);
  return T('edited on') + ' ' + d.toLocaleDateString(LANG === 'nl' ? 'nl-NL' : 'en-GB', { day: 'numeric', month: 'short' });
}
async function newProject(o) {
  await Projects.saveCurrent();
  let page;
  let pages;
  if (o.reel) pages = newReelKit(o);
  else if (o.carousel) page = newCarousel(o.carousel, o.w, o.h, 'c-wave');
  else page = Object.assign(newPage(o.w, o.h, 'frame'), { name: T(o.t) });
  if (!pages) pages = [page];
  if (o.postDate) { pages[0].postDate = o.postDate; pages[0].status = 'todo'; }
  loadProject({ id: uid('j'), name: o.name || T(o.reel ? 'New Reel' : 'New campaign'), pages, images: {} });
  showView('design'); setTool(o.custom ? 'format' : 'templates');
  await Projects.saveCurrent();
}
let homeOthers = false;
function renderHome() {
  const root = $('#view-home'); root.innerHTML = '';
  const h = new Date().getHours();
  const greet = h < 12 ? 'Good morning!' : h < 18 ? 'Good afternoon!' : 'Good evening!';
  const main = el('div', { class: 'home-main' });
  const hero = el('section', { class: 'hero' });
  hero.innerHTML = '<svg viewBox="0 0 1140 196" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="hg" x1="0" x2="1"><stop offset="0" stop-color="#9A6A33"/><stop offset=".55" stop-color="#E0A458"/><stop offset="1" stop-color="#F3D29B"/></linearGradient></defs><path d="M0 0H1140V150C900 120 760 200 520 182S180 150 0 190Z" fill="var(--blue-soft)" opacity=".55"/><path d="M0 190C180 150 280 200 520 182S900 120 1140 150" stroke="url(#hg)" stroke-width="3" fill="none"/></svg>';
  hero.append(el('div', {}, el('h1', {}, T(greet) + ' ' + T('What are we making today?')), el('p', {}, 'Pick what you need. You start with the right size and a house-style template.')));
  main.append(hero);
  main.append(el('div', { id: 'sharedBanner', class: 'sharedbanner hidden' }));
  main.append(el('div', { id: 'updateBanner', class: 'sharedbanner hidden' }));
  const card = (t) => {
    const shape = t.custom ? el('span', { class: 'shape', style: 'align-items:center;color:var(--muted)' }, icon('plus', 34))
      : el('span', { class: 'shape' + (t.print ? ' print' : '') + (t.reel ? ' reel' : '') }, t.shape.map(([w, hh]) => el('span', { style: `width:${w}px;height:${hh}px` })));
    return el('button', { class: 'newcard' + (t.custom ? ' dashed' : '') + (t.more ? ' small' : ''), onclick: () => newProject(t) }, shape, el('span', {}, el('span', { class: 't' }, t.t), el('span', { class: 's' }, t.s)));
  };
  const grid = el('section', { class: 'newgrid main4', 'aria-label': 'New design' }, NEW_TYPES.filter((t) => !t.more).map(card));
  main.append(grid);
  const others = el('section', { class: 'newgrid others' + (homeOthers ? '' : ' hidden'), 'aria-label': 'Other sizes' }, NEW_TYPES.filter((t) => t.more).map(card));
  const ob = el('button', { class: 'link othersbtn', 'aria-expanded': String(homeOthers), onclick: () => { homeOthers = !homeOthers; others.classList.toggle('hidden', !homeOthers); ob.setAttribute('aria-expanded', String(homeOthers)); ob.firstChild.textContent = homeOthers ? '− ' : '+ '; } }, homeOthers ? '− ' : '+ ', el('span', {}, 'Other sizes: carousel, square, custom size'));
  main.append(ob, others);
  const rec = el('section', { class: 'home-sec' });
  rec.append(el('h2', {}, el('span', {}, 'Continue where you left off')));
  const list = Projects.sorted();
  if (!list.length) rec.append(el('p', { class: 'hint' }, 'Your campaigns will show up here.'));
  const rg = el('div', { class: 'recent' });
  for (const pr of list.slice(0, 12)) {
    const n = pr.pages.length;
    const card = el('div', { class: 'rcard' + (pr.id === state.id ? ' current' : ''), role: 'button', tabindex: '0', onclick: async () => { if (await Projects.open(pr.id)) showView('design'); } },
      el('div', { class: 'thumbs' }, pr.pages.slice(0, 3).map((p) => el('img', { src: p.thumb, alt: '' }))),
      el('div', {}, el('div', { class: 'rn', 'data-noi18n': '' }, pr.name), el('div', { class: 'rs' }, T(n === 1 ? '1 design' : `${n} designs`) + ' · ' + relTime(pr.updated))),
      el('button', { class: 'rdel', title: 'Delete this campaign', onclick: async (ev) => {
        ev.stopPropagation();
        if (!confirm(T(`Delete the campaign "${pr.name}"? This can't be undone.`))) return;
        await Projects.remove(pr.id);
        if (pr.id === state.id) { state.id = null; const nx = Projects.sorted()[0]; if (nx) await Projects.open(nx.id); else loadProject({ id: uid('j'), name: T('New campaign'), pages: [Object.assign(newPage(2160, 2880, 'frame'), { name: T('Instagram post') })], images: {} }); }
        renderHome();
      } }, 'Delete'));
    card.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') card.click(); });
    rg.append(card);
  }
  rec.append(rg);
  main.append(rec);
  root.append(main);
  if (window.Shared) Shared.render();
  if (window.Updater) Updater.render();

  // Coming up (from the planner)
  const side = el('aside', { class: 'home-side', 'aria-label': 'Coming up' });
  side.append(el('h2', {}, el('span', {}, 'Coming up'), el('button', { class: 'link', onclick: () => showView('planner') }, 'Open planner')));
  const t0 = new Date(); const todayS = `${t0.getFullYear()}-${String(t0.getMonth() + 1).padStart(2, '0')}-${String(t0.getDate()).padStart(2, '0')}`;
  const ups = Projects.posts().filter((x) => x.page.postDate >= todayS && x.page.status !== 'posted').slice(0, 5);
  for (const { proj, page } of ups) {
    const st = page.status === 'ready' ? el('span', { class: 'st-ready' }, '✓ ', T('Ready to post')) : el('span', { class: 'st-todo' }, 'To do');
    side.append(el('button', { class: 'upcard', onclick: () => openPage(proj.id, page.id) }, el('img', { src: page.thumb, alt: '' }),
      el('div', {}, el('span', { class: 'd' }, (page.postDate === todayS ? T('Today') + ' · ' : '') + fmtDate(page.postDate, { weekday: 'short', day: 'numeric', month: 'short' })), el('span', { class: 'n', 'data-noi18n': '' }, page.name), st)));
  }
  const camps = window.Planner ? Planner.upcomingCampaigns(30) : [];
  for (const c of camps.slice(0, Math.max(0, 5 - ups.length))) {
    side.append(el('button', { class: 'upcard', onclick: () => { showView('planner'); Planner.edit(c.id); } }, el('span', { class: 'ph' }, '+'),
      el('div', {}, el('span', { class: 'd' }, fmtDate(c.date || c.start, { weekday: 'short', day: 'numeric', month: 'short' })), el('span', { class: 'n', 'data-noi18n': '' }, c.title), el('span', { class: 'st-todo' }, 'Not designed yet'))));
  }
  if (!ups.length && !camps.length) side.append(el('p', { class: 'hint' }, 'Nothing planned yet. Give a design a date, or add an idea from the Planner.'));
  side.append(el('div', { class: 'spacer' }));
  const idea = window.Planner ? Planner.nextIdea() : null;
  if (idea) side.append(el('div', { class: 'ideacard' }, el('b', {}, T('Idea') + ': ' + T(idea.title)), el('span', {}, fmtDate(idea.date || idea.start, { day: 'numeric', month: 'long' }) + ' · ' + T(idea.idea)),
    el('button', { class: 'primary', onclick: () => { showView('planner'); Planner.addSuggestion(idea); } }, 'Add to planner')));
  root.append(side);
}

/* ============================== Views, modes and theme ============================== */
let currentView = 'home';
function showView(v) {
  currentView = v;
  document.body.classList.remove('v-home', 'v-design', 'v-planner'); document.body.classList.add('v-' + v);
  for (const k of ['home', 'design', 'planner']) $('#view-' + k).classList.toggle('hidden', k !== v);
  document.querySelectorAll('.mainnav button').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  document.querySelectorAll('.popover').forEach((p) => p.classList.add('hidden'));
  if (v === 'home') Projects.saveCurrent().then(renderHome);
  if (v === 'design') { requestAnimationFrame(() => { fitZoom(); requestRender(); }); }
  if (v === 'planner' && window.Planner) Projects.saveCurrent().then(() => Planner.render());
}
function setPro(on, silent) {
  document.body.classList.toggle('pro', on);
  $('#proSwitch').setAttribute('aria-checked', String(on));
  $('#proState').textContent = T(on ? 'On' : 'Off');
  try { localStorage.setItem('oj-pro', on ? '1' : '0'); } catch (_) { /* */ }
  if (!on && tool === 'layers') setTool('templates');
  renderProps(); renderGuide(); renderTemplates();
  if (on && !silent) toast('All options on: layers and all detailed settings are now visible');
  if (!on && (tool === 'shapes' || tool === 'format')) setTool(tool); // re-highlight "More"
  if (on && tool === 'more') setTool('shapes');
}
function setTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  $('#btnTheme .moon').classList.toggle('hidden', t === 'dark');
  $('#btnTheme .sun').classList.toggle('hidden', t !== 'dark');
  $('#setTheme').value = t;
  try { localStorage.setItem('oj-theme', t); } catch (_) { /* */ }
}

/* ============================== Wiring ============================== */
function wireUI() {
  document.querySelectorAll('.rail button[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  document.querySelectorAll('.mainnav button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
  $('#brandLogo').onclick = () => showView('home');
  $('#btnUndo').onclick = undo; $('#btnRedo').onclick = redo;
  $('#zoomIn').onclick = () => { zoom = clamp(zoom * 1.2, 0.05, 4); applyZoom(); };
  $('#zoomOut').onclick = () => { zoom = clamp(zoom / 1.2, 0.05, 4); applyZoom(); };
  $('#zoomFit').onclick = fitZoom;
  $('#fmtChip').onclick = () => setTool('format');
  $('#showSafe').onchange = (ev) => { showSafe = ev.target.checked; requestRender(); };
  $('#projName').addEventListener('input', (ev) => { state.name = ev.target.value; state.pristine = false; autosave(); });
  const pop = (btn, menu) => { $(btn).onclick = (ev) => { ev.stopPropagation(); const m = $(menu); const was = m.classList.contains('hidden'); document.querySelectorAll('.popover').forEach((p) => p.classList.add('hidden')); m.classList.toggle('hidden', !was); }; };
  pop('#btnExport', '#exportMenu'); pop('#btnSettings', '#settingsMenu');
  $('#expMore .more-toggle').onclick = (ev) => { const on = $('#expMore').classList.toggle('open'); ev.currentTarget.setAttribute('aria-expanded', String(on)); };
  // "Download all pages" only makes sense when the campaign has more than one page
  $('#btnExport').addEventListener('click', () => $('#btnExportAll').classList.toggle('hidden', state.pages.length < 2 && !document.body.classList.contains('pro')));
  document.addEventListener('click', (ev) => { if (!ev.target.closest('.popwrap')) document.querySelectorAll('.popover').forEach((p) => p.classList.add('hidden')); });
  $('#btnExport').addEventListener('click', () => {
    const p = cur(), note = $('#expNote'); if (!p || !note) return;
    const k = exportScale(p, parseFloat($('#expScale').value));
    note.textContent = p.printScale > 1 ? T(`Print file: ${Math.round(p.w * k)} × ${Math.round(p.h * k)} px at 300 dpi (PNG). You edit a lighter version; the export is made at full quality.`) : '';
  });
  $('#btnExportOne').onclick = () => { $('#exportMenu').classList.add('hidden'); exportPages([cur()]); };
  $('#btnExportAll').onclick = () => { $('#exportMenu').classList.add('hidden'); exportPages(state.pages); };
  $('#btnReelVideo').onclick = () => { if (window.ReelVideo) ReelVideo.open(); };
  $('#btnPreviewVideo').onclick = () => { $('#exportMenu').classList.add('hidden'); if (window.Animate) Animate.preview(cur()); };
  $('#btnExportVideo').onclick = () => { $('#exportMenu').classList.add('hidden'); if (window.Animate) Animate.exportVideo(cur()); };
  $('#btnSave').onclick = () => { $('#settingsMenu').classList.add('hidden'); saveProject(); };
  $('#btnOpen').onclick = () => { $('#settingsMenu').classList.add('hidden'); $('#fileProj').click(); };
  $('#fileProj').onchange = async (ev) => {
    const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
    try {
      const o = JSON.parse(await f.text()); await Projects.saveCurrent();
      o.id = uid('j'); loadProject(o); await Projects.saveCurrent(); showView('design'); toast('Campaign opened');
    } catch (err) { toast(T('Could not open this file: ') + err.message); }
  };
  $('#btnTemplates').onclick = () => { $('#settingsMenu').classList.add('hidden'); MyTemplates.manage = true; showView('design'); setTool('templates'); renderTemplates(); };
  $('#btnNew').onclick = () => { $('#settingsMenu').classList.add('hidden'); showView('home'); };
  $('#proSwitch').onclick = () => setPro(!document.body.classList.contains('pro'));
  $('#btnChat').onclick = () => window.Chat && Chat.toggle();
  $('#btnTheme').onclick = () => setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  $('#setTheme').onchange = (ev) => setTheme(ev.target.value);
  $('#setLang').value = LANG;
  $('#setLang').onchange = async (ev) => {
    await Projects.saveCurrent();
    try { localStorage.setItem('oj-lang', ev.target.value); } catch (_) { /* */ }
    location.reload();
  };
  window.addEventListener('resize', debounce(() => currentView === 'design' && fitZoom(), 150));
  window.addEventListener('beforeunload', () => { Projects.saveCurrent(); });
}

async function loadFonts() {
  const jobs = OJ_ASSETS.fonts.map((f) => {
    const bin = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
    const ff = new FontFace(f.family, bin.buffer, { weight: f.weight, style: f.style });
    document.fonts.add(ff);
    return ff.load().catch((e) => console.warn('font', f.family, e));
  });
  await Promise.all(jobs);
}

async function init() {
  $('#brandLogo').src = OJ_ASSETS.logo;
  let theme = 'light', pro = false;
  try { theme = localStorage.getItem('oj-theme') || 'light'; pro = localStorage.getItem('oj-pro') === '1'; } catch (_) { /* */ }
  setTheme(theme);
  await loadFonts();
  getImg('__logo'); getImg('__logoWhite');
  wireUI();
  await Projects.load();
  let opened = false;
  try {
    // Older versions kept one campaign under "autosave": move it into the campaign list once
    if (!Projects.index.length) {
      const old = await DB.get('autosave');
      if (old) { const o = JSON.parse(old); o.id = uid('j'); loadProject(o); await Projects.saveCurrent(); opened = true; }
    }
    if (!opened) {
      const last = await DB.get('lastProject');
      const id = last && Projects.entry(last) ? last : Projects.sorted()[0]?.id;
      if (id) { const s = await DB.get('proj:' + id); if (s) { loadProject(JSON.parse(s)); opened = true; } }
    }
  } catch (_) { /* no storage available */ }
  if (!opened) loadProject({ pristine: true, id: uid('j'), name: T('New campaign'), pages: [Object.assign(newPage(2160, 2880, 'frame'), { name: T('Instagram post') })], images: {} });
  if (window.MyTemplates) await MyTemplates.init();
  if (window.Captions) await Captions.init();
  if (window.Inbox) await Inbox.init();
  renderTemplates(); renderAdd();
  setPro(pro, true); setTool('templates');
  if (window.Planner) await Planner.init();
  $('#loading').remove();
  showView('home');
  if (window.Shared) Shared.init();
  if (window.Updater) Updater.init();
}
init();
