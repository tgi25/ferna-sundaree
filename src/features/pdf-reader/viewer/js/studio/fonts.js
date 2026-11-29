// Font information needed to place and edit text: code lengths, glyph widths, Unicode, style.
/* global PDFLib */
import { Lexer } from './content.js';

const L = () => PDFLib;

export function streamBytes(obj) {
  const { PDFRawStream, decodePDFRawStream } = L();
  if (!obj) return new Uint8Array(0);
  if (obj instanceof PDFRawStream) {
    try { return decodePDFRawStream(obj).decode(); } catch { return obj.getContents(); }
  }
  if (typeof obj.getUnencodedContents === 'function') return obj.getUnencodedContents();
  if (typeof obj.getContents === 'function') return obj.getContents();
  return new Uint8Array(0);
}

export function look(dict, key) {
  if (!dict || typeof dict.lookup !== 'function') return undefined;
  try { return dict.lookup(L().PDFName.of(key)); } catch { return undefined; }
}
export const numOf = (o, d = 0) => (o && typeof o.asNumber === 'function' ? o.asNumber() : d);
export function nameValue(o) {
  if (!o) return null;
  if (o instanceof L().PDFName) return o.decodeText();
  return null;
}
export function arrNums(a) {
  if (!a || typeof a.size !== 'function') return null;
  const out = [];
  for (let i = 0; i < a.size(); i++) out.push(numOf(a.lookup(i)));
  return out;
}

