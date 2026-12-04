// Loading PDFs, importing their editable annotations, and writing annotations back as standard PDF annotations.
/* global PDFLib */
import { IS_FIREFOX } from './platform.js';
import { helperAvailable, readWithHelper, fileUrlToPath } from './saver.js';
import { uid, hexToRgb, rgbToHex, smoothQuad, f } from './util.js';
import { orientedCorners, markupStrokes, bbox, normRect, arrowHead, MARKUP_TYPES, calloutJoin, cloudArcs } from './annots.js';

const L = () => PDFLib;

// ------------------------------------------------------------------ fetching
function readFileUrl(url, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('GET', url);
    x.responseType = 'arraybuffer';
    x.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    x.onload = () => (x.status === 0 || x.status === 200) && x.response ? resolve(new Uint8Array(x.response)) : reject(new Error('Could not read the local file.'));
    x.onerror = () => reject(new Error('Could not read the local file. Enable "Allow access to file URLs" for Ferna PDF Reader on the extension’s Details page.'));
    x.send();
  });
}

export async function fetchPdf(url, onProgress) {
  if (url.startsWith('file:')) {
    // Firefox never lets extensions read file:// URLs: go straight to the save helper there
    if (!IS_FIREFOX) {
      if (!window.__studioHost) try { return await readFileUrl(url, onProgress); } catch (e) { if (!(await helperAvailable())) throw e; }
    }
    if (await helperAvailable()) return readWithHelper(fileUrlToPath(url), onProgress);
    throw new Error(IS_FIREFOX
      ? 'Firefox does not let extensions read files from your disk. Install the Ferna save helper once (Ferna-PDF-Save-Helper zip → Install-Save-Helper.bat, then restart Firefox), or open the file with Ferna’s Open button.'
      : 'Could not read the local file. Enable "Allow access to file URLs" for Ferna PDF Reader on the extension’s Details page.');
  }
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) throw new Error(`The server answered ${res.status} ${res.statusText}`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress?.(got / total);
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

// ------------------------------------------------------------------ import
const IMPORTABLE = new Set(['/Highlight', '/Underline', '/StrikeOut', '/Squiggly', '/Ink', '/Square', '/Circle', '/Line', '/FreeText', '/Text', '/Caret', '/Polygon', '/PolyLine', '/Stamp', '/Redact']);
const TYPE_FROM = { '/Highlight': 'highlight', '/Underline': 'underline', '/StrikeOut': 'strikeout', '/Squiggly': 'squiggly', '/Ink': 'ink', '/Square': 'rect', '/Circle': 'ellipse', '/Line': 'line', '/FreeText': 'freetext', '/Text': 'note', '/Caret': 'caret', '/Polygon': 'polygon', '/PolyLine': 'polyline', '/Stamp': 'stamp', '/Redact': 'redact' };
const MAX_IMPORT_BYTES = Infinity; // Ferna Sundaree: 1.6.2 fix, no size limit
const REVIEW_STATES = new Set(['Accepted', 'Rejected', 'Cancelled', 'Completed', 'None']);

// PDF date string → milliseconds
export function pdfDate(s) {
  const m = /D?:?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Zz+-])?(\d{2})?'?(\d{2})?/.exec(String(s || ''));
  if (!m) return null;
  const [, Y, Mo = '01', D = '01', h = '00', mi = '00', se = '00', z, oh = '00', om = '00'] = m;
  let t = Date.UTC(+Y, +Mo - 1, +D, +h, +mi, +se);
  if (z === '+' || z === '-') t -= (z === '+' ? 1 : -1) * ((+oh) * 60 + (+om)) * 60000;
  else if (!z) t += new Date().getTimezoneOffset() * 60000;
  return Number.isFinite(t) ? t : null;
}

function num(o) { return o && typeof o.asNumber === 'function' ? o.asNumber() : (typeof o?.value === 'function' ? o.value() : Number(o)); }
function nums(arr) {
  if (!arr || typeof arr.size !== 'function') return null;
  const out = [];
  for (let i = 0; i < arr.size(); i++) out.push(num(arr.lookup(i)));
  return out;
}
function text(o) {
  if (!o) return '';
  try { return o.decodeText ? o.decodeText() : String(o); } catch { return ''; }
}
function colorFrom(arr) {
  const c = nums(arr);
  if (!c || !c.length) return null;
  if (c.length === 1) return rgbToHex([c[0], c[0], c[0]]);
  if (c.length === 3) return rgbToHex(c);
  if (c.length === 4) { const k = c[3]; return rgbToHex([(1 - c[0]) * (1 - k), (1 - c[1]) * (1 - k), (1 - c[2]) * (1 - k)]); }
  return null;
}

// Reads /Encrypt of an encrypted file without decrypting it.
async function readEncryptInfo(bytes) {
  const { PDFDocument, PDFName, PDFDict } = L();
  try {
    const d = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
    const enc = d.context.lookup(d.context.trailerInfo.Encrypt);
    if (!(enc instanceof PDFDict)) return {};
    const g = (k) => enc.lookup(PDFName.of(k));
    return { P: num(g('P')), R: num(g('R')), V: num(g('V')) };
  } catch { return {}; }
}

// PDF permission bits → pdf-lib permission object
function permissionsFromP(P) {
  if (P == null || Number.isNaN(P)) return undefined;
  const b = (bit) => (P & (1 << (bit - 1))) !== 0;
  return {
    printing: b(3) ? (b(12) ? 'highResolution' : 'lowResolution') : false,
    modifying: b(4), copying: b(5), annotating: b(6),
    fillingForms: b(9), contentAccessibility: b(10), documentAssembly: b(11)
  };
}
// undefined when nothing is actually restricted
function restrictive(p) {
  if (!p) return undefined;
  const all = p.printing === 'highResolution' && p.modifying && p.copying && p.annotating && p.fillingForms && p.contentAccessibility && p.documentAssembly;
  return all ? undefined : p;
}
const ALL_PERMISSIONS = { printing: 'highResolution', modifying: true, copying: true, annotating: true, fillingForms: true, contentAccessibility: true, documentAssembly: true };

const isEncryptedError = (e) => /encrypt/i.test(String(e?.message || e)) || e?.constructor?.name === 'EncryptedPDFError';

