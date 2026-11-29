// Clean text from a selection, whatever made the PDF (LaTeX, Word, LibreOffice, browsers, scanners with OCR):
// words are separated by exactly one space (from their positions, not from what the file happens to contain),
// lines of one paragraph are joined, hyphenation at line ends is removed (unless the hyphen is part of the word),
// ligatures (ﬁ, ﬂ, ﬀ…) become plain letters, and paragraphs, columns and pages are kept apart.
import { app } from './index.js';
import { keepLineHyphen } from './pageedit.js';

const OPENERS = /^[([{“‘«¿¡]$/;
const CLOSERS = /^[)\]}.,;:!?%”’»…]/;
const LIG = /[ﬀ-ﬆ]/g;

export function install() {
  window.__studioSelText = (range) => cleanText(range);
  document.addEventListener('copy', (e) => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    const r = sel.getRangeAt(0);
    const anc = r.commonAncestorContainer;
    const node = anc.nodeType === 1 ? anc : anc.parentElement;
    if (!node?.closest?.('#viewer')) return;
    const t = cleanText(r);
    if (!t) return;
    e.clipboardData.setData('text/plain', t);
    e.preventDefault();
  });
}

function pieces(range) {
  const root = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
  const scope = root.closest?.('#viewer') || root;
  const w = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('.textLayer') && range.intersectsNode(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT)
  });
  const out = [];
  for (let n; (n = w.nextNode());) {
    let s = 0, e = n.length;
    if (n === range.startContainer) s = range.startOffset;
    if (n === range.endContainer) e = range.endOffset;
    if (s >= e) continue;
    const text = n.data.slice(s, e);
    if (!text) continue;
    const r = document.createRange();
    r.setStart(n, s); r.setEnd(n, e);
    const rects = [...r.getClientRects()].filter((x) => x.width > 0 && x.height > 0);
    if (!rects.length) continue;
    const b = rects.reduce((a, x) => ({ left: Math.min(a.left, x.left), right: Math.max(a.right, x.right), top: Math.min(a.top, x.top), bottom: Math.max(a.bottom, x.bottom) }), { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity });
    const page = n.parentElement.closest('.page');
    out.push({ text, ...b, h: b.bottom - b.top, page });
  }
  return out;
}

export function cleanText(range) {
  const ps = pieces(range);
  if (!ps.length) return range.toString();
  // lines
  const lines = [];
  for (const p of ps) {
    const L = lines[lines.length - 1];
    const sameLine = L && L.page === p.page && Math.abs((L.top + L.bottom) / 2 - (p.top + p.bottom) / 2) < Math.min(L.h, p.h) * 0.55 && p.left > L.left - 2 && p.left - L.right < Math.max(L.h, p.h) * 3;
    if (sameLine) {
      const gap = p.left - L.right;
      const t = p.text;
      const needSpace = gap > Math.min(L.h, p.h) * 0.17 && !/\s$/.test(L.text) && !/^\s/.test(t) && !CLOSERS.test(t.trim()) && !OPENERS.test(L.text.trim().slice(-1));
      // a space piece of its own (exact word positions) may overlap the next word by a pixel: keep it
      const tooMuch = /\s$/.test(L.text) && ((gap < -0.5 && !(L.wsPiece && gap > -0.5 * p.h)) || CLOSERS.test(t.trim()));
      if (tooMuch) L.text = L.text.replace(/\s+$/, '');
      L.text += (needSpace ? ' ' : '') + t;
      L.right = Math.max(L.right, p.right); L.top = Math.min(L.top, p.top); L.bottom = Math.max(L.bottom, p.bottom);
      L.h = Math.max(L.h, p.h);
      L.wsPiece = !t.trim();
    } else lines.push({ ...p, wsPiece: !p.text.trim() });
  }
  for (const L of lines) L.text = L.text.replace(/[ \t ]+/g, ' ').replace(/\s+([.,;:!?)\]}”’»])/g, '$1').replace(/([([{“‘«])\s+/g, '$1').trim();
  // paragraphs: join lines that continue each other
  const maxRight = Math.max(...lines.map((l) => l.right));
  const pageText = pageWords();
  let out = '';
  lines.forEach((L, k) => {
    if (k === 0) { out = L.text; return; }
    const P = lines[k - 1];
    const lead = L.top - P.top;
    const newPage = L.page !== P.page;
    const newColumn = L.top < P.top - P.h * 0.5 || Math.abs(L.left - P.left) > Math.max(P.h, L.h) * 8;
    const bigGap = lead > Math.max(P.h, L.h) * 1.9;
    const shortPrev = P.right < maxRight - Math.max(P.h, L.h) * 4 && !newColumn;
    const indent = L.left - P.left > L.h * 0.8 && L.left - P.left < L.h * 6;
    const bullet = /^([•▪◦\-–*]|\d+[.)]|[a-z][.)])\s/.test(L.text);
    const paragraph = (bigGap || shortPrev || indent || bullet || /[.:!?]["”’)]?$/.test(P.text) && shortPrev) && !(newPage && !bigGap && !/[.:!?]$/.test(P.text));
    if (paragraph && !newPage) { out += '\n' + L.text; return; }
    if (paragraph && newPage && /[.:!?]["”’)]?$/.test(P.text)) { out += '\n' + L.text; return; }
    // same paragraph: join; a hyphen at the end of a line is hyphenation unless the hyphenated word exists elsewhere
    const m = /([\p{L}]+)-$/u.exec(out);
    const n = /^([\p{Ll}][\p{L}]*)/u.exec(L.text);
    if (m && n) {
      const joined = m[1] + n[1], hyph = m[1] + '-' + n[1];
      const keep = (pageText.has(hyph.toLowerCase()) && !pageText.has(joined.toLowerCase())) || (!pageText.has(joined.toLowerCase()) && keepLineHyphen(m[1], n[1]));
      out = keep ? out + L.text : out.slice(0, -1) + L.text;
    } else if (/[‐­]$/.test(out)) out = out.slice(0, -1) + L.text;
    else out += ' ' + L.text;
  });
  return out.replace(LIG, (c) => c.normalize('NFKC')).replace(/­/g, '');
}

// Words of the current page that contain a hyphen (to tell "population-based" from "popu-lation")
let wordCache = { key: null, set: new Set() };
function pageWords() {
  const v = app?.viewer;
  if (!v) return new Set();
  const key = (app.state.viewKey || '') + ':' + v.current;
  if (wordCache.key === key) return wordCache.set;
  const set = new Set();
  const lines = app.doctext?.lineCache?.get(v.current) || [];
  for (const l of lines) {
    for (const w of l.text.toLowerCase().split(/[^\p{L}\-]+/u)) if (w.length > 2) set.add(w);
    // words split at the end of a line don't count
  }
  wordCache = { key, set };
  app.doctext?.pageLines?.(v.current);
  return set;
}