// ------------------------------------------------------------------ encodings
const WIN_HIGH = {
  128: 0x20ac, 130: 0x201a, 131: 0x0192, 132: 0x201e, 133: 0x2026, 134: 0x2020, 135: 0x2021, 136: 0x02c6, 137: 0x2030, 138: 0x0160,
  139: 0x2039, 140: 0x0152, 142: 0x017d, 145: 0x2018, 146: 0x2019, 147: 0x201c, 148: 0x201d, 149: 0x2022, 150: 0x2013, 151: 0x2014,
  152: 0x02dc, 153: 0x2122, 154: 0x0161, 155: 0x203a, 156: 0x0153, 158: 0x017e, 159: 0x0178
};
function winAnsi(code) {
  if (code >= 32 && code < 127) return String.fromCharCode(code);
  if (WIN_HIGH[code]) return String.fromCharCode(WIN_HIGH[code]);
  if (code >= 160 && code <= 255) return String.fromCharCode(code);
  return '';
}
const STD_HIGH = {
  0xa1: '¡', 0xa2: '¢', 0xa3: '£', 0xa4: '⁄', 0xa5: '¥', 0xa6: 'ƒ', 0xa7: '§', 0xa8: '¤', 0xa9: "'", 0xaa: '“', 0xab: '«', 0xac: '‹', 0xad: '›',
  0xae: 'ﬁ', 0xaf: 'ﬂ', 0xb1: '–', 0xb2: '†', 0xb3: '‡', 0xb4: '·', 0xb6: '¶', 0xb7: '•', 0xb8: '‚', 0xb9: '„', 0xba: '”', 0xbb: '»',
  0xbc: '…', 0xbd: '‰', 0xbf: '¿', 0xc1: '`', 0xc2: '´', 0xc3: 'ˆ', 0xc4: '˜', 0xc5: '¯', 0xc6: '˘', 0xc7: '˙', 0xc8: '¨', 0xca: '˚',
  0xcb: '¸', 0xcd: '˝', 0xce: '˛', 0xcf: 'ˇ', 0xd0: '—', 0xe1: 'Æ', 0xe3: 'ª', 0xe8: 'Ł', 0xe9: 'Ø', 0xea: 'Œ', 0xeb: 'º', 0xf1: 'æ',
  0xf5: 'ı', 0xf8: 'ł', 0xf9: 'ø', 0xfa: 'œ', 0xfb: 'ß'
};
function standardEnc(code) {
  if (code === 0x27) return '’';
  if (code === 0x60) return '‘';
  if (code >= 32 && code < 127) return String.fromCharCode(code);
  return STD_HIGH[code] || '';
}
// Common glyph names (Adobe Glyph List subset) → Unicode
const AGL = {
  space: ' ', exclam: '!', quotedbl: '"', numbersign: '#', dollar: '$', percent: '%', ampersand: '&', quotesingle: "'", quoteright: '’', quoteleft: '‘',
  parenleft: '(', parenright: ')', asterisk: '*', plus: '+', comma: ',', hyphen: '-', period: '.', slash: '/', zero: '0', one: '1', two: '2', three: '3',
  four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', colon: ':', semicolon: ';', less: '<', equal: '=', greater: '>', question: '?', at: '@',
  bracketleft: '[', backslash: '\\', bracketright: ']', asciicircum: '^', underscore: '_', grave: '`', braceleft: '{', bar: '|', braceright: '}', asciitilde: '~',
  exclamdown: '¡', cent: '¢', sterling: '£', yen: '¥', florin: 'ƒ', section: '§', currency: '¤', quotedblleft: '“', quotedblright: '”', guillemotleft: '«', guillemotright: '»',
  guilsinglleft: '‹', guilsinglright: '›', fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl', endash: '–', emdash: '—', dagger: '†', daggerdbl: '‡', periodcentered: '·',
  paragraph: '¶', bullet: '•', quotesinglbase: '‚', quotedblbase: '„', ellipsis: '…', perthousand: '‰', questiondown: '¿', acute: '´', circumflex: 'ˆ', tilde: '˜',
  macron: '¯', breve: '˘', dotaccent: '˙', dieresis: '¨', ring: '˚', cedilla: '¸', hungarumlaut: '˝', ogonek: '˛', caron: 'ˇ', AE: 'Æ', ordfeminine: 'ª', Lslash: 'Ł',
  Oslash: 'Ø', OE: 'Œ', ordmasculine: 'º', ae: 'æ', dotlessi: 'ı', lslash: 'ł', oslash: 'ø', oe: 'œ', germandbls: 'ß', copyright: '©', registered: '®', trademark: '™',
  degree: '°', plusminus: '±', multiply: '×', divide: '÷', minus: '−', mu: 'µ', onehalf: '½', onequarter: '¼', threequarters: '¾', logicalnot: '¬', brokenbar: '¦',
  Euro: '€', euro: '€', nbspace: ' ', sfthyphen: '­', dotlessj: 'ȷ', visiblespace: '␣', compwordmark: '', cwm: '',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', epsilon1: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', theta1: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', nu: 'ν',
  xi: 'ξ', pi: 'π', pi1: 'ϖ', rho: 'ρ', rho1: 'ϱ', sigma: 'σ', sigma1: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ', phi1: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  arrowright: '→', arrowleft: '←', arrowup: '↑', arrowdown: '↓', arrowboth: '↔', arrowdblright: '⇒', arrowdblleft: '⇐', arrowdblboth: '⇔', infinity: '∞',
  partialdiff: '∂', summation: '∑', product: '∏', integral: '∫', radical: '√', approxequal: '≈', notequal: '≠', lessequal: '≤', greaterequal: '≥', element: '∈',
  universal: '∀', existential: '∃', emptyset: '∅', gradient: '∇', proportional: '∝', intersection: '∩', union: '∪', propersubset: '⊂', propersuperset: '⊃',
  reflexsubset: '⊆', reflexsuperset: '⊇', logicaland: '∧', logicalor: '∨', angleleft: '⟨', angleright: '⟩', prime: '′', asteriskmath: '∗', circledot: '⊙',
  circleplus: '⊕', circlemultiply: '⊗', similar: '∼', equivalence: '≡', dotmath: '⋅', periodcentered1: '·', ell: 'ℓ', aleph: 'ℵ', minusplus: '∓', perpendicular: '⊥'
};
const ACC = { grave: '̀', acute: '́', circumflex: '̂', tilde: '̃', dieresis: '̈', ring: '̊', cedilla: '̧', caron: '̌' };
export function glyphToUnicode(name) {
  if (!name) return '';
  if (AGL[name] !== undefined) return AGL[name];
  if (name.length === 1) return name;
  let m = /^uni([0-9A-F]{4,})$/i.exec(name);
  if (m) { let s = ''; for (let i = 0; i + 4 <= m[1].length; i += 4) s += String.fromCharCode(parseInt(m[1].substr(i, 4), 16)); return s; }
  m = /^u([0-9A-F]{4,6})$/i.exec(name);
  if (m) return String.fromCodePoint(parseInt(m[1], 16));
  const base = name.split('.')[0].split('_');
  if (base.length > 1) return base.map(glyphToUnicode).join('');
  if (base[0] !== name) return glyphToUnicode(base[0]);
  // composed letters: Aacute, eacute, odieresis…
  m = /^([A-Za-z])(grave|acute|circumflex|tilde|dieresis|ring|cedilla|caron)$/.exec(name);
  if (m) return (m[1] + ACC[m[2]]).normalize('NFC');
  return '';
}

