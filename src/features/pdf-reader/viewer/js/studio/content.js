// PDF content streams: tokenizer, operator parser and writer.
// Every operation keeps the byte range it came from, so unchanged operations are written back byte for byte.

const WS = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) WS[c] = 1;
const DELIM = new Uint8Array(256);
for (const c of '()<>[]{}/%') DELIM[c.charCodeAt(0)] = 1;

export class Lexer {
  constructor(bytes) { this.b = bytes; this.i = 0; this.n = bytes.length; }

  skipWS() {
    const b = this.b;
    for (;;) {
      while (this.i < this.n && WS[b[this.i]]) this.i++;
      if (this.i < this.n && b[this.i] === 37) { // % comment
        while (this.i < this.n && b[this.i] !== 10 && b[this.i] !== 13) this.i++;
      } else break;
    }
  }

  // → {t:'num'|'name'|'str'|'hex'|'arr'|'dict'|'bool'|'null'|'op', v, s, e} or null at end
  next() {
    this.skipWS();
    if (this.i >= this.n) return null;
    const b = this.b, s = this.i, c = b[s];
    if (c === 40) return { t: 'str', v: this.literal(), s, e: this.i };
    if (c === 60) {
      if (b[s + 1] === 60) { this.i += 2; return { t: 'dict', v: this.dictBody(), s, e: this.i }; }
      return { t: 'hex', v: this.hex(), s, e: this.i };
    }
    if (c === 91) { this.i++; const v = []; for (;;) { this.skipWS(); if (this.i >= this.n) break; if (b[this.i] === 93) { this.i++; break; } const t = this.next(); if (!t) break; v.push(t); } return { t: 'arr', v, s, e: this.i }; }
    if (c === 47) { this.i++; let j = this.i; while (j < this.n && !WS[b[j]] && !DELIM[b[j]]) j++; const v = this.nameStr(this.i, j); this.i = j; return { t: 'name', v, s, e: j }; }
    if (c === 93 || c === 62 || c === 41 || c === 123 || c === 125) { this.i++; return this.next(); } // stray delimiters
    let j = s;
    while (j < this.n && !WS[b[j]] && !DELIM[b[j]]) j++;
    if (j === s) { this.i++; return this.next(); }
    this.i = j;
    let word = '';
    for (let k = s; k < j; k++) word += String.fromCharCode(b[k]);
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) return { t: 'num', v: parseFloat(word), s, e: j };
    if (/^[+-]?[\d.]+$/.test(word)) return { t: 'num', v: parseFloat(word.replace(/(\..*?)\./g, '$1')) || 0, s, e: j };
    if (word === 'true' || word === 'false') return { t: 'bool', v: word === 'true', s, e: j };
    if (word === 'null') return { t: 'null', v: null, s, e: j };
    return { t: 'op', v: word, s, e: j };
  }

  nameStr(a, z) {
    let out = '';
    for (let k = a; k < z; k++) {
      const ch = this.b[k];
      if (ch === 35 && k + 2 < z + 1) { const h = String.fromCharCode(this.b[k + 1], this.b[k + 2]); if (/^[0-9a-f]{2}$/i.test(h)) { out += String.fromCharCode(parseInt(h, 16)); k += 2; continue; } }
      out += String.fromCharCode(ch);
    }
    return out;
  }

  literal() {
    const b = this.b;
    this.i++;
    const out = [];
    let depth = 1;
    while (this.i < this.n) {
      const c = b[this.i++];
      if (c === 92) { // backslash
        const d = b[this.i++];
        if (d === 110) out.push(10); else if (d === 114) out.push(13); else if (d === 116) out.push(9);
        else if (d === 98) out.push(8); else if (d === 102) out.push(12);
        else if (d === 40 || d === 41 || d === 92) out.push(d);
        else if (d >= 48 && d <= 55) {
          let v = d - 48, k = 0;
          while (k < 2 && b[this.i] >= 48 && b[this.i] <= 55) { v = v * 8 + (b[this.i++] - 48); k++; }
          out.push(v & 255);
        } else if (d === 13) { if (b[this.i] === 10) this.i++; }
        else if (d === 10) { /* line continuation */ }
        else if (d !== undefined) out.push(d);
      } else if (c === 40) { depth++; out.push(c); }
      else if (c === 41) { if (--depth === 0) break; out.push(c); }
      else out.push(c);
    }
    return Uint8Array.from(out);
  }

  hex() {
    const b = this.b;
    this.i++;
    let h = '';
    while (this.i < this.n && b[this.i] !== 62) { const c = b[this.i++]; if (!WS[c]) h += String.fromCharCode(c); }
    this.i++;
    if (h.length % 2) h += '0';
    const out = new Uint8Array(h.length / 2);
    for (let k = 0; k < out.length; k++) out[k] = parseInt(h.substr(k * 2, 2), 16) || 0;
    return out;
  }

  dictBody() {
    const v = {};
    for (;;) {
      this.skipWS();
      if (this.i >= this.n) break;
      if (this.b[this.i] === 62 && this.b[this.i + 1] === 62) { this.i += 2; break; }
      const k = this.next();
      if (!k) break;
      if (k.t !== 'name') continue;
      const val = this.next();
      if (!val) break;
      v[k.v] = val;
    }
    return v;
  }
}

