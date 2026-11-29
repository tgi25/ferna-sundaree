// True in-place editing of page content: finds every glyph and image on a page (with its exact position) and
// rewrites the page's content stream — removed text is really removed, not covered.
/* global PDFLib */
import { parseOps, writeOps, num, nameTok, hexStr, tokStr, mul, inv, apply, I } from './content.js';
import { FontInfo, streamBytes, look, numOf, nameValue, arrNums } from './fonts.js';

const L = () => PDFLib;

export function pageResources(page) {
  let node = page.node;
  for (let k = 0; node && k < 50; k++) {
    const r = look(node, 'Resources');
    if (r) return r;
    node = look(node, 'Parent');
  }
  return null;
}

function contentBytes(page) {
  const c = look(page.node, 'Contents');
  if (!c) return new Uint8Array(0);
  if (typeof c.size === 'function') {
    const parts = [];
    for (let i = 0; i < c.size(); i++) parts.push(streamBytes(c.lookup(i)));
    const total = parts.reduce((a, p) => a + p.length + 1, 0);
    const out = new Uint8Array(total);
    let k = 0;
    for (const p of parts) { out.set(p, k); k += p.length; out[k++] = 10; }
    return out;
  }
  return streamBytes(c);
}

const cmykToRgb = (c, m, y, k) => [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];

// ------------------------------------------------------------------ analysis
export class PageModel {
  constructor(doc, index) {
    this.doc = doc;
    this.index = index;
    this.page = doc.getPages()[index];
    this.res = pageResources(this.page);
    this.bytes = contentBytes(this.page);
    this.ops = parseOps(this.bytes);
    this.fonts = new Map();
    this.glyphs = [];
    this.textOps = new Map();   // op index → {kind, elems, Tfs, Th, Tc, Tw, font}
    this.images = [];
    this.forms = [];
    this.vectorPaths = 0;
    this._interpret();
  }

  font(name) {
    if (this.fonts.has(name)) return this.fonts.get(name);
    let fi = null;
    const fd = look(this.res, 'Font');
    const dict = fd ? look(fd, name) : null;
    if (dict) { try { fi = new FontInfo(dict, name); } catch (e) { console.warn('font', name, e); } }
    this.fonts.set(name, fi);
    return fi;
  }