// After decrypting, pdf-lib keeps the file's old cross-reference stream (copied byte for byte, still naming
// /Encrypt), its object streams and the encryption dictionary; written out again, the "decrypted" copy would
// still look encrypted and could not be loaded for saving. Remove them.
function dropEncryptionLeftovers(doc) {
  const { PDFName, PDFDict, PDFRef } = L();
  const ctx = doc.context;
  const N = (s) => PDFName.of(s);
  const gone = [];
  // the document properties (/Info) may be named only in the cross-reference stream: keep them
  const keepInfo = (ref) => { if (!ctx.trailerInfo.Info && ref instanceof PDFRef && ctx.lookup(ref) instanceof PDFDict) ctx.trailerInfo.Info = ref; };
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFDict ? obj : obj && obj.dict instanceof PDFDict ? obj.dict : null;
    const type = dict && dict.get(N('Type'))?.toString();
    if (type === '/XRef' || type === '/ObjStm') { if (type === '/XRef') keepInfo(dict.get(N('Info'))); gone.push(ref); continue; }
    if (dict && dict.get(N('Filter'))?.toString() === '/Standard' && dict.has(N('O')) && dict.has(N('U'))) { gone.push(ref); continue; }
    if (!dict && obj && obj.data instanceof Uint8Array) {               // an object pdf-lib could not parse
      const head = String.fromCharCode.apply(null, obj.data.subarray(0, 600));
      if (/\/Type\s*\/(XRef|ObjStm)\b/.test(head) || /\/Filter\s*\/Standard\b/.test(head)) {
        const m = /\/Info\s+(\d+)\s+(\d+)\s+R/.exec(head);
        if (m) keepInfo(PDFRef.of(+m[1], +m[2]));
        gone.push(ref);
      }
    }
  }
  for (const r of gone) ctx.delete(r);
  delete ctx.trailerInfo.Encrypt;
  let max = 0;
  for (const [ref] of ctx.enumerateIndirectObjects()) max = Math.max(max, ref.objectNumber);
  ctx.largestObjectNumber = max;
}

// Returns {bytes (decrypted, imported annotations stripped), annotations, stripped, encryption, encrypted?, cancelled?}
// askPassword(retry:boolean) → Promise<string|null>
export async function importAnnotations(bytes, askPassword) {
  const { PDFDocument, PDFName, PDFDict, PDFRef } = L();
  let doc;
  let encryption = null;
  let wasEncrypted = false;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false });
  } catch (e) {
    if (!isEncryptedError(e)) return { bytes, annotations: [], stripped: false, error: e };
    wasEncrypted = true;
    // Password-protected or permission-restricted: try the empty password first, then ask.
    const info = await readEncryptInfo(bytes);
    let pw = '';
    for (let attempt = 0; ; attempt++) {
      try {
        doc = await PDFDocument.load(bytes, { password: pw, updateMetadata: false, throwOnInvalidObject: false });
        break;
      } catch (e2) {
        if (!/password/i.test(String(e2?.message))) return { bytes, annotations: [], stripped: false, encrypted: true, error: e2 };
        pw = await askPassword(attempt > 0);
        if (pw == null) return { bytes, annotations: [], cancelled: true, encrypted: true };
      }
    }
    dropEncryptionLeftovers(doc);
    const perms = restrictive(permissionsFromP(info.P));
    encryption = pw === '' && !perms ? null : {
      userPassword: pw,
      ownerOnly: pw === '',
      algorithm: (info.R || 0) >= 5 ? 'AES-256' : 'AES-128',
      permissions: perms
    };
  }
  const annotations = [];
  const N = (s) => PDFName.of(s);
  const pages = doc.getPages();
  const refIds = new Map();     // "n 0 R" → imported annotation
  const linked = [];            // replies / review states
  let removed = 0;
  pages.forEach((page, pi) => {
    const annotsArr = page.node.Annots();
    if (!annotsArr) return;
    const toRemove = [];
    for (let i = 0; i < annotsArr.size(); i++) {
      const ref = annotsArr.get(i);
      const dict = doc.context.lookup(ref);
      if (!(dict instanceof PDFDict)) continue;
      const st = dict.get(N('Subtype'))?.toString();
      if (!IMPORTABLE.has(st)) continue;
      const flags = num(dict.lookup(N('F'))) || 0;
      // replies and review states (Text annotations "in reply to" another one) are attached to their parent later
      const irt = dict.get(N('IRT'));
      if (st === '/Text' && irt instanceof PDFRef) { linked.push({ ref, dict, irt, page: pi, removeFrom: page }); continue; }
      if (flags & 2) continue; // hidden
      if (st === '/Stamp' && !dict.get(N('FernaType'))) continue;     // other programs' stamps stay as they are
      try {
        const a = parseAnnot(dict, st, pi, N);
        if (!a) continue;
        if (irt instanceof PDFRef) a._irt = irt.toString();
        a._rt = dict.get(N('RT'))?.toString();
        annotations.push(a);
        refIds.set(ref.toString(), a);
        toRemove.push(ref);
        const popup = dict.get(N('Popup'));
        if (popup instanceof PDFRef) toRemove.push(popup);
      } catch (e) { console.warn('annotation import skipped', e); }
    }
    for (const ref of toRemove) {
      if (ref instanceof PDFRef) { page.node.removeAnnot(ref); removed++; }
    }
  });
  // ---- review structure: replies, states, grouped "replace text" (StrikeOut + Caret)
  for (const L of linked) {
    const parent = refIds.get(L.irt.toString());
    const d = L.dict;
    const model = d.get(N('StateModel'))?.toString()?.slice(1);
    const state = text(d.lookup(N('State'))) || d.get(N('State'))?.toString()?.slice(1);
    const author = text(d.lookup(N('T')));
    const when = pdfDate(text(d.lookup(N('M')))) || pdfDate(text(d.lookup(N('CreationDate')))) || Date.now();
    if (!parent) {
      if (model) { L.removeFrom.node.removeAnnot(L.ref); removed++; continue; }
      try { const a = parseAnnot(d, '/Text', L.page, N); if (a) { annotations.push(a); L.removeFrom.node.removeAnnot(L.ref); removed++; } } catch { /* ignore */ }
      continue;
    }
    if (model === 'Review' && REVIEW_STATES.has(state)) {
      parent.statusHistory ||= [];
      parent.statusHistory.push({ state, author, date: when });
      parent.statusHistory.sort((x, y) => x.date - y.date);
      parent.status = parent.statusHistory[parent.statusHistory.length - 1];
    } else if (model) {
      parent.marked = state === 'Marked';
    } else {
      parent.replies ||= [];
      parent.replies.push({ id: text(d.lookup(N('NM'))) || uid(), author, text: text(d.lookup(N('Contents'))), date: when });
      parent.replies.sort((x, y) => x.date - y.date);
    }
    L.removeFrom.node.removeAnnot(L.ref);
    removed++;
  }
  // "Replace text" = Caret (replacement text) + StrikeOut grouped with it
  for (const a of annotations.slice()) {
    if (a.type === 'strikeout' && a._irt && a._rt === '/Group') {
      const caret = refIds.get(a._irt);
      if (caret && caret.type === 'caret') {
        a.review = 'replace';
        a.replacement = caret.contents || '';
        if (!a.contents) a.contents = '';
        for (const k of ['replies', 'status', 'statusHistory']) if (caret[k] && !a[k]) a[k] = caret[k];
        if (!a.author) a.author = caret.author;
        annotations.splice(annotations.indexOf(caret), 1);
      }
    }
  }
  for (const a of annotations) { delete a._irt; delete a._rt; }
  // (an encrypted file is always rewritten, also one without an open password or restrictions: the writer
  //  cannot load encrypted bytes)
  if (!removed && !encryption && !wasEncrypted) return { bytes, annotations: [], stripped: false, encryption };
  // Encrypted input is always re-saved decrypted (in memory only) so the viewer and the writer can use it.
  const out = await doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
  return { bytes: out, annotations, stripped: removed > 0, encryption };
}

