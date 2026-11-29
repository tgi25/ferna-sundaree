'use strict';
// From Ferna PDF Studio 1.3.0 (main/fonts.js). Installed fonts: an index of family/style names (read from each font's 'name' and 'OS/2' tables), used to
// find the font closest to the one in a PDF when edited text must be written again.
const fs = require('fs');
const path = require('path');
const os = require('os');

function fontDirs() {
  if (process.platform === 'win32') {
    const win = process.env.WINDIR || 'C:\\Windows';
    return [path.join(win, 'Fonts'), path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Microsoft', 'Windows', 'Fonts')];
  }
  if (process.platform === 'darwin') return ['/System/Library/Fonts', '/Library/Fonts', path.join(os.homedir(), 'Library/Fonts')];
  return ['/usr/share/fonts', '/usr/local/share/fonts', path.join(os.homedir(), '.fonts'), path.join(os.homedir(), '.local/share/fonts')];
}

function walk(dir, out, depth = 0) {
  let list;
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const d of list) {
    const p = path.join(dir, d.name);
    if (d.isDirectory() && depth < 4) walk(p, out, depth + 1);
    else if (/\.(ttf|otf|ttc)$/i.test(d.name)) out.push(p);
  }
}

function readNames(buf, off) {
  // sfnt table directory at off
  const numTables = buf.readUInt16BE(off + 4);
  const tables = {};
  for (let i = 0; i < numTables; i++) {
    const r = off + 12 + i * 16;
    tables[buf.toString('latin1', r, r + 4)] = { off: buf.readUInt32BE(r + 8), len: buf.readUInt32BE(r + 12) };
  }
  const names = {};
  const nt = tables.name;
  if (nt) {
    const base = nt.off, count = buf.readUInt16BE(base + 2), strOff = base + buf.readUInt16BE(base + 4);
    for (let i = 0; i < count; i++) {
      const r = base + 6 + i * 12;
      const pid = buf.readUInt16BE(r), eid = buf.readUInt16BE(r + 2), lang = buf.readUInt16BE(r + 4), nid = buf.readUInt16BE(r + 6);
      const len = buf.readUInt16BE(r + 8), o = buf.readUInt16BE(r + 10);
      if (![1, 2, 4, 6, 16, 17].includes(nid)) continue;
      let s = null;
      if (pid === 3 && (eid === 1 || eid === 0) && (lang === 0x409 || !names[nid])) {
        const b = buf.subarray(strOff + o, strOff + o + len);
        s = '';
        for (let k = 0; k + 1 < b.length; k += 2) s += String.fromCharCode(b.readUInt16BE(k));
      } else if (pid === 1 && eid === 0 && !names[nid]) s = buf.toString('latin1', strOff + o, strOff + o + len);
      if (s != null && (pid === 3 || !names[nid])) names[nid] = s;
    }
  }
  let weight = 400, italic = false;
  const os2 = tables['OS/2'];
  if (os2 && os2.len >= 64) { weight = buf.readUInt16BE(os2.off + 4); italic = !!(buf.readUInt16BE(os2.off + 62) & 1); }
  const sub = (names[17] || names[2] || '').toLowerCase();
  if (/italic|oblique/.test(sub)) italic = true;
  if (/bold|black|heavy/.test(sub) && weight < 600) weight = 700;
  return { family: names[16] || names[1] || '', sub: names[17] || names[2] || '', full: names[4] || '', ps: names[6] || '', weight, italic };
}

function indexFile(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    // name tables are usually within the first megabytes; read enough to cover the directory, then the tables
    const head = Buffer.alloc(Math.min(size, 12));
    fs.readSync(fd, head, 0, head.length, 0);
    const buf = fs.readFileSync(file);
    const out = [];
    if (head.toString('latin1', 0, 4) === 'ttcf') {
      const n = buf.readUInt32BE(8);
      for (let i = 0; i < n && i < 64; i++) {
        try { out.push({ file, index: i, ...readNames(buf, buf.readUInt32BE(12 + i * 4)) }); } catch { /* ignore */ }
      }
    } else {
      try { out.push({ file, index: -1, ...readNames(buf, 0) }); } catch { /* ignore */ }
    }
    return out;
  } finally { fs.closeSync(fd); }
}