  _interpret() {
    const st = { ctm: I.slice(), fill: [0, 0, 0], fcs: 'DeviceGray', Tc: 0, Tw: 0, Th: 1, TL: 0, font: null, fontName: null, Tfs: 0, Trise: 0, Tr: 0 };
    const stack = [];
    let Tm = I.slice(), Tlm = I.slice();
    let inText = false;
    const ops = this.ops;
    const xo = look(this.res, 'XObject');
    let gid = 0;
    const numArg = (o, k) => (o.args[k] && o.args[k].t === 'num' ? o.args[k].v : 0);

    const showString = (o, oi, bytes, elem) => {
      const f = st.font;
      if (!f) return 0;
      const Tfs = st.Tfs, Th = st.Th;
      let adv = 0;
      const codes = f.codes(bytes);
      for (const c of codes) {
        const w0 = f.width(c.code) / 1000;
        const space = f.isSpace(c.code, c.len) ? st.Tw : 0;
        const tx = (w0 * Tfs + st.Tc + space) * Th;
        // glyph origin in user space
        const trm = mul(mul([Tfs * Th, 0, 0, Tfs, 0, st.Trise], Tm), st.ctm);
        const m2 = mul(Tm, st.ctm);
        const o0 = apply(m2, 0, st.Trise);
        const o1 = apply(m2, tx, st.Trise);
        const asc = f.ascent / 1000, desc = f.descent / 1000;
        const pts = [apply(trm, 0, desc), apply(trm, w0, desc), apply(trm, w0, asc), apply(trm, 0, asc)];
        const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
        const size = Math.hypot(trm[2], trm[3]);
        const dx = o1[0] - o0[0], dy = o1[1] - o0[1];
        const dl = Math.hypot(dx, dy) || 1;
        const up = [trm[2] / (size || 1), trm[3] / (size || 1)];
        const g = {
          id: gid++, op: oi, elem, code: c.code, len: c.len, start: c.start,
          uni: f.unicode(c.code, c.len), x: o0[0], y: o0[1], x2: o1[0], y2: o1[1],
          box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
          size, dir: [dx / dl, dy / dl], up, tx, font: f, fontName: st.fontName, Tfs, Th,
          color: st.fill.slice(), invisible: st.Tr === 3 || st.Tr === 7
        };
        g.space = g.uni ? /^\s+$/.test(g.uni) : f.isSpace(c.code, c.len);
        this.glyphs.push(g);
        elem.glyphs.push(g);
        Tm = mul([1, 0, 0, 1, tx, 0], Tm);
        adv += tx;
      }
      return adv;
    };
    const showOp = (o, oi, kind, arr) => {
      const rec = { kind, elems: [], Tfs: st.Tfs, Th: st.Th, Tc: st.Tc, Tw: st.Tw, font: st.font, fontName: st.fontName };
      for (const it of arr) {
        if (it.t === 'str' || it.t === 'hex') {
          const elem = { t: 'str', bytes: it.v, glyphs: [] };
          rec.elems.push(elem);
          showString(o, oi, it.v, elem);
        } else if (it.t === 'num') {
          rec.elems.push({ t: 'num', v: it.v });
          Tm = mul([1, 0, 0, 1, -(it.v / 1000) * st.Tfs * st.Th, 0], Tm);
        }
      }
      this.textOps.set(oi, rec);
    };

    for (let oi = 0; oi < ops.length; oi++) {
      const o = ops[oi];
      switch (o.op) {
        case 'q': stack.push({ ...st, ctm: st.ctm.slice(), fill: st.fill.slice() }); break;
        case 'Q': if (stack.length) Object.assign(st, stack.pop()); break;
        case 'cm': if (o.args.length >= 6) st.ctm = mul(o.args.slice(0, 6).map((a) => a.v || 0), st.ctm); break;
        case 'g': st.fill = [numArg(o, 0), numArg(o, 0), numArg(o, 0)]; st.fcs = 'DeviceGray'; break;
        case 'rg': st.fill = [numArg(o, 0), numArg(o, 1), numArg(o, 2)]; st.fcs = 'DeviceRGB'; break;
        case 'k': st.fill = cmykToRgb(numArg(o, 0), numArg(o, 1), numArg(o, 2), numArg(o, 3)); st.fcs = 'DeviceCMYK'; break;
        case 'cs': st.fcs = o.args[0]?.v || 'DeviceGray'; st.fill = [0, 0, 0]; break;
        case 'sc': case 'scn': {
          const n = o.args.filter((a) => a.t === 'num').map((a) => a.v);
          if (n.length === 1) st.fill = [n[0], n[0], n[0]];
          else if (n.length === 3) st.fill = n;
          else if (n.length === 4) st.fill = cmykToRgb(...n);
          break;
        }
        case 'BT': inText = true; Tm = I.slice(); Tlm = I.slice(); break;
        case 'ET': inText = false; break;
        case 'Tf': {
          st.fontName = o.args[0]?.v;
          st.font = this.font(st.fontName);
          st.Tfs = numArg(o, 1);
          break;
        }
        case 'Tc': st.Tc = numArg(o, 0); break;
        case 'Tw': st.Tw = numArg(o, 0); break;
        case 'Tz': st.Th = numArg(o, 0) / 100; break;
        case 'TL': st.TL = numArg(o, 0); break;
        case 'Ts': st.Trise = numArg(o, 0); break;
        case 'Tr': st.Tr = numArg(o, 0); break;
        case 'Td': Tlm = mul([1, 0, 0, 1, numArg(o, 0), numArg(o, 1)], Tlm); Tm = Tlm.slice(); break;
        case 'TD': st.TL = -numArg(o, 1); Tlm = mul([1, 0, 0, 1, numArg(o, 0), numArg(o, 1)], Tlm); Tm = Tlm.slice(); break;
        case 'Tm': Tlm = o.args.slice(0, 6).map((a) => a.v || 0); Tm = Tlm.slice(); break;
        case 'T*': Tlm = mul([1, 0, 0, 1, 0, -st.TL], Tlm); Tm = Tlm.slice(); break;
        case 'Tj': showOp(o, oi, 'Tj', o.args.slice(-1)); break;
        case 'TJ': showOp(o, oi, 'TJ', o.args[o.args.length - 1]?.t === 'arr' ? o.args[o.args.length - 1].v : []); break;
        case "'": Tlm = mul([1, 0, 0, 1, 0, -st.TL], Tlm); Tm = Tlm.slice(); showOp(o, oi, "'", o.args.slice(-1)); break;
        case '"': st.Tw = numArg(o, 0); st.Tc = numArg(o, 1); Tlm = mul([1, 0, 0, 1, 0, -st.TL], Tlm); Tm = Tlm.slice(); showOp(o, oi, '"', o.args.slice(-1)); break;
        case 'Do': {
          const name = o.args[0]?.v;
          const x = xo ? look(xo, name) : null;
          const sub = x ? nameValue(look(x.dict || x, 'Subtype')) : null;
          const quad = [apply(st.ctm, 0, 0), apply(st.ctm, 1, 0), apply(st.ctm, 1, 1), apply(st.ctm, 0, 1)];
          const xs = quad.map((p) => p[0]), ys = quad.map((p) => p[1]);
          const rec = { op: oi, name, ctm: st.ctm.slice(), quad, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
          if (sub === 'Image') this.images.push(rec);
          else if (sub === 'Form') this.forms.push(rec);
          break;
        }
        case 'BI': {
          const quad = [apply(st.ctm, 0, 0), apply(st.ctm, 1, 0), apply(st.ctm, 1, 1), apply(st.ctm, 0, 1)];
          const xs = quad.map((p) => p[0]), ys = quad.map((p) => p[1]);
          this.images.push({ op: oi, inline: true, ctm: st.ctm.slice(), quad, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
          break;
        }
        case 're': case 'm': this.vectorPaths++; break;
        default: break;
      }
    }
    void inText;
  }

  // Text of the page as lines → paragraphs ("blocks"), for editing. Only upright, visible text.
  blocks() {
    if (this._blocks) return this._blocks;
    const gl = this.glyphs.filter((g) => !g.invisible && Math.abs(g.dir[1]) < 0.05 && g.dir[0] > 0 && g.size > 0.5);
    // lines: same baseline, close horizontally
    const sorted = gl.slice().sort((a, b) => (Math.abs(a.y - b.y) > Math.min(a.size, b.size) * 0.35 ? b.y - a.y : a.x - b.x));
    const lines = [];
    for (const g of sorted) {
      let L = null;
      for (let k = lines.length - 1; k >= 0 && k >= lines.length - 4; k--) {
        const c = lines[k];
        if (Math.abs(c.y - g.y) < Math.max(c.size, g.size) * 0.35 && g.x >= c.x - 0.5 && g.x - c.x2 < Math.max(c.size, g.size) * 1.6 && g.x - c.x2 > -Math.max(c.size, g.size) * 0.6) { L = c; break; }
      }
      if (!L) { L = { glyphs: [], y: g.y, x: g.x, x2: g.x2, size: g.size }; lines.push(L); }
      L.glyphs.push(g);
      L.x2 = Math.max(L.x2, g.x2);
      L.size = Math.max(L.size, g.size);
    }
    for (const L of lines) {
      L.glyphs.sort((a, b) => a.x - b.x);
      let text = '';
      let prev = null;
      L.runs = [];
      for (const g of L.glyphs) {
        let ch = g.uni || '';
        if (prev && !g.space && !prev.space) {
          const gap = g.x - prev.x2;
          if (gap > g.size * 0.16 && !text.endsWith(' ')) { text += ' '; pushRun(L, prev, ' '); }
        }
        if (g.space && text.endsWith(' ')) ch = '';
        text += ch;
        pushRun(L, g, ch);
        prev = g;
      }
      L.text = text.replace(/\s+$/, '');
      L.box = union(L.glyphs.map((g) => g.box));
      L.missing = L.glyphs.filter((g) => !g.uni && !g.space).length;
    }
    // paragraphs
    lines.sort((a, b) => b.y - a.y || a.x - b.x);
    const blocks = [];
    for (const Lr of lines) {
      if (!Lr.text.trim()) continue;
      let B = null;
      for (const c of blocks) {
        const last = c.lines[c.lines.length - 1];
        const gap = last.y - Lr.y;
        const sameSize = Math.abs(last.size - Lr.size) < Math.max(last.size, Lr.size) * 0.18;
        const overlap = Math.min(c.x2, Lr.x2) - Math.max(c.x, Lr.x);
        const lineGapOk = gap > last.size * 0.6 && gap < last.size * 1.75 && (!c.lead || Math.abs(gap - c.lead) < last.size * 0.35);
        if (sameSize && lineGapOk && overlap > Math.min(c.x2 - c.x, Lr.x2 - Lr.x) * 0.5 && Math.abs(Lr.x - c.x) < Lr.size * 4) {
          B = c; c.lead ||= gap; break;
        }
      }
      if (!B) { B = { lines: [], x: Lr.x, x2: Lr.x2, lead: 0 }; blocks.push(B); }
      B.lines.push(Lr);
      B.x = Math.min(B.x, Lr.x);
      B.x2 = Math.max(B.x2, Lr.x2);
    }
    blocks.forEach((B, k) => {
      B.id = k;
      B.box = union(B.lines.map((l) => l.box));
      B.glyphs = B.lines.flatMap((l) => l.glyphs);
      B.size = median(B.lines.map((l) => l.size));
      B.lead = B.lead || B.size * 1.2;
      B.text = B.lines.map((l) => l.text).join('\n');
      // justified: interior lines end at the same right edge
      const inner = B.lines.slice(0, -1);
      B.justified = inner.length >= 1 && inner.every((l) => Math.abs(l.x2 - B.x2) < B.size * 0.35) && B.lines.length >= 2;
      B.align = B.justified ? 'justify' : (B.lines.length >= 2 && B.lines.every((l) => Math.abs((l.x + l.x2) / 2 - (B.x + B.x2) / 2) < B.size * 0.5) && B.lines.some((l) => l.x - B.x > B.size)) ? 'center' : 'left';
      B.firstIndent = B.lines.length > 1 ? Math.max(0, B.lines[0].x - Math.min(...B.lines.slice(1).map((l) => l.x))) : 0;
      B.style = dominantStyle(B.glyphs);
      B.editable = B.glyphs.filter((g) => !g.uni && !g.space).length <= B.glyphs.length * 0.1;
    });
    this._blocks = blocks;
    return blocks;
  }

  // ---------------------------------------------------------------- editing
  // Remove the glyphs whose ids are in `ids` (a Set). Their advances are kept, so nothing else moves.
  removeGlyphs(ids) {
    for (const [oi, rec] of this.textOps) {
      if (!rec.elems.some((e) => e.t === 'str' && e.glyphs.some((g) => ids.has(g.id)))) continue;
      const parts = [];
      const scale = rec.Tfs * rec.Th;
      let pendingNum = 0;
      const flushNum = () => { if (Math.abs(pendingNum) > 1e-6) parts.push(num(pendingNum)); pendingNum = 0; };
      for (const e of rec.elems) {
        if (e.t === 'num') { pendingNum += e.v; continue; }
        let seg = [];
        const flushSeg = () => { if (seg.length) { flushNum(); parts.push(hexStr(Uint8Array.from(seg))); seg = []; } };
        for (const g of e.glyphs) {
          if (ids.has(g.id)) {
            flushSeg();
            if (scale) pendingNum += -g.tx * 1000 / scale;
          } else {
            seg.push(...e.bytes.subarray(g.start, g.start + g.len));
          }
        }
        flushSeg();
      }
      flushNum();
      let pre = '';
      if (rec.kind === "'") pre = 'T* ';
      else if (rec.kind === '"') pre = `${num(rec.Tw)} Tw ${num(rec.Tc)} Tc T* `;
      this.ops[oi].replace = pre + (parts.length ? `[${parts.join(' ')}] TJ` : '');
    }
  }

  removeOp(oi) { this.ops[oi].replace = ''; }

  // Move/resize an image to a new box [x1,y1,x2,y2] (user space), keeping its orientation
  placeImage(img, box) {
    const o = this.ops[img.op];
    const [x1, y1, x2, y2] = box;
    const [ox1, oy1, ox2, oy2] = img.box;
    // map old box → new box, applied after the image's own matrix
    const sx = (x2 - x1) / ((ox2 - ox1) || 1), sy = (y2 - y1) / ((oy2 - oy1) || 1);
    const T = [sx, 0, 0, sy, x1 - ox1 * sx, y1 - oy1 * sy];
    const M = mul(mul(img.ctm, T), inv(img.ctm)); // CTM' = img.ctm × T  ⇒ cm M with M × img.ctm = img.ctm × T
    const body = this.bytes.subarray(o.s, o.e);
    const raw = o.replace != null ? o.replace : new TextDecoder('latin1').decode(body);
    o.replace = `q ${M.map(num).join(' ')} cm ${raw} Q`;
  }

  // Write the modified content back; `extra` is appended in default user space.
  commit(extra = '') {
    const { PDFName } = L();
    const changed = this.ops.some((o) => o.replace != null) || extra;
    if (!changed) return false;
    const body = writeOps(this.bytes, this.ops);
    const enc = new TextEncoder();
    const pre = enc.encode('q\n'), post = enc.encode('\nQ\n' + (extra || ''));
    const all = new Uint8Array(pre.length + body.length + post.length);
    all.set(pre, 0); all.set(body, pre.length); all.set(post, pre.length + body.length);
    const ctx = this.doc.context;
    const stream = ctx.flateStream(all);
    this.page.node.set(PDFName.of('Contents'), ctx.register(stream));
    // make sure the page has its own Resources dict (it may have been inherited)
    if (!this.page.node.get(PDFName.of('Resources')) && this.res) this.page.node.set(PDFName.of('Resources'), this.res);
    return true;
  }
}

function pushRun(L, g, ch) {
  if (!ch) return;
  const key = styleKey(g);
  const last = L.runs[L.runs.length - 1];
  if (last && last.key === key) last.text += ch;
  else L.runs.push({ key, text: ch, style: styleOf(g) });
}
export function styleOf(g) {
  const f = g.font;
  return {
    family: f?.family || 'Times', bold: !!f?.bold, italic: !!f?.italic, serif: !!f?.serif, mono: !!f?.mono,
    size: Math.round(g.size * 10) / 10, color: g.color.map((c) => Math.round(Math.max(0, Math.min(1, c)) * 255)),
    baseFont: f?.baseFont || ''
  };
}
function styleKey(g) { const s = styleOf(g); return [s.family, s.bold, s.italic, s.size, s.color.join(',')].join('|'); }
function dominantStyle(glyphs) {
  const count = new Map();
  for (const g of glyphs) { if (g.space) continue; const k = styleKey(g); count.set(k, (count.get(k) || 0) + 1); }
  let best = null, n = -1;
  for (const [k, c] of count) if (c > n) { n = c; best = k; }
  const g = glyphs.find((x) => styleKey(x) === best) || glyphs[0];
  return g ? styleOf(g) : { family: 'Times', bold: false, italic: false, serif: true, mono: false, size: 11, color: [0, 0, 0] };
}
export function union(boxes) {
  if (!boxes.length) return [0, 0, 0, 0];
  return [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
}
function median(a) { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)] || 10; }

export { tokStr, nameTok, arrNums, numOf };

// Is a hyphen at the end of a line part of the word ("population-based") rather than hyphenation ("popu-lation")?
const COMPOUND = new Set(['based', 'like', 'free', 'aware', 'specific', 'wise', 'level', 'scale', 'time', 'world', 'oriented', 'driven', 'related',
  'dependent', 'independent', 'defined', 'known', 'wide', 'term', 'order', 'step', 'making', 'end', 'art', 'the', 'of', 'in', 'to', 'up', 'out', 'off',
  'sized', 'grained', 'tuned', 'trained', 'learning', 'agnostic', 'friendly', 'intensive', 'efficient', 'sensitive', 'centric', 'centred', 'centered',
  'resolution', 'dimensional', 'class', 'quality', 'value', 'valued', 'source', 'party', 'step', 'shot', 'source', 'domain', 'task', 'head', 'off',
  'year', 'old', 'author', 'reviewed', 'blind', 'specific', 'only', 'cost', 'effective', 'risk', 'rich', 'poor', 'fold', 'layer', 'hoc', 'priori',
  'posteriori', 'facto', 'vis', 'versa', 'à', 'part', 'way', 'case', 'point', 'line', 'hand', 'house']);
export function keepLineHyphen(left, right) {
  const r = String(right || '').toLowerCase().replace(/[^\p{L}].*$/u, '');
  if (!r) return true;
  if (COMPOUND.has(r)) return true;
  if (/^[A-Z0-9]/.test(right)) return true;      // "COVID-19", "Fig-", names
  if (/(^|[^\p{L}])(non|co|re|pre|post|anti|multi|semi|self|cross|inter|intra|sub|super|ultra|well|high|low|long|short|real|large|small|state|data|user|end)$/iu.test(left || '')) return true;
  return false;
}

// A block as a list of characters [{ch, style, g}] in reading order, lines joined the way the text editor joins them
// (TeX line-end hyphens removed, a space between lines). g = the glyph (null for added spaces).
export function blockChars(block) {
  const out = [];
  const latex = /^(CM|LM|SF|EC)|LMRoman|Latin Modern/i.test(block.style.baseFont || block.style.family);
  block.lines.forEach((ln, k) => {
    const gl = ln.glyphs;
    let prev = null;
    const lineChars = [];
    for (const g of gl) {
      if (prev && !g.space && !prev.space && g.x - prev.x2 > g.size * 0.16) lineChars.push({ ch: ' ', style: styleOf(prev), g: null });
      const u = (g.uni || '').replace(/[ﬀ-ﬆ]/g, (c) => c.normalize('NFKC'));
      if (g.space) { if (!lineChars.length || lineChars[lineChars.length - 1].ch === ' ') { prev = g; continue; } lineChars.push({ ch: ' ', style: styleOf(g), g }); }
      else for (const ch of Array.from(u)) lineChars.push({ ch, style: styleOf(g), g });
      prev = g;
    }
    while (lineChars.length && lineChars[lineChars.length - 1].ch === ' ') lineChars.pop();
    const next = block.lines[k + 1];
    if (next) {
      const last = lineChars[lineChars.length - 1];
      const txt = lineChars.map((c) => c.ch).join('');
      const lm = /([\p{L}]+)-$/u.exec(txt);
      if (last && lm && /^[a-z]/.test(next.text) && (latex || block.justified) && !keepLineHyphen(lm[1], next.text)) lineChars.pop();
      else if (last && last.ch !== '-') lineChars.push({ ch: ' ', style: last.style, g: null });
    }
    out.push(...lineChars);
  });
  return out;
}

// [{ch, style}] → [{text, style}]
export function charsToRuns(chars) {
  const runs = [];
  for (const c of chars) {
    const last = runs[runs.length - 1];
    if (last && JSON.stringify(last.style) === JSON.stringify(c.style)) last.text += c.ch;
    else runs.push({ text: c.ch, style: c.style });
  }
  return runs;
}