function parseAnnot(dict, st, page, N) {
  const type0 = TYPE_FROM[st];
  const g = (k) => dict.lookup(N(k));
  const a = {
    id: text(g('NM')) || uid(),
    page,
    type: type0,
    color: colorFrom(g('C')) || '#ffd400',
    opacity: g('CA') ? num(g('CA')) : 1,
    contents: text(g('Contents')),
    author: text(g('T'))
  };
  const md = pdfDate(text(g('M'))), cd = pdfDate(text(g('CreationDate')));
  if (md) a.modified = md;
  if (cd) a.created = cd;
  const rc = text(g('FernaRC'));
  if (/^#[0-9a-f]{6}$/i.test(rc)) a.reviewColor = rc;
  const intent = g('IT')?.toString();
  if (g('FernaApplied')) a.applied = true;
  const fnote = text(g('FernaNote'));
  if (fnote) a.note = fnote;
  const bs = g('BS');
  const w = bs ? num(bs.lookup(N('W'))) : NaN;
  const border = nums(g('Border'));
  a.width = Number.isFinite(w) ? w : (border && border.length >= 3 ? border[2] : 1);
  const rect = nums(g('Rect'));
  const fernaType = g('FernaType')?.toString();
  const fernaText = g('FernaText');
  if (fernaText) a.text = text(fernaText);

  if (MARKUP_TYPES.has(type0)) {
    const q = nums(g('QuadPoints'));
    if (!q || q.length < 8) return null;
    a.rects = [];
    let up = null;
    for (let i = 0; i + 7 < q.length; i += 8) {
      const xs = [q[i], q[i + 2], q[i + 4], q[i + 6]], ys = [q[i + 1], q[i + 3], q[i + 5], q[i + 7]];
      a.rects.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
      if (!up) {
        // vector from lower-left (x3,y3) to upper-left (x1,y1)
        const dx = q[i] - q[i + 4], dy = q[i + 1] - q[i + 5];
        up = Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dy) || 1];
      }
    }
    a.upright = up || [0, 1];
    if (fernaType === '/area') a.area = true;
    if (type0 === 'strikeout' && intent === '/StrikeOutTextEdit') a.review = 'delete';
    const frep = g('FernaReplacement');
    if (type0 === 'strikeout' && frep) { a.review = 'replace'; a.replacement = text(frep); }
    delete a.width;
  } else if (type0 === 'ink') {
    const inkList = g('InkList');
    if (!inkList) return null;
    a.paths = [];
    for (let i = 0; i < inkList.size(); i++) { const p = nums(inkList.lookup(i)); if (p && p.length >= 2) a.paths.push(p); }
    if (!a.paths.length) return null;
    if (fernaType === '/marker') a.type = 'marker';
  } else if (type0 === 'rect' || type0 === 'ellipse') {
    if (!rect) return null;
    a.rect = normRect(rect);
    const ic = g('IC');
    a.fill = !!(ic && nums(ic)?.length);
  } else if (type0 === 'line') {
    const l = nums(g('L'));
    if (!l || l.length < 4) return null;
    a.line = l.slice(0, 4);
    const le = g('LE');
    if (le && le.size && le.size() >= 2) {
      const end = le.lookup(1)?.toString();
      const start = le.lookup(0)?.toString();
      if (/Arrow/.test(end || '')) a.type = 'arrow';
      else if (/Arrow/.test(start || '')) { a.type = 'arrow'; a.line = [l[2], l[3], l[0], l[1]]; }
    }
  } else if (type0 === 'freetext') {
    if (!rect) return null;
    a.rect = normRect(rect);
    if (intent === '/FreeTextCallout') {
      const cl = nums(g('CL'));
      const box = nums(g('FernaBox'));
      const rd = nums(g('RD'));
      if (box && box.length === 4) a.rect = normRect(box);
      else if (rd && rd.length === 4) a.rect = [a.rect[0] + rd[0], a.rect[1] + rd[1], a.rect[2] - rd[2], a.rect[3] - rd[3]];
      if (cl && cl.length >= 4) a.callout = [cl[0], cl[1]];
    }
    a.text = a.contents;
    a.contents = '';
    const da = text(g('DA'));
    const fs = /([\d.]+)\s+Tf/.exec(da);
    a.fontSize = fs ? Number(fs[1]) || 12 : 12;
    const rg = /([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+rg/.exec(da);
    const gray = /([\d.]+)\s+g(\s|$)/.exec(da);
    a.color = rg ? rgbToHex([+rg[1], +rg[2], +rg[3]]) : gray ? rgbToHex([+gray[1], +gray[1], +gray[1]]) : '#000000';
    const up = nums(g('FernaUp'));
    a.upright = up && up.length === 2 ? up : [0, 1];
    delete a.width;
  } else if (type0 === 'note' || type0 === 'caret') {
    if (!rect) return null;
    a.rect = normRect(rect);
    if (type0 === 'caret') a.review = 'insert';
    delete a.width;
  } else if (type0 === 'polygon' || type0 === 'polyline') {
    const v = nums(g('Vertices'));
    if (!v || v.length < 4) return null;
    a.pts = v;
    const be = g('BE');
    if (type0 === 'polygon' && be && be.lookup && be.lookup(N('S'))?.toString() === '/C') a.type = 'cloud';
    const ic = g('IC');
    a.fill = !!(ic && nums(ic)?.length);
  } else if (type0 === 'stamp') {
    if (!rect) return null;
    a.rect = normRect(rect);
    a.type = fernaType === '/signature' ? 'signature' : 'stamp';
    a.label = text(g('FernaLabel'));
    a.sub = text(g('FernaSub'));
    const img = text(g('FernaImage'));
    if (img) a.image = img;
    delete a.width;
  } else if (type0 === 'redact') {
    const q = nums(g('QuadPoints'));
    a.rects = [];
    if (q && q.length >= 8) for (let i = 0; i + 7 < q.length; i += 8) { const xs = [q[i], q[i + 2], q[i + 4], q[i + 6]], ys = [q[i + 1], q[i + 3], q[i + 5], q[i + 7]]; a.rects.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]); }
    else if (rect) a.rects.push(normRect(rect));
    if (!a.rects.length) return null;
    delete a.width;
  }
  return a;
}