// Parse into operations [{op, args, s, e}] (s..e = byte range of the whole operation, args included).
export function parseOps(bytes) {
  const lx = new Lexer(bytes);
  const ops = [];
  let args = [];
  let argStart = -1;
  for (;;) {
    const t = lx.next();
    if (!t) break;
    if (t.t !== 'op') { if (argStart < 0) argStart = t.s; args.push(t); continue; }
    const s = argStart >= 0 ? argStart : t.s;
    if (t.v === 'BI') {
      // inline image: BI <key value pairs> ID <data> EI
      const dict = {};
      for (;;) {
        const k = lx.next();
        if (!k || (k.t === 'op' && k.v === 'ID')) break;
        if (k.t === 'name') { const val = lx.next(); if (val) dict[k.v] = val; }
      }
      // one whitespace byte after ID, then data up to "EI" surrounded by whitespace
      let j = lx.i + 1;
      const b = bytes;
      let end = -1;
      for (let k = j; k < b.length - 1; k++) {
        if (b[k] === 69 && b[k + 1] === 73 && WS[b[k - 1]] && (k + 2 >= b.length || WS[b[k + 2]] || DELIM[b[k + 2]])) { end = k; break; }
      }
      if (end < 0) end = b.length;
      lx.i = Math.min(b.length, end + 2);
      ops.push({ op: 'BI', args: [], dict, s, e: lx.i });
    } else ops.push({ op: t.v, args, s, e: t.e });
    args = [];
    argStart = -1;
  }
  return ops;
}

// ------------------------------------------------------------------ writing
const enc = new TextEncoder();
export function num(v) {
  if (!Number.isFinite(v)) return '0';
  const r = Math.round(v * 10000) / 10000;
  return (Object.is(r, -0) ? 0 : r).toString();
}
export function hexStr(bytes) {
  let s = '<';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s + '>';
}
export function nameTok(n) {
  return '/' + String(n).replace(/[^!-~]|[#()<>[\]{}/%]/g, (c) => '#' + c.charCodeAt(0).toString(16).padStart(2, '0'));
}
export function tokStr(t) {
  switch (t.t) {
    case 'num': return num(t.v);
    case 'name': return nameTok(t.v);
    case 'str': case 'hex': return hexStr(t.v);
    case 'arr': return '[' + t.v.map(tokStr).join(' ') + ']';
    case 'dict': return '<<' + Object.entries(t.v).map(([k, x]) => nameTok(k) + ' ' + tokStr(x)).join(' ') + '>>';
    case 'bool': return t.v ? 'true' : 'false';
    case 'null': return 'null';
    default: return String(t.v);
  }
}

// Rebuild a content stream: ops marked with .replace (a string, possibly empty) are rewritten, the rest is copied.
export function writeOps(bytes, ops, { prefix = '', suffix = '' } = {}) {
  const parts = [];
  let len = 0;
  const push = (u) => { parts.push(u); len += u.length; };
  if (prefix) push(enc.encode(prefix));
  let pos = 0;
  for (const o of ops) {
    if (o.replace == null) continue;
    if (o.s > pos) push(bytes.subarray(pos, o.s));
    push(enc.encode((o.s > 0 ? ' ' : '') + o.replace + '\n'));
    pos = o.e;
  }
  if (pos < bytes.length) push(bytes.subarray(pos));
  if (suffix) push(enc.encode('\n' + suffix));
  const out = new Uint8Array(len);
  let k = 0;
  for (const p of parts) { out.set(p, k); k += p.length; }
  return out;
}

// ------------------------------------------------------------------ matrices (PDF row-vector convention)
export const I = [1, 0, 0, 1, 0, 0];
export function mul(m, n) { // m × n
  return [
    m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]
  ];
}
export function inv(m) {
  const d = m[0] * m[3] - m[1] * m[2] || 1e-12;
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d];
}
export function apply(m, x, y) { return [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]]; }
