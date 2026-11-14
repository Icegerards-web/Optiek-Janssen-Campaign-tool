/* Animated export (beta)
 * ------------------------------------------------------------
 * Turns a still design into a 6-second video, so a still post can also be posted as a Reel:
 * the photo slowly zooms in, the waves slide in from their side, and the texts and logo appear
 * one after another.
 *
 * How it works: a video is just many pictures per second. The tool draws the design 30 times a
 * second on an invisible canvas, each time with the waves a bit further in and the texts a bit
 * more visible, and the browser's built-in recorder (MediaRecorder) records that canvas as a video.
 * Recording happens in real time, so it takes 6 seconds; keep the tab open meanwhile.
 * Chrome and Edge make an MP4 (what Instagram wants). Browsers that can only make WebM get a WebM
 * file, which you first open in CapCut (or convert) before posting.
 */
'use strict';
const Animate = (() => {
  const DUR = 6, FPS = 30;
  const ease = (x) => { x = Math.max(0, Math.min(1, x)); return 1 - Math.pow(1 - x, 3); };
  const isLogo = (e) => e.type === 'image' && (e.imgId || '').startsWith('__logo');

  // Draw the page as it looks t seconds into the animation
  function frame(ctx, page, t, S) {
    ctx.save();
    ctx.setTransform(S, 0, 0, S, 0, 0);
    ctx.fillStyle = page.transparent ? '#000000' : (page.bg || '#fff'); ctx.fillRect(0, 0, page.w, page.h);
    const u = Math.min(page.w, page.h) / 1080;
    let ti = 0, li = 0;
    for (const e of page.elements) {
      if (e.hidden) continue;
      let dx = 0, dy = 0, a = 1, x = e;
      if (e.type === 'image' && !isLogo(e)) {
        a = ease(t / 0.6);
        x = Object.assign({}, e, { zoom: (e.zoom || 1) * (1 + 0.06 * t / DUR) }); // slow zoom in
      } else if (e.type === 'wave') {
        const p = ease((t - 0.2) / 0.9), d = (e.depth || 0.2) + 0.06;
        if (e.side === 'top') dy = -(1 - p) * page.h * d; else if (e.side === 'bottom') dy = (1 - p) * page.h * d;
        else if (e.side === 'left') dx = -(1 - p) * page.w * d; else dx = (1 - p) * page.w * d;
      } else if (e.type === 'shape') {
        a = ease((t - 0.8) / 0.6); dy = (1 - a) * 30 * u;
      } else if (e.type === 'text') {
        const p = ease((t - 1.0 - ti * 0.35) / 0.6); ti++;
        a = p; dy = (1 - p) * 40 * u;
      } else if (isLogo(e)) {
        a = ease((t - 1.8 - li * 0.2) / 0.7); li++;
      }
      if (a <= 0) continue;
      ctx.save(); ctx.translate(dx, dy);
      drawElement(ctx, Object.assign({}, x, { opacity: (e.opacity == null ? 1 : e.opacity) * a }), page, S);
      ctx.restore();
    }
    ctx.restore();
  }
  function pickType() {
    const types = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
    return types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
  }
  let busy = false;
  async function exportVideo(page) {
    if (busy) return;
    if (!page) return;
    if (page.slices > 1) return toast('Video export works for single pages, not for carousels');
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return toast('This browser can\'t make videos. Use Chrome or Edge.');
    const mime = pickType();
    const k = Math.min(1, 1080 / Math.min(page.w, page.h));
    const W = Math.round(page.w * k / 2) * 2, H = Math.round(page.h * k / 2) * 2; // video sizes must be even
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d');
    busy = true;
    // make sure every photo is loaded before recording
    for (let i = 0; i < 40 && !Projects.imagesReady(page); i++) await new Promise((r) => setTimeout(r, 100));
    frame(x, page, 0, W / page.w);
    const stream = c.captureStream(FPS);
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 8e6 } : { videoBitsPerSecond: 8e6 });
    const chunks = []; rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
    const done = new Promise((r) => (rec.onstop = r));
    toast(T('Recording the video (6 seconds). Keep this tab open…'));
    rec.start(250);
    const t0 = performance.now();
    await new Promise((resolve) => {
      const step = () => {
        const t = (performance.now() - t0) / 1000;
        frame(x, page, Math.min(t, DUR), W / page.w);
        if (t < DUR + 0.15) requestAnimationFrame(step); else resolve();
      };
      requestAnimationFrame(step);
    });
    rec.stop(); await done; stream.getTracks().forEach((tr) => tr.stop());
    busy = false;
    const type = (rec.mimeType || mime || 'video/webm').split(';')[0], ext = type.includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(chunks, { type });
    download(blob, `${safeName(state.name)}_${state.pages.indexOf(page) + 1}_${safeName(page.name)}_${W}x${H}_video.${ext}`);
    toast(ext === 'mp4' ? 'Video saved to your Downloads folder (MP4). Add music in Instagram when you post it.'
      : 'Video saved as WebM. Instagram doesn\'t take WebM: open it in CapCut first, or use Chrome / Edge for MP4.');
  }
  // A short preview on the page itself, without saving anything
  function preview(page) {
    if (!page || page.slices > 1) return toast('Video export works for single pages, not for carousels');
    const t0 = performance.now();
    const step = () => {
      const t = (performance.now() - t0) / 1000;
      frame(ctx, page, Math.min(t, DUR), 1);
      if (t < DUR && cur() === page) requestAnimationFrame(step); else requestRender();
    };
    requestAnimationFrame(step);
  }
  return { exportVideo, preview, frame };
})();
window.Animate = Animate;