// ------------------------------------------------------------------ export
const K = 0.5522847498;

function rgbOps(hex, stroke) {
  const [r, g, b] = hexToRgb(hex || '#000000');
  return `${f(r)} ${f(g)} ${f(b)} ${stroke ? 'RG' : 'rg'}`;
}

function inkPathOps(flat) {
  const { start, segs } = smoothQuad(flat);
  let s = `${f(start[0])} ${f(start[1])} m\n`;
  if (flat.length === 2) return s + `${f(start[0] + 0.01)} ${f(start[1])} l\n`;
  let p0 = start;
  for (const [cx, cy, x, y] of segs) {
    // quadratic → cubic
    const c1x = p0[0] + (2 / 3) * (cx - p0[0]), c1y = p0[1] + (2 / 3) * (cy - p0[1]);
    const c2x = x + (2 / 3) * (cx - x), c2y = y + (2 / 3) * (cy - y);
    s += `${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(x)} ${f(y)} c\n`;
    p0 = [x, y];
  }
  return s;
}

function ellipseOps(x1, y1, x2, y2) {
  const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, rx = (x2 - x1) / 2, ry = (y2 - y1) / 2;
  const ox = rx * K, oy = ry * K;
  return `${f(cx - rx)} ${f(cy)} m\n` +
    `${f(cx - rx)} ${f(cy + oy)} ${f(cx - ox)} ${f(cy + ry)} ${f(cx)} ${f(cy + ry)} c\n` +
    `${f(cx + ox)} ${f(cy + ry)} ${f(cx + rx)} ${f(cy + oy)} ${f(cx + rx)} ${f(cy)} c\n` +
    `${f(cx + rx)} ${f(cy - oy)} ${f(cx + ox)} ${f(cy - ry)} ${f(cx)} ${f(cy - ry)} c\n` +
    `${f(cx - ox)} ${f(cy - ry)} ${f(cx - rx)} ${f(cy - oy)} ${f(cx - rx)} ${f(cy)} c\n`;
}

function wrapLines(font, str, size, maxW) {
  const out = [];
  for (const para of str.split('\n')) {
    if (!para) { out.push(''); continue; }
    const words = para.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      const cand = line + w;
      if (line && safeWidth(font, cand.trimEnd(), size) > maxW) {
        out.push(line.trimEnd());
        line = w.trimStart();
        // very long word: hard-break
        while (safeWidth(font, line, size) > maxW && line.length > 1) {
          let k = line.length - 1;
          while (k > 1 && safeWidth(font, line.slice(0, k), size) > maxW) k--;
          out.push(line.slice(0, k));
          line = line.slice(k);
        }
      } else line = cand;
    }
    out.push(line.trimEnd());
  }
  return out;
}
function sanitize(font, s) {
  try { font.encodeText(s); return s; } catch {
    return Array.from(s).map((ch) => { try { font.encodeText(ch); return ch; } catch { return '?'; } }).join('');
  }
}
function safeWidth(font, s, size) { try { return font.widthOfTextAtSize(sanitize(font, s), size); } catch { return s.length * size * 0.5; } }

