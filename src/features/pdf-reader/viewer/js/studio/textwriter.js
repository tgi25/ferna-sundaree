// Writing text into a page with real fonts: picks the installed font closest to the original (same family,
// weight and style when possible), falls back per character (e.g. Sinhala → Noto Sans Sinhala), wraps and justifies.
/* global PDFLib */
const L = () => PDFLib;
const SINHALA = /[඀-෿]/;
const fontBytesCache = new Map();   // style key → Promise<{bytes,name}|null>

async function fetchBytes(url) { const r = await fetch(url); return new Uint8Array(await r.arrayBuffer()); }
const NOTO_SINHALA = new URL('../../../lib/fonts/NotoSansSinhala-Regular.ttf', import.meta.url).href;

function stdFontName(style) {
  const { StandardFonts: S } = L();
  const b = style.bold, i = style.italic;
  if (style.mono) return b && i ? S.CourierBoldOblique : b ? S.CourierBold : i ? S.CourierOblique : S.Courier;
  if (style.serif) return b && i ? S.TimesRomanBoldItalic : b ? S.TimesRomanBold : i ? S.TimesRomanItalic : S.TimesRoman;
  return b && i ? S.HelveticaBoldOblique : b ? S.HelveticaBold : i ? S.HelveticaOblique : S.Helvetica;
}

export class FontSet {
  constructor(doc, findFont) {
    this.doc = doc;
    this.findFont = findFont;     // async ({family, baseFont, bold, italic, serif, mono}) → {bytes, name} | null
    this.cache = new Map();
    if (window.fontkit) doc.registerFontkit(window.fontkit);
  }

  key(style) { return [style.family, style.baseFont, !!style.bold, !!style.italic, !!style.serif, !!style.mono].join('|'); }

  async primary(style) {
    const k = 'p|' + this.key(style);
    if (this.cache.has(k)) return this.cache.get(k);
    const p = (async () => {
      if (window.fontkit && this.findFont) {
        const fk = this.key(style);
        if (!fontBytesCache.has(fk)) fontBytesCache.set(fk, this.findFont({ family: style.family, baseFont: style.baseFont, bold: style.bold, italic: style.italic, serif: style.serif, mono: style.mono }).catch(() => null));
        const found = await fontBytesCache.get(fk);
        if (found?.bytes) {
          try { const f = await this.doc.embedFont(found.bytes, { subset: true }); f.__name = found.name; return f; } catch (e) { console.warn('embed failed', found.name, e); }
        }
      }
      return this.doc.embedFont(stdFontName(style));
    })();
    this.cache.set(k, p);
    return p;
  }

  async sinhala() {
    if (!this._si) this._si = fetchBytes(NOTO_SINHALA).then((b) => this.doc.embedFont(b, { subset: false }));
    return this._si;
  }

  async fallback(style) {
    const k = 'f|' + (style.bold ? 'b' : '') + (style.serif ? 's' : '');
    if (!this.cache.has(k)) {
      this.cache.set(k, (async () => {
        const found = this.findFont ? await this.findFont({ family: style.serif ? 'DejaVu Serif' : 'Segoe UI', bold: style.bold, serif: style.serif }).catch(() => null) : null;
        if (found?.bytes) { try { return await this.doc.embedFont(found.bytes, { subset: true }); } catch { /* ignore */ } }
        return null;
      })());
    }
    return this.cache.get(k);
  }

  // Split text into [{text, font}] so every character is drawn with a font that has it.
  async segments(text, style) {
    const prim = await this.primary(style);
    const out = [];
    const has = (font, ch) => {
      if (!font) return false;
      const fk = font.embedder?.font;
      if (fk && typeof fk.hasGlyphForCodePoint === 'function') return fk.hasGlyphForCodePoint(ch.codePointAt(0));
      try { font.encodeText(ch); return true; } catch { return false; }
    };
    for (const ch of Array.from(text)) {
      let f = prim;
      if (!has(prim, ch)) {
        if (SINHALA.test(ch) || /[‌‍]/.test(ch)) f = await this.sinhala();
        else { const fb = await this.fallback(style); f = has(fb, ch) ? fb : null; }
      }
      if (!f) { if (has(prim, '?')) f = prim; else continue; }
      const last = out[out.length - 1];
      if (last && last.font === f) last.text += f === prim || has(f, ch) ? ch : '?';
      else out.push({ text: ch, font: f });
    }
    return out;
  }
}