// ------------------------------------------------------------------ ToUnicode CMaps
function hexNum(bytes) { let v = 0; for (const b of bytes) v = v * 256 + b; return v; }
function utf16(bytes) {
  let s = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
  if (bytes.length % 2) s += String.fromCharCode(bytes[bytes.length - 1]);
  return s;
}
export function parseCMap(bytes) {
  const lx = new Lexer(bytes);
  const map = new Map();
  const ranges = [];      // codespace ranges [{len, lo, hi}]
  const cids = [];        // cidrange / cidchar for CMaps (code → CID)
  const toks = [];
  for (let t; (t = lx.next());) toks.push(t);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t !== 'op') continue;
    if (t.v === 'begincodespacerange') {
      for (i++; i + 1 < toks.length && !(toks[i].t === 'op' && toks[i].v === 'endcodespacerange'); i += 2) {
        if (toks[i].t === 'hex') ranges.push({ len: toks[i].v.length, lo: hexNum(toks[i].v), hi: hexNum(toks[i + 1].v) });
      }
    } else if (t.v === 'beginbfchar') {
      for (i++; i + 1 < toks.length && !(toks[i].t === 'op' && toks[i].v === 'endbfchar'); i += 2) {
        const src = toks[i], dst = toks[i + 1];
        if (src.t !== 'hex') continue;
        map.set(src.v.length + ':' + hexNum(src.v), dst.t === 'hex' ? utf16(dst.v) : dst.t === 'name' ? glyphToUnicode(dst.v) : '');
      }
    } else if (t.v === 'beginbfrange') {
      for (i++; i + 2 < toks.length && !(toks[i].t === 'op' && toks[i].v === 'endbfrange'); i += 3) {
        const lo = toks[i], hi = toks[i + 1], dst = toks[i + 2];
        if (lo.t !== 'hex' || hi.t !== 'hex') continue;
        const a = hexNum(lo.v), z = hexNum(hi.v), len = lo.v.length;
        if (z - a > 65536) continue;
        if (dst.t === 'arr') dst.v.forEach((d, k) => map.set(len + ':' + (a + k), d.t === 'hex' ? utf16(d.v) : ''));
        else if (dst.t === 'hex') {
          const base = Array.from(dst.v);
          for (let c = a; c <= z; c++) {
            const off = c - a;
            const b = base.slice();
            // add the offset to the last two bytes
            let v = ((b[b.length - 2] || 0) << 8 | b[b.length - 1]) + off;
            if (b.length >= 2) { b[b.length - 2] = (v >> 8) & 255; b[b.length - 1] = v & 255; } else b[0] = v & 255;
            map.set(len + ':' + c, utf16(Uint8Array.from(b.length >= 2 ? b : [0, b[0]])));
          }
        }
      }
    } else if (t.v === 'begincidrange') {
      for (i++; i + 2 < toks.length && !(toks[i].t === 'op' && toks[i].v === 'endcidrange'); i += 3) {
        if (toks[i].t === 'hex') cids.push({ len: toks[i].v.length, lo: hexNum(toks[i].v), hi: hexNum(toks[i + 1].v), cid: toks[i + 2].v });
      }
    } else if (t.v === 'begincidchar') {
      for (i++; i + 1 < toks.length && !(toks[i].t === 'op' && toks[i].v === 'endcidchar'); i += 2) {
        if (toks[i].t === 'hex') { const c = hexNum(toks[i].v); cids.push({ len: toks[i].v.length, lo: c, hi: c, cid: toks[i + 1].v }); }
      }
    }
  }
  return { map, ranges, cids };
}

// Built-in encoding of an embedded Type 1 font (clear-text part: "dup 65 /A put")
function type1Encoding(fontFile) {
  try {
    const b = streamBytes(fontFile);
    const head = new TextDecoder('latin1').decode(b.subarray(0, Math.min(b.length, 60000)));
    if (/\/Encoding\s+StandardEncoding/.test(head)) return null;
    const out = {};
    const re = /dup\s+(\d+)\s*\/([^\s/]+)\s+put/g;
    let m;
    while ((m = re.exec(head))) out[+m[1]] = m[2];
    return Object.keys(out).length ? out : null;
  } catch { return null; }
}