// encryption: null | {userPassword, ownerPassword?, algorithm, permissions?, ownerOnly?}
export async function exportPdf(baseBytes, annotations, rotations, { encryption = null, outline = null } = {}) {
  const { PDFDocument, PDFName, PDFHexString, PDFString, degrees, StandardFonts } = L();
  const doc = await PDFDocument.load(baseBytes, { updateMetadata: false });
  const ctx = doc.context;
  const pages = doc.getPages();
  let helv = null, helvB = null;

  rotations.forEach((r, i) => { if (r != null && pages[i]) pages[i].setRotation(degrees(r)); });

  for (const a of annotations) {
    const page = pages[a.page];
    if (!page) continue;
    const op = a.opacity ?? 1;
    const [cr, cg, cb] = hexToRgb(a.color || '#000000');
    const rect = bbox(a);
    const pad = 1;
    const R = [rect[0] - pad, rect[1] - pad, rect[2] + pad, rect[3] + pad];
    const dict = {
      Type: 'Annot',
      Rect: R.map((v) => +f(v)),
      C: [cr, cg, cb].map((v) => +f(v)),
      CA: +f(op),
      F: 4,
      NM: PDFHexString.fromText(a.id),
      M: PDFString.fromDate(new Date(a.modified || Date.now())),
      P: page.ref
    };
    if (a.contents) dict.Contents = PDFHexString.fromText(a.contents);
    if (a.created) dict.CreationDate = PDFString.fromDate(new Date(a.created));
    if (a.reviewColor) dict.FernaRC = PDFString.of(a.reviewColor);
    if (a.applied) { dict.F = 32; dict.FernaApplied = true; }
    if (a.note) dict.FernaNote = PDFHexString.fromText(a.note);
    if (a.replacement && a.review === 'replace') dict.FernaReplacement = PDFHexString.fromText(a.replacement);
    if (a.author) dict.T = PDFHexString.fromText(a.author);
    let ops = '';
    const res = { ExtGState: { GS0: { Type: 'ExtGState', CA: +f(op), ca: +f(op) } } };

    switch (a.type) {
      case 'highlight': case 'underline': case 'strikeout': case 'squiggly': {
        dict.Subtype = { highlight: 'Highlight', underline: 'Underline', strikeout: 'StrikeOut', squiggly: 'Squiggly' }[a.type];
        const q = [];
        for (const r of a.rects) {
          const c = orientedCorners(r, a.upright || [0, 1]);
          q.push(...c.ul, ...c.ur, ...c.ll, ...c.lr);
        }
        dict.QuadPoints = q.map((v) => +f(v));
        if (a.text) dict.FernaText = PDFHexString.fromText(a.text);
        if (a.area) dict.FernaType = 'area';
        if (a.type === 'highlight') {
          res.ExtGState.GS0.BM = 'Multiply';
          ops = `/GS0 gs\n${rgbOps(a.color)}\n`;
          for (const r of a.rects) { const [x1, y1, x2, y2] = normRect(r); ops += `${f(x1)} ${f(y1)} ${f(x2 - x1)} ${f(y2 - y1)} re f\n`; }
        } else {
          ops = `/GS0 gs\n${rgbOps(a.color, true)}\n0 J 1 j\n`;
          for (const s of markupStrokes(a)) {
            ops += `${f(s.width)} w\n`;
            if (s.kind === 'line') ops += `${f(s.pts[0][0])} ${f(s.pts[0][1])} m ${f(s.pts[1][0])} ${f(s.pts[1][1])} l S\n`;
            else { ops += `${f(s.pts[0])} ${f(s.pts[1])} m\n`; for (let i = 2; i < s.pts.length; i += 2) ops += `${f(s.pts[i])} ${f(s.pts[i + 1])} l\n`; ops += 'S\n'; }
          }
        }
        break;
      }
      case 'ink': case 'marker': {
        dict.Subtype = 'Ink';
        dict.InkList = a.paths.map((p) => p.map((v) => +f(v)));
        dict.BS = { Type: 'Border', W: +f(a.width || 1), S: 'S' };
        if (a.type === 'marker') { dict.FernaType = 'marker'; res.ExtGState.GS0.BM = 'Multiply'; }
        ops = `/GS0 gs\n${rgbOps(a.color, true)}\n${f(a.width || 1)} w\n${a.type === 'marker' ? '0 J' : '1 J'} 1 j\n`;
        for (const p of a.paths) ops += inkPathOps(p) + 'S\n';
        break;
      }
      case 'rect': case 'ellipse': {
        dict.Subtype = a.type === 'rect' ? 'Square' : 'Circle';
        const w = a.width || 1;
        dict.BS = { Type: 'Border', W: +f(w), S: 'S' };
        const [x1, y1, x2, y2] = normRect(a.rect);
        dict.Rect = [x1, y1, x2, y2].map((v) => +f(v));
        if (a.fill) { dict.IC = [cr, cg, cb].map((v) => +f(v)); res.ExtGState.GS0.ca = +f(op * 0.35); }
        const ix1 = x1 + w / 2, iy1 = y1 + w / 2, ix2 = x2 - w / 2, iy2 = y2 - w / 2;
        ops = `/GS0 gs\n${rgbOps(a.color, true)}\n${a.fill ? rgbOps(a.color) + '\n' : ''}${f(w)} w\n`;
        ops += a.type === 'rect' ? `${f(ix1)} ${f(iy1)} ${f(ix2 - ix1)} ${f(iy2 - iy1)} re\n` : ellipseOps(ix1, iy1, ix2, iy2);
        ops += a.fill ? 'B\n' : 'S\n';
        break;
      }
      case 'line': case 'arrow': {
        dict.Subtype = 'Line';
        dict.L = a.line.map((v) => +f(v));
        dict.BS = { Type: 'Border', W: +f(a.width || 1), S: 'S' };
        if (a.type === 'arrow') dict.LE = ['None', 'OpenArrow'];
        const [x1, y1, x2, y2] = a.line;
        ops = `/GS0 gs\n${rgbOps(a.color, true)}\n${f(a.width || 1)} w 1 J 1 j\n${f(x1)} ${f(y1)} m ${f(x2)} ${f(y2)} l S\n`;
        if (a.type === 'arrow') {
          const h = arrowHead(a);
          ops += `${f(h[0][0])} ${f(h[0][1])} m ${f(h[1][0])} ${f(h[1][1])} l ${f(h[2][0])} ${f(h[2][1])} l S\n`;
        }
        break;
      }
      case 'freetext': {
        dict.Subtype = 'FreeText';
        helv ||= doc.embedStandardFont(StandardFonts.Helvetica);
        const fs = a.fontSize || 12;
        const [x1, y1, x2, y2] = normRect(a.rect);
        dict.Rect = [x1, y1, x2, y2].map((v) => +f(v));
        dict.Contents = PDFHexString.fromText(a.text || '');
        dict.DA = PDFString.of(`/Helv ${f(fs)} Tf ${rgbOps(a.color)}`);
        dict.BS = { Type: 'Border', W: 0 };
        delete dict.C;
        const up = a.upright || [0, 1];
        if (up[0] !== 0 || up[1] !== 1) dict.FernaUp = up;
        const c = orientedCorners([x1, y1, x2, y2], up);
        const lines = wrapLines(helv, a.text || '', fs, c.along + 0.5);
        res.Font = { Helv: helv.ref };
        ops = `/GS0 gs\nq\n${f(c.rt[0])} ${f(c.rt[1])} ${f(up[0])} ${f(up[1])} ${f(c.ul[0])} ${f(c.ul[1])} cm\nBT\n/Helv ${f(fs)} Tf\n${rgbOps(a.color)}\n`;
        lines.forEach((ln, i) => {
          const y = -(0.1 * fs + 0.77 * fs) - i * 1.2 * fs;
          ops += `1 0 0 1 0 ${f(y)} Tm\n${helv.encodeText(sanitize(helv, ln)).toString()} Tj\n`;
        });
        ops += 'ET\nQ\n';
        break;
      }
      case 'note': {
        dict.Subtype = 'Text';
        dict.Name = 'Comment';
        dict.Open = false;
        const [x1, y1] = normRect(a.rect);
        const s = 20;
        dict.Rect = [x1, y1, x1 + s, y1 + s].map((v) => +f(v));
        ops = `${rgbOps(a.color)}\n0.25 0.25 0.25 RG 1 w\n${f(x1 + 1)} ${f(y1 + 1)} ${s - 2} ${s - 2} re B\n` +
          `${f(x1 + 5)} ${f(y1 + 13)} m ${f(x1 + 15)} ${f(y1 + 13)} l S\n${f(x1 + 5)} ${f(y1 + 9)} m ${f(x1 + 12)} ${f(y1 + 9)} l S\n`;
        delete dict.CA;
        break;
      }
      case 'caret': {
        dict.Subtype = 'Caret';
        const [x1, y1, x2, y2] = normRect(a.rect);
        dict.Rect = [x1, y1, x2, y2].map((v) => +f(v));
        dict.Sy = 'None';
        ops = `${rgbOps(a.color, true)}\n1.2 w 1 j\n${f(x1 + 0.6)} ${f(y1 + 0.6)} m ${f((x1 + x2) / 2)} ${f(y2 - 0.6)} l ${f(x2 - 0.6)} ${f(y1 + 0.6)} l S\n`;
        delete dict.CA;
        break;
      }
      case 'polygon': case 'polyline': case 'cloud': {
        dict.Subtype = a.type === 'polyline' ? 'PolyLine' : 'Polygon';
        dict.Vertices = a.pts.map((v) => +f(v));
        dict.BS = { Type: 'Border', W: +f(a.width || 1), S: 'S' };
        if (a.type === 'cloud') dict.BE = { S: 'C', I: 1 };
        const fill = a.fill && a.type !== 'polyline';
        if (fill) { dict.IC = [cr, cg, cb].map((v) => +f(v)); res.ExtGState.GS0.ca = +f(op * 0.35); }
        ops = `/GS0 gs\n${rgbOps(a.color, true)}\n${fill ? rgbOps(a.color) + '\n' : ''}${f(a.width || 1)} w 1 J 1 j\n`;
        const p = a.pts;
        if (a.type === 'cloud') ops += cloudOps(p);
        else { ops += `${f(p[0])} ${f(p[1])} m\n`; for (let i = 2; i + 1 < p.length; i += 2) ops += `${f(p[i])} ${f(p[i + 1])} l\n`; if (a.type === 'polygon') ops += 'h\n'; }
        ops += a.type === 'polyline' ? 'S\n' : fill ? 'B\n' : 'S\n';
        break;
      }
      case 'stamp': case 'signature': {
        dict.Subtype = 'Stamp';
        dict.FernaType = a.type;
        const [x1, y1, x2, y2] = normRect(a.rect);
        dict.Rect = [x1, y1, x2, y2].map((v) => +f(v));
        dict.Name = a.type === 'signature' ? 'Ferna-Signature' : 'Ferna-' + String(a.label || 'Stamp').replace(/[^A-Za-z0-9]+/g, '');
        if (a.label) dict.FernaLabel = PDFHexString.fromText(a.label);
        if (a.sub) dict.FernaSub = PDFHexString.fromText(a.sub);
        delete dict.CA;
        if (a.image) {
          dict.FernaImage = PDFString.of(a.image);
          const img = await embedDataUrl(doc, a.image);
          res.XObject = { Im0: img.ref };
          ops = `q ${f(x2 - x1)} 0 0 ${f(y2 - y1)} ${f(x1)} ${f(y1)} cm /Im0 Do Q\n`;
        } else {
          helvB ||= doc.embedStandardFont(StandardFonts.HelveticaBold);
          helv ||= doc.embedStandardFont(StandardFonts.Helvetica);
          res.Font = { HB: helvB.ref, H: helv.ref };
          const w = x2 - x1, h = y2 - y1;
          const label = sanitize(helvB, a.label || 'STAMP');
          const sub = a.sub ? sanitize(helv, a.sub) : '';
          let fs = Math.min(h * (sub ? 0.42 : 0.6), (w - 8) / Math.max(1, helvB.widthOfTextAtSize(label, 1)));
          const fs2 = Math.min(h * 0.22, sub ? (w - 8) / Math.max(1, helv.widthOfTextAtSize(sub, 1)) : 99);
          const lw = Math.max(1, h * 0.05);
          ops = `${rgbOps(a.color, true)}\n${rgbOps(a.color)}\n${f(lw)} w\n${roundRectOps(x1 + lw, y1 + lw, x2 - lw, y2 - lw, Math.min(h * 0.18, 8))}S\n`;
          const tw = helvB.widthOfTextAtSize(label, fs);
          const ty = sub ? y1 + h * 0.46 : y1 + (h - fs * 0.7) / 2;
          ops += `BT /HB ${f(fs)} Tf ${f(x1 + (w - tw) / 2)} ${f(ty)} Td ${helvB.encodeText(label).toString()} Tj ET\n`;
          if (sub) { const sw = helv.widthOfTextAtSize(sub, fs2); ops += `BT /H ${f(fs2)} Tf ${f(x1 + (w - sw) / 2)} ${f(y1 + h * 0.16)} Td ${helv.encodeText(sub).toString()} Tj ET\n`; }
        }
        break;
      }
      case 'redact': {
        dict.Subtype = 'Redact';
        const q = [];
        for (const r of a.rects) { const [x1, y1, x2, y2] = normRect(r); q.push(x1, y2, x2, y2, x1, y1, x2, y1); }
        dict.QuadPoints = q.map((v) => +f(v));
        dict.IC = [0, 0, 0];
        dict.C = [1, 0, 0];
        ops = `1 0 0 RG 1 w [3 2] 0 d\n` + a.rects.map((r) => { const [x1, y1, x2, y2] = normRect(r); return `${f(x1)} ${f(y1)} ${f(x2 - x1)} ${f(y2 - y1)} re S`; }).join('\n') + '\n';
        delete dict.CA;
        break;
      }
      default: continue;
    }
    // Review edits are written the way Acrobat writes them: "delete" = StrikeOut with intent StrikeOutTextEdit;
    // "replace" = a Caret holding the new text plus that StrikeOut grouped with it (IRT + RT /Group).
    let groupWith = null;
    if (a.type === 'strikeout' && (a.review === 'delete' || a.review === 'replace')) {
      dict.IT = 'StrikeOutTextEdit';
      if (a.review === 'replace') {
        const last = normRect(a.rects[a.rects.length - 1]);
        const h = last[3] - last[1];
        const crt = [last[2] - h * 0.3, last[1] - h * 0.15, last[2] + h * 0.3, last[1] + h * 0.45];
        const cdict = {
          Type: 'Annot', Subtype: 'Caret', Rect: crt.map((v) => +f(v)), C: dict.C, F: 4, Sy: 'None', P: page.ref,
          NM: PDFHexString.fromText(a.id + '-caret'), M: dict.M, Contents: PDFHexString.fromText(a.replacement || ''),
          T: dict.T || PDFHexString.fromText(a.author || '')
        };
        if (a.created) cdict.CreationDate = PDFString.fromDate(new Date(a.created));
        const cap = ctx.flateStream(`${rgbOps(a.color, true)}\n1.2 w\n${f(crt[0] + 0.5)} ${f(crt[1] + 0.5)} m ${f((crt[0] + crt[2]) / 2)} ${f(crt[3] - 0.5)} l ${f(crt[2] - 0.5)} ${f(crt[1] + 0.5)} l S\n`, { Type: 'XObject', Subtype: 'Form', BBox: cdict.Rect });
        cdict.AP = { N: ctx.register(cap) };
        groupWith = ctx.register(ctx.obj(cdict));
        page.node.addAnnot(groupWith);
        dict.IRT = groupWith;
        dict.RT = 'Group';
      }
    }
    if (a.type === 'freetext' && a.callout) {
      const [bx1, by1, bx2, by2] = normRect(a.rect);
      const join = calloutJoin(a);
      const ux1 = Math.min(bx1, a.callout[0]) - 2, uy1 = Math.min(by1, a.callout[1]) - 2, ux2 = Math.max(bx2, a.callout[0]) + 2, uy2 = Math.max(by2, a.callout[1]) + 2;
      dict.IT = 'FreeTextCallout';
      dict.CL = [a.callout[0], a.callout[1], join[0], join[1]].map((v) => +f(v));
      dict.FernaBox = [bx1, by1, bx2, by2].map((v) => +f(v));
      dict.RD = [bx1 - ux1, by1 - uy1, ux2 - bx2, uy2 - by2].map((v) => +f(v));
      dict.Rect = [ux1, uy1, ux2, uy2].map((v) => +f(v));
      dict.LE = 'OpenArrow';
      ops += `${rgbOps(a.color, true)}\n0.8 w\n${f(bx1)} ${f(by1)} ${f(bx2 - bx1)} ${f(by2 - by1)} re S\n${f(a.callout[0])} ${f(a.callout[1])} m ${f(join[0])} ${f(join[1])} l S\n`;
    }
    const apDict = { Type: 'XObject', Subtype: 'Form', BBox: dict.Rect, Resources: res };
    const ap = ctx.flateStream(ops, apDict);
    dict.AP = { N: ctx.register(ap) };
    const ref = ctx.register(ctx.obj(dict));
    page.node.addAnnot(ref);
    // replies and review states, as Text annotations "in reply to" this one (or to its caret)
    const target = groupWith || ref;
    const small = (() => { const b = bbox(a); return [b[2], b[3] - 16, b[2] + 16, b[3]].map((v) => +f(v)); })();
    for (const r of a.replies || []) {
      const rd = { Type: 'Annot', Subtype: 'Text', Rect: small, IRT: target, P: page.ref, F: 4 | 8 | 16, Open: false, Name: 'Comment',
        NM: PDFHexString.fromText(r.id || uid()), T: PDFHexString.fromText(r.author || ''), Contents: PDFHexString.fromText(r.text || ''),
        M: PDFString.fromDate(new Date(r.date || Date.now())), CreationDate: PDFString.fromDate(new Date(r.date || Date.now())), C: dict.C || [1, 0.83, 0] };
      page.node.addAnnot(ctx.register(ctx.obj(rd)));
    }
    for (const stt of a.statusHistory || (a.status ? [a.status] : [])) {
      const sd = { Type: 'Annot', Subtype: 'Text', Rect: small, IRT: target, P: page.ref, F: 32, Open: false, Name: 'Comment',
        NM: PDFHexString.fromText(uid()), T: PDFHexString.fromText(stt.author || ''), StateModel: 'Review', State: PDFString.of(stt.state),
        Contents: PDFHexString.fromText(`${stt.state} set by ${stt.author || 'reviewer'}`), M: PDFString.fromDate(new Date(stt.date || Date.now())) };
      page.node.addAnnot(ctx.register(ctx.obj(sd)));
    }
  }
  if (outline) writeOutline(doc, pages, outline);
  if (encryption) {
    // A random owner password keeps the author's restrictions in force; otherwise the open password is also the owner password.
    const owner = encryption.ownerPassword || (encryption.permissions || encryption.ownerOnly ? randomPassword() : encryption.userPassword);
    doc.encrypt({
      userPassword: encryption.ownerOnly ? '' : encryption.userPassword,
      ownerPassword: owner,
      permissions: encryption.permissions || ALL_PERMISSIONS,
      algorithm: encryption.algorithm || 'AES-256'
    });
    encryptStrings(doc);
  }
  return doc.save({ useObjectStreams: false });
}