let INDEX = null;
function loadIndex(cacheFile) {
  if (INDEX) return INDEX;
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { /* ignore */ }
  const files = [];
  for (const d of fontDirs()) walk(d, files);
  const out = [];
  const next = {};
  for (const f of files) {
    let st;
    try { st = fs.statSync(f); } catch { continue; }
    const key = f + '|' + st.size + '|' + Math.round(st.mtimeMs);
    let entries = cache[key];
    if (!entries) { try { entries = indexFile(f); } catch { entries = []; } }
    next[key] = entries;
    out.push(...entries);
  }
  try { fs.writeFileSync(cacheFile, JSON.stringify(next)); } catch { /* ignore */ }
  INDEX = out;
  return out;
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/(psmt|mt|ps)$/, '');
const ALIAS = {
  calibri: ['carlito'], carlito: ['calibri'], cambria: ['caladea'], caladea: ['cambria'],
  arial: ['liberationsans', 'arimo', 'helvetica', 'dejavusans'], helvetica: ['arial', 'liberationsans', 'arimo'],
  timesnewroman: ['liberationserif', 'tinos', 'times', 'dejavuserif'], times: ['timesnewroman', 'liberationserif', 'tinos'],
  couriernew: ['liberationmono', 'cousine', 'dejavusansmono'], courier: ['couriernew', 'liberationmono'],
  georgia: ['gelasio'], verdana: ['dejavusans'], segoeui: ['notosans', 'dejavusans'], tahoma: ['dejavusans']
};
const DEFAULTS = {
  serif: ['timesnewroman', 'liberationserif', 'tinos', 'dejavuserif', 'notoserif', 'freeserif'],
  sans: ['arial', 'liberationsans', 'arimo', 'dejavusans', 'notosans', 'freesans', 'segoeui'],
  mono: ['couriernew', 'liberationmono', 'cousine', 'dejavusansmono', 'freemono', 'consolas'],
  latex: ['latinmodernroman', 'lmroman10', 'cmuserif', 'texgyretermes', 'timesnewroman', 'liberationserif', 'dejavuserif']
};

// q: {family, baseFont, bold, italic, serif, mono}
function findFont(q, cacheFile) {
  const idx = loadIndex(cacheFile);
  const want = norm(q.family);
  const bn = norm(q.baseFont);
  const cands = [];
  const push = (fam) => { for (const e of idx) if (norm(e.family) === fam) cands.push(e); };
  if (want) push(want);
  if (!cands.length && bn) for (const e of idx) if (norm(e.ps).startsWith(bn) || bn.startsWith(norm(e.family)) && norm(e.family).length > 3) cands.push(e);
  if (!cands.length && ALIAS[want]) for (const a of ALIAS[want]) { push(a); if (cands.length) break; }
  if (!cands.length) {
    const latex = /^(cm|lm|sf|ec|tc)[a-z]*\d|lmroman|latinmodern|cmu/.test(bn + ' ' + want);
    const list = q.mono ? DEFAULTS.mono : latex ? DEFAULTS.latex : q.serif ? DEFAULTS.serif : DEFAULTS.sans;
    for (const a of list) { push(a); if (cands.length) break; }
  }
  if (!cands.length) return null;
  const score = (e) => {
    const b = e.weight >= 600;
    return (b === !!q.bold ? 0 : 10) + (e.italic === !!q.italic ? 0 : 10) + Math.abs(e.weight - (q.bold ? 700 : 400)) / 100 + (/condensed|narrow|light|thin|semi|demi|black|medium/i.test(e.sub) ? 3 : 0);
  };
  cands.sort((a, b) => score(a) - score(b));
  const best = cands[0];
  let bytes = fs.readFileSync(best.file);
  if (best.index >= 0) bytes = extractFromCollection(bytes, best.index);
  return { name: best.full || best.family, family: best.family, file: best.file, bytes: new Uint8Array(bytes) };
}

// Copy one font out of a TrueType collection (.ttc) into a stand-alone .ttf
function extractFromCollection(buf, index) {
  const off = buf.readUInt32BE(12 + index * 4);
  const numTables = buf.readUInt16BE(off + 4);
  const recs = [];
  for (let i = 0; i < numTables; i++) {
    const r = off + 12 + i * 16;
    recs.push({ tag: buf.subarray(r, r + 4), sum: buf.readUInt32BE(r + 4), off: buf.readUInt32BE(r + 8), len: buf.readUInt32BE(r + 12) });
  }
  let pos = 12 + numTables * 16;
  const placed = recs.map((t) => { const p = pos; pos += (t.len + 3) & ~3; return p; });
  const out = Buffer.alloc(pos);
  buf.copy(out, 0, off, off + 12);
  recs.forEach((t, i) => {
    const r = 12 + i * 16;
    t.tag.copy(out, r);
    out.writeUInt32BE(t.sum, r + 4);
    out.writeUInt32BE(placed[i], r + 8);
    out.writeUInt32BE(t.len, r + 12);
    buf.copy(out, placed[i], t.off, t.off + t.len);
  });
  return out;
}

module.exports = { findFont, loadIndex };
