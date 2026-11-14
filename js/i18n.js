/* Language (Dutch / English)
 * ------------------------------------------------------------
 * The tool is written in English. When Dutch is chosen, every piece of text that appears
 * on screen is looked up in the word list below (NL) and swapped for its Dutch version.
 * A "watcher" (MutationObserver) does this automatically for every new button or label the
 * tool draws, so the rest of the code doesn't need to know about languages at all.
 * Text you type yourself (campaign names, texts in designs) is never translated.
 * The language is chosen in the menu (top right) and remembered on this computer.
 */
'use strict';
let LANG = 'nl';
try { LANG = localStorage.getItem('oj-lang') || ((navigator.language || 'nl').toLowerCase().startsWith('nl') ? 'nl' : 'en'); } catch (_) { /* */ }
document.documentElement.lang = LANG;

const NL = {}; // filled in i18n-nl.js
const NL_PATTERNS = []; // [regex, replacement] for texts with numbers or names in them

function T(s) {
  if (LANG === 'en' || s == null) return s;
  const str = String(s);
  const m = str.match(/^(\s*)([\s\S]*?)(\s*)$/);
  const core = m[2];
  if (!core) return str;
  if (Object.prototype.hasOwnProperty.call(NL, core)) return m[1] + NL[core] + m[3];
  for (const [re, rep] of NL_PATTERNS) {
    if (re.test(core)) return m[1] + core.replace(re, typeof rep === 'function' ? rep : (...a) => rep.replace(/\$(\d)/g, (_, i) => T(a[+i]))) + m[3];
  }
  return str;
}

(function watch() {
  if (LANG === 'en') return;
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA']);
  const skip = (node) => { for (let n = node; n && n.nodeType === 1; n = n.parentNode) { if (SKIP.has(n.tagName) || n.hasAttribute('data-noi18n')) return true; } return false; };
  const ATTRS = ['title', 'placeholder', 'aria-label'];
  function fixText(t) {
    if (!t.parentNode || skip(t.parentNode)) return;
    const v = t.nodeValue; if (!v || !/[A-Za-z]/.test(v)) return;
    const n = T(v); if (n !== v) t.nodeValue = n;
  }
  function fixEl(e) {
    if (e.hasAttribute && e.hasAttribute('data-noi18n')) return;
    for (const a of ATTRS) { const v = e.getAttribute && e.getAttribute(a); if (v) { const n = T(v); if (n !== v) e.setAttribute(a, n); } }
  }
  function walk(root) {
    if (root.nodeType === 3) return fixText(root);
    if (root.nodeType !== 1 || skip(root)) return;
    fixEl(root);
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.nodeType === 1 && (SKIP.has(n.tagName) || n.hasAttribute('data-noi18n')) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    let n; while ((n = tw.nextNode())) { if (n.nodeType === 3) fixText(n); else fixEl(n); }
  }
  const obs = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'childList') m.addedNodes.forEach(walk);
      else if (m.type === 'characterData') fixText(m.target);
      else if (m.type === 'attributes') fixEl(m.target);
    }
  });
  const start = () => { walk(document.body); obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS }); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