// pdf-lib encrypts only the streams of a document it protects; strings (comment text, authors, dates,
// bookmark titles, document properties, form values) would be written as plain text, which every reader
// then "decrypts" into garbage. Encrypt them here with the same per-object keys.
function encryptStrings(doc) {
  const { PDFName, PDFString, PDFHexString, PDFDict, PDFArray } = L();
  const ctx = doc.context;
  const sec = ctx.security;
  if (!sec) return;
  const encRef = ctx.trailerInfo.Encrypt;
  const SIG = PDFName.of('Sig'), TYPE = PDFName.of('Type'), CONTENTS = PDFName.of('Contents');
  const hex = (b) => { let h = ''; for (const x of b) h += (x < 16 ? '0' : '') + x.toString(16); return h; };
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (ref === encRef || (encRef && ref.objectNumber === encRef.objectNumber)) continue;
    const enc = sec.getEncryptFn(ref.objectNumber, ref.generationNumber);
    const fix = (v, parent) => {
      if (v instanceof PDFString || v instanceof PDFHexString) return PDFHexString.of(hex(enc(v.asBytes())));
      if (v instanceof PDFArray) { for (let i = 0; i < v.size(); i++) { const x = fix(v.get(i)); if (x) v.set(i, x); } return null; }
      if (v instanceof PDFDict) {
        const sig = v.get(TYPE) === SIG;                          // a signature's /Contents is never encrypted
        for (const [k, x] of v.entries()) { if (sig && k === CONTENTS) continue; const y = fix(x); if (y) v.set(k, y); }
      }
      return null;
    };
    if (obj instanceof PDFDict || obj instanceof PDFArray) fix(obj);
    else if (obj && obj.dict instanceof PDFDict) fix(obj.dict);
    else if (obj instanceof PDFString || obj instanceof PDFHexString) ctx.assign(ref, PDFHexString.of(hex(enc(obj.asBytes()))));
  }
}