// ------------------------------------------------------------------ font info
export class FontInfo {
  constructor(dict, resName) {
    this.dict = dict;
    this.resName = resName;
    const sub = nameValue(look(dict, 'Subtype')) || 'Type1';
    this.subtype = sub;
    this.baseFont = (nameValue(look(dict, 'BaseFont')) || resName || '').replace(/^[A-Z]{6}\+/, '');
    this.type0 = sub === 'Type0';
    this.type3 = sub === 'Type3';
    this.fontMatrix = this.type3 ? (arrNums(look(dict, 'FontMatrix')) || [0.001, 0, 0, 0.001, 0, 0]) : [0.001, 0, 0, 0.001, 0, 0];
    this.widths = new Map();
    this.defaultWidth = 1000 * 0.5;
    this.toUni = null;
    this.codeRanges = null;
    let desc = look(dict, 'FontDescriptor');
    if (this.type0) {
      const dfs = look(dict, 'DescendantFonts');
      const df = dfs && dfs.lookup ? dfs.lookup(0) : null;
      this.cidFont = df;
      desc = look(df, 'FontDescriptor');
      this.defaultWidth = numOf(look(df, 'DW'), 1000);
      const W = look(df, 'W');
      if (W && W.size) {
        for (let i = 0; i < W.size();) {
          const first = numOf(W.lookup(i));
          const next = W.lookup(i + 1);
          if (next && typeof next.size === 'function') {
            for (let k = 0; k < next.size(); k++) this.widths.set(first + k, numOf(next.lookup(k)));
            i += 2;
          } else {
            const last = numOf(next), w = numOf(W.lookup(i + 2));
            for (let c = first; c <= last && c - first < 70000; c++) this.widths.set(c, w);
            i += 3;
          }
        }
      }
      const encObj = look(dict, 'Encoding');
      const encName = nameValue(encObj);
      this.identity = !encName || /^Identity-[HV]$/.test(encName);
      this.vertical = encName === 'Identity-V' || /-V$/.test(encName || '');
      if (encObj && !encName) {
        const cm = parseCMap(streamBytes(encObj));
        if (cm.ranges.length) this.codeRanges = cm.ranges;
        if (cm.cids.length) { this.cidMap = cm.cids; this.identity = false; }
      }
    } else {
      const first = numOf(look(dict, 'FirstChar'), 0);
      const W = arrNums(look(dict, 'Widths'));
      if (W) W.forEach((w, k) => this.widths.set(first + k, w));
      const fw = desc ? numOf(look(desc, 'MissingWidth'), 0) : 0;
      this.defaultWidth = fw || (W ? 0 : 500);
      if (this.type3) {
        // Type 3 widths are in glyph space; convert to 1/1000 text space units
        const s = this.fontMatrix[0] * 1000;
        for (const [k, v] of this.widths) this.widths.set(k, v * s);
      }
      // encoding → glyph names
      this.encName = null;
      this.diffs = {};
      const enc = look(dict, 'Encoding');
      const en = nameValue(enc);
      if (en) this.encName = en;
      else if (enc && typeof enc.lookup === 'function') {
        this.encName = nameValue(look(enc, 'BaseEncoding'));
        const D = look(enc, 'Differences');
        if (D && D.size) {
          let code = 0;
          for (let i = 0; i < D.size(); i++) {
            const it = D.lookup(i);
            if (typeof it.asNumber === 'function') code = it.asNumber();
            else { this.diffs[code] = nameValue(it); code++; }
          }
        }
      }
      if (!this.encName && desc) {
        const ff = look(desc, 'FontFile');
        if (ff) this.builtin = type1Encoding(ff);
      }
    }
    const tu = look(dict, 'ToUnicode');
    if (tu && typeof tu.getContents === 'function') {
      try { const cm = parseCMap(streamBytes(tu)); this.toUni = cm.map; if (this.type0 && !this.codeRanges && cm.ranges.length) this.codeRanges = this.codeRanges || null; } catch { /* ignore */ }
    }
    // style
    const flags = desc ? numOf(look(desc, 'Flags'), 0) : 0;
    const bn = this.baseFont.toLowerCase();
    this.ascent = desc ? numOf(look(desc, 'Ascent'), 0) : 0;
    this.descent = desc ? numOf(look(desc, 'Descent'), 0) : 0;
    if (!this.ascent || this.ascent > 1500) this.ascent = 780;
    if (!this.descent || this.descent < -800) this.descent = -220;
    if (this.descent > 0) this.descent = -this.descent;
    const weight = desc ? numOf(look(desc, 'FontWeight'), 0) : 0;
    this.bold = /bold|black|heavy|semibold|demi|cmbx|cmb\d|-bd|bx\d/.test(bn) || weight >= 600 || !!(flags & (1 << 18));
    this.italic = /italic|oblique|cmti|cmsl|cmmi|-it\b|-ita|\bit\d/.test(bn) || (desc && Math.abs(numOf(look(desc, 'ItalicAngle'), 0)) > 3) || !!(flags & 64);
    this.mono = /mono|courier|cmtt|consola|lmtypewriter|typewriter/.test(bn) || !!(flags & 1);
    this.serif = !this.mono && (/times|roman|serif|cmr|cmbx|cmti|cmsl|lmroman|georgia|garamond|cambria|book|minion|palatino|nimbusrom|termes|libertine|charter|century/.test(bn) || (!!(flags & 2) && !/sans|arial|helvet|calibri|verdana|tahoma|segoe/.test(bn)));
    this.symbolic = /symbol|cmsy|cmex|lmmath|math|dingbat|wingding|msbm|msam/.test(bn);
    this.family = familyOf(this.baseFont);
  }

