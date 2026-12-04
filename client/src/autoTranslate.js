// Translates plain UI text to Hindi in place (text nodes and placeholder/title/aria-label), so every screen is covered
// without wrapping each string in t(). Only exact dictionary matches and a few patterns change; user content stays as typed.
import HI from './hi';
import HI2 from './hi2';

const DICT = { ...HI, ...HI2 };
const PATTERNS = [
  [/^Chat with (.+)$/, (m) => `${m[1]} से चैट`],
  [/^Booking #(\d+)$/, (m) => `बुकिंग #${m[1]}`],
  [/^Hello, (.+?) 👋$/, (m) => `नमस्ते, ${m[1]} 👋`],
  [/^(\d+) visits?$/, (m) => `${m[1]} विज़िट`],
  [/^(\d+) planned$/, (m) => `${m[1]} तय`],
  [/^Rs (\d+) is still due/, (m) => `₹${m[1]} अभी बाकी है`],
];
const ATTRS = ['placeholder', 'title', 'aria-label'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE']);
const textState = new WeakMap();
const attrState = new WeakMap();
let lang = 'en';
let obs = null;
let pending = false;
let applying = false;

function toHi(s) {
  const k = s.trim();
  if (!k) return s;
  if (DICT[k] !== undefined) return s.replace(k, DICT[k]);
  for (const [re, fn] of PATTERNS) { const m = k.match(re); if (m) return s.replace(k, fn(m)); }
  return s;
}

function doText(n) {
  const st = textState.get(n);
  if (lang === 'hi') {
    if (st && n.nodeValue === st.hi) return;
    const en = n.nodeValue;
    const hi = toHi(en);
    if (hi !== en) { textState.set(n, { en, hi }); n.nodeValue = hi; } else textState.delete(n);
  } else if (st) {
    if (n.nodeValue === st.hi) n.nodeValue = st.en;
    textState.delete(n);
  }
}
function doAttrs(el) {
  let m = attrState.get(el);
  for (const a of ATTRS) {
    if (!el.hasAttribute(a)) continue;
    const cur = el.getAttribute(a);
    const st = m && m[a];
    if (lang === 'hi') {
      if (st && cur === st.hi) continue;
      const hi = toHi(cur);
      if (hi !== cur) { if (!m) { m = {}; attrState.set(el, m); } m[a] = { en: cur, hi }; el.setAttribute(a, hi); } else if (st) delete m[a];
    } else if (st) {
      if (cur === st.hi) el.setAttribute(a, st.en);
      delete m[a];
    }
  }
}
function walk(root) {
  if (root.nodeType === 3) { doText(root); return; }
  if (root.nodeType !== 1 || SKIP.has(root.tagName)) return;
  doAttrs(root);
  for (let c = root.firstChild; c; c = c.nextSibling) walk(c);
}
function run() {
  pending = false;
  applying = true;
  walk(document.body);
  obs && obs.takeRecords();
  applying = false;
}
function schedule() { if (!pending && !applying) { pending = true; requestAnimationFrame(run); } }

export function setAutoLang(l) {
  lang = l;
  if (!obs) {
    obs = new MutationObserver(schedule);
    obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  run();
}