// Replace the document outline (bookmarks) with a flat list [{title, page, y, level}].
function writeOutline(doc, pages, list) {
  const { PDFName, PDFHexString, PDFNumber } = L();
  const ctx = doc.context;
  const catalog = doc.catalog;
  if (!list.length) { catalog.delete(PDFName.of('Outlines')); return; }
  const root = { ref: ctx.nextRef(), children: [], parent: null };
  const stack = [{ level: 0, node: root }];
  for (const c of list) {
    if (!pages[c.page]) continue;
    while (stack.length > 1 && stack[stack.length - 1].level >= c.level) stack.pop();
    const node = { ref: ctx.nextRef(), children: [], parent: stack[stack.length - 1].node, c };
    node.parent.children.push(node);
    stack.push({ level: c.level, node });
  }
  const build = (n, depth = 1) => {
    n.children.forEach((ch, i) => {
      const page = pages[ch.c.page];
      const top = ch.c.y != null ? ch.c.y + 4 : page.getHeight();
      const dict = {
        Title: PDFHexString.fromText(ch.c.title),
        Parent: n.ref,
        Dest: [page.ref, 'XYZ', null, +top.toFixed(2), null]
      };
      if (i > 0) dict.Prev = n.children[i - 1].ref;
      if (i < n.children.length - 1) dict.Next = n.children[i + 1].ref;
      if (ch.children.length) {
        dict.First = ch.children[0].ref;
        dict.Last = ch.children[ch.children.length - 1].ref;
        dict.Count = depth === 1 ? ch.children.length : -ch.children.length; // top level open, deeper levels closed
      }
      ctx.assign(ch.ref, ctx.obj(dict));
      build(ch, depth + 1);
    });
  };
  build(root);
  const rootDict = { Type: 'Outlines', Count: root.children.length + root.children.reduce((a, ch) => a + ch.children.length, 0) };
  if (root.children.length) { rootDict.First = root.children[0].ref; rootDict.Last = root.children[root.children.length - 1].ref; }
  ctx.assign(root.ref, ctx.obj(rootDict));
  catalog.set(PDFName.of('Outlines'), root.ref);
  catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
  void PDFNumber;
}