  // Split a string's bytes into character codes → [{code, len, start}]
  codes(bytes) {
    const out = [];
    if (!this.type0) { for (let i = 0; i < bytes.length; i++) out.push({ code: bytes[i], len: 1, start: i }); return out; }
    if (this.codeRanges && this.codeRanges.some((r) => r.len !== 2)) {
      for (let i = 0; i < bytes.length;) {
        let done = false;
        for (let n = 1; n <= 4 && i + n <= bytes.length; n++) {
          let v = 0;
          for (let k = 0; k < n; k++) v = v * 256 + bytes[i + k];
          if (this.codeRanges.some((r) => r.len === n && v >= r.lo && v <= r.hi)) { out.push({ code: v, len: n, start: i }); i += n; done = true; break; }
        }
        if (!done) { out.push({ code: bytes[i], len: 1, start: i }); i++; }
      }
      return out;
    }
    for (let i = 0; i + 1 < bytes.length; i += 2) out.push({ code: (bytes[i] << 8) | bytes[i + 1], len: 2, start: i });
    return out;
  }

  cid(code) {
    if (!this.cidMap) return code;
    for (const r of this.cidMap) if (code >= r.lo && code <= r.hi) return r.cid + (code - r.lo);
    return code;
  }

  // width in 1/1000 of text space units
  width(code) {
    const k = this.type0 ? this.cid(code) : code;
    const w = this.widths.get(k);
    return w != null ? w : this.defaultWidth;
  }

  unicode(code, len = 1) {
    if (this.toUni) {
      const u = this.toUni.get(len + ':' + code);
      if (u !== undefined) return u;
    }
    if (this.type0) return '';
    const gn = this.diffs?.[code] || this.builtin?.[code];
    if (gn) return glyphToUnicode(gn);
    if (this.symbolic) return '';
    if (this.encName === 'MacRomanEncoding') return code < 128 ? String.fromCharCode(code) : '';
    if (this.encName === 'WinAnsiEncoding' || this.subtype === 'TrueType') return winAnsi(code);
    return standardEnc(code);
  }

  isSpace(code, len) { return len === 1 && code === 32; }
}

export function familyOf(base) {
  let n = String(base || '').replace(/^[A-Z]{6}\+/, '').replace(/[-,](Bold|Italic|Oblique|Regular|Roman|BoldItalic|BoldOblique|Semibold|SemiBold|Light|Medium|Black|Book|Regu|Medi|Ital|Bd|It|BdIt).*$/i, '');
  n = n.replace(/(PSMT|PS|MT)$/, '').replace(/(Bold|Italic|Oblique)+$/i, '');
  return n.trim();
}
