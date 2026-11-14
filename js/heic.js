/* iPhone photos (HEIC)
 * ------------------------------------------------------------
 * iPhones save photos as HEIC. Most browsers (Chrome, Edge) can't open that format, so the tool
 * turns each HEIC photo into a normal JPG on your own computer before using it. Nothing is uploaded.
 *
 * 1. First it simply tries to open the photo: Safari, and some computers with the HEIF extension,
 *    can open HEIC themselves.
 * 2. If that fails, it loads the small converter in js/vendor/heic2any.min.js (only the first time a
 *    HEIC photo shows up, because it's a large file) and lets it do the conversion.
 */
'use strict';
const HEIC = (() => {
  let loading = null;
  function loadConverter() {
    if (window.heic2any) return Promise.resolve(true);
    if (!loading) loading = new Promise((res) => {
      const s = document.createElement('script'); s.src = 'js/vendor/heic2any.min.js';
      s.onload = () => res(!!window.heic2any); s.onerror = () => { loading = null; res(false); };
      document.head.append(s);
    });
    return loading;
  }
  const jpgName = (n) => (n || 'photo').replace(/\.(heic|heif)$/i, '') + '.jpg';
  async function nativeJpeg(file) {
    try {
      const bmp = await createImageBitmap(file);
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      c.getContext('2d').drawImage(bmp, 0, 0);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
      return blob ? new File([blob], jpgName(file.name), { type: 'image/jpeg' }) : null;
    } catch (_) { return null; }
  }
  async function toJpeg(file) {
    const n = await nativeJpeg(file); if (n) return n;
    toast(T('Converting iPhone photo (HEIC)…'));
    if (!(await loadConverter())) { toast('This iPhone photo (HEIC) can\'t be opened here. Export it as JPG first.'); return null; }
    try {
      let out = await window.heic2any({ blob: file, toType: 'image/jpeg', quality: 0.92 });
      if (Array.isArray(out)) out = out[0]; // "live" photos can hold several pictures: take the first
      return new File([out], jpgName(file.name), { type: 'image/jpeg' });
    } catch (_) { toast('This iPhone photo (HEIC) could not be converted. Export it as JPG first.'); return null; }
  }
  return { toJpeg };
})();
window.HEIC = HEIC;