function width(seg, size) {
  try { return seg.font.widthOfTextAtSize(seg.text, size); } catch { return seg.text.length * size * 0.5; }
}

// runs: [{text, style:{size, color:[r,g,b] 0..255, bold, italic, family, baseFont, serif, mono}}]
// frame: {x, x2, y (first baseline), lead, align: 'left'|'center'|'right'|'justify', firstIndent}
// Returns the box of the written text [x1,y1,x2,y2].
export async function drawRuns(page, fonts, runs, frame) {
  const { rgb } = L();
  // tokens: word / space / newline, each with its style
  const toks = [];
  for (const r of runs) {
    const parts = String(r.text).replace(/\r/g, '').split(/(\n| +)/);
    for (const p of parts) {
      if (!p) continue;
      if (p === '\n') toks.push({ nl: true, style: r.style });
      else if (/^ +$/.test(p)) toks.push({ space: true, n: p.length, style: r.style });
      else toks.push({ word: p, style: r.style });
    }
  }
  for (const t of toks) {
    if (t.word) {
      t.segs = await fonts.segments(t.word.replace(/[ﬀ-ﬆ]/g, (c) => c.normalize('NFKC')), t.style);
      t.w = t.segs.reduce((a, s) => a + width(s, t.style.size), 0);
    } else if (t.space) {
      const f = await fonts.primary(t.style);
      let sw;
      try { sw = f.widthOfTextAtSize(' ', t.style.size); } catch { sw = t.style.size * 0.25; }
      t.w = sw * t.n;
    }
  }
  // line breaking
  const lines = [];
  let line = { items: [], w: 0, para: true };
  const avail = (ln) => frame.x2 - frame.x - (ln.para ? frame.firstIndent || 0 : 0);
  const finish = (endPara) => { line.endPara = endPara; trimLine(line); lines.push(line); line = { items: [], w: 0, para: endPara }; };
  for (const t of toks) {
    if (t.nl) { finish(true); continue; }
    if (t.space) { if (line.items.length) { line.items.push(t); line.w += t.w; } continue; }
    if (line.items.length && line.w + t.w > avail(line) + 0.01) finish(false);
    line.items.push(t); line.w += t.w;
  }
  if (line.items.length || !lines.length) finish(true);

  let y = frame.y;
  let minY = y, maxX = frame.x;
  const top = frame.y + (runs[0]?.style.size || 10) * 0.8;
  for (const ln of lines) {
    const indent = ln.para ? frame.firstIndent || 0 : 0;
    const room = avail(ln) - ln.w;
    let x = frame.x + indent;
    let extra = 0;
    const gaps = ln.items.filter((t) => t.space).length;
    if (frame.align === 'center') x += Math.max(0, room / 2);
    else if (frame.align === 'right') x += Math.max(0, room);
    else if (frame.align === 'justify' && !ln.endPara && gaps > 0 && room > 0 && room < ln.w * 0.4) extra = room / gaps;
    const lineSize = Math.max(...ln.items.map((t) => t.style.size), 1);
    for (const t of ln.items) {
      if (t.space) { x += t.w + extra; continue; }
      const c = t.style.color || [0, 0, 0];
      for (const s of t.segs) {
        if (s.text) page.drawText(s.text, { x, y, size: t.style.size, font: s.font, color: rgb(c[0] / 255, c[1] / 255, c[2] / 255) });
        x += width(s, t.style.size);
      }
    }
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y - lineSize * 0.25);
    y -= frame.lead || lineSize * 1.2;
  }
  return [frame.x, minY, Math.max(maxX, frame.x2), top];
}

function trimLine(ln) {
  while (ln.items.length && ln.items[ln.items.length - 1].space) ln.w -= ln.items.pop().w;
  while (ln.items.length && ln.items[0].space) ln.w -= ln.items.shift().w;
}