function randomPassword() {
  const a = new Uint8Array(24);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

function roundRectOps(x1, y1, x2, y2, r) {
  const k = r * K;
  return `${f(x1 + r)} ${f(y1)} m ${f(x2 - r)} ${f(y1)} l ${f(x2 - r + k)} ${f(y1)} ${f(x2)} ${f(y1 + r - k)} ${f(x2)} ${f(y1 + r)} c ` +
    `${f(x2)} ${f(y2 - r)} l ${f(x2)} ${f(y2 - r + k)} ${f(x2 - r + k)} ${f(y2)} ${f(x2 - r)} ${f(y2)} c ` +
    `${f(x1 + r)} ${f(y2)} l ${f(x1 + r - k)} ${f(y2)} ${f(x1)} ${f(y2 - r + k)} ${f(x1)} ${f(y2 - r)} c ` +
    `${f(x1)} ${f(y1 + r)} l ${f(x1)} ${f(y1 + r - k)} ${f(x1 + r - k)} ${f(y1)} ${f(x1 + r)} ${f(y1)} c h\n`;
}
// cloud scallops as cubic curves (each arc bulges outwards by its radius)
function cloudOps(pts) {
  const arcs = cloudArcs(pts);
  if (!arcs.length) return '';
  let s = `${f(arcs[0].a[0])} ${f(arcs[0].a[1])} m\n`;
  for (const c of arcs) {
    const [ax, ay] = c.a, [bx, by] = c.b;
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    // outward normal (sweep 0 → left of travel in SVG terms = right in PDF terms after the flip)
    const sgn = c.sweep ? 1 : -1;
    const nx = (dy / len) * sgn, ny = (-dx / len) * sgn;
    const h = len * 0.55;
    s += `${f(ax + nx * h)} ${f(ay + ny * h)} ${f(bx + nx * h)} ${f(by + ny * h)} ${f(bx)} ${f(by)} c\n`;
    void mx; void my;
  }
  return s + 'h\n';
}
async function embedDataUrl(doc, url) {
  const m = /^data:image\/(png|jpe?g);base64,(.*)$/i.exec(url || '');
  if (!m) throw new Error('Unsupported picture');
  const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  return /png/i.test(m[1]) ? doc.embedPng(bytes) : doc.embedJpg(bytes);
}
