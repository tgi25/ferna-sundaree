// Replacing the document's content (edits, page operations) while keeping annotations, position and undo history.
import { getDocument } from '../../../lib/pdfjs/pdf.min.mjs';
import { toast } from '../util.js';
import { app, call } from './index.js';

const LIB = new URL('../../../lib/pdfjs/', import.meta.url).href;
let busy = Promise.resolve();
export const changeListeners = [];

// Load new base bytes into the viewer. pageMap (optional): old page index → new page index (or -1 = deleted),
// used to move annotations and rotations with their pages.
export async function loadBase(bytes, { pageMap = null, keepPage = true } = {}) {
  const { state, viewer, store } = app;
  const rotations = viewer.pages.map((pv) => pv.userRot || 0);
  const cur = viewer.current ?? 0;
  const pv0 = viewer.pages[cur];
  const offset = pv0 ? app.container.scrollTop - pv0.div.offsetTop : 0;
  state.baseBytes = bytes;
  const old = state.doc;
  const task = getDocument({
    data: bytes.slice(), cMapUrl: LIB + 'cmaps/', cMapPacked: true, standardFontDataUrl: LIB + 'standard_fonts/',
    wasmUrl: LIB + 'wasm/', iccUrl: LIB + 'iccs/', isEvalSupported: false, enableXfa: false
  });
  const pdf = await task.promise;
  state.doc = pdf;
  if (pageMap) {
    // move annotations with their pages
    const items = store.all();
    for (const a of items) {
      const to = pageMap[a.page];
      if (to == null || to < 0) store.items.delete(a.id);
      else if (to !== a.page) { a.page = to; }
    }
  }
  app.doctext.reset();
  viewer.actualText?.reset?.();
  app.refPopup?.close?.();
  app.search?.reset?.();
  await viewer.setDocument(pdf);
  // restore user rotations
  let rotChanged = false;
  viewer.pages.forEach((pv, i) => {
    let r = 0;
    if (pageMap) { const from = pageMap.indexOf(i); r = from >= 0 ? rotations[from] : 0; } else r = rotations[i] || 0;
    if (r) { pv.userRot = r; rotChanged = true; }
  });
  if (rotChanged) viewer.layout({ keepAnchor: false });
  app.renderAllAnnotations();
  await app.sidebar.setDocument(pdf);
  document.querySelector('#pageCount').textContent = '/ ' + pdf.numPages;
  if (keepPage) {
    const target = pageMap ? Math.max(0, Math.min(pdf.numPages - 1, pageMap[cur] >= 0 ? pageMap[cur] : cur)) : Math.min(cur, pdf.numPages - 1);
    const pv = viewer.pages[target];
    if (pv) app.container.scrollTop = pv.div.offsetTop + (pageMap ? 0 : offset);
  }
  app.updatePageUI();
  try { await old?.destroy(); } catch { /* ignore */ }
  for (const f of changeListeners) { try { f(); } catch (e) { console.error(e); } }
}

// Run an edit that turns the current base bytes into new ones, with undo/redo.
// fn(bytes) → {bytes, pageMap?, inverseMap?} ; label for messages
export function applyEdit(label, fn) {
  const run = async () => {
    const { state, store } = app;
    if (!state.doc) throw new Error('Open a PDF first.');
    if (state.encrypted) throw new Error('This PDF’s encryption cannot be rewritten, so it cannot be edited.');
    const before = state.baseBytes;
    let res;
    app.setLoading(true, label + '…');
    try { res = await fn(before); } finally { app.setLoading(false); }
    if (!res || !res.bytes) return null;
    const after = res.bytes;
    const fwdMap = res.pageMap || null;
    const backMap = res.inverseMap || (fwdMap ? invertMap(fwdMap, res.newCount) : null);
    // annotations removed by a page deletion are restored on undo
    const removed = fwdMap ? store.all().filter((a) => fwdMap[a.page] == null || fwdMap[a.page] < 0).map((a) => JSON.parse(JSON.stringify(a))) : [];
    await loadBase(after, { pageMap: fwdMap });
    let first = true;
    store.pushCustom({
      redo: () => {
        if (first) { first = false; return; }
        loadBase(after, { pageMap: fwdMap }).catch((e) => toast(e.message, 5000));
      },
      undo: () => loadBase(before, { pageMap: backMap }).then(() => {
        for (const a of removed) store.items.set(a.id, JSON.parse(JSON.stringify(a)));
        if (removed.length) app.renderAllAnnotations();
      }).catch((e) => toast(e.message, 5000))
    });
    app.updateUndoUI();
    return res;
  };
  const p = busy.then(run, run);
  busy = p.catch(() => {});
  return p.catch((e) => { console.error(e); toast(label + ' failed: ' + (e.message || e), 6000); return null; });
}

function invertMap(map, newCount) {
  const n = newCount ?? (Math.max(-1, ...map) + 1);
  const inv = new Array(n).fill(-1);
  map.forEach((to, from) => { if (to >= 0 && inv[to] < 0) inv[to] = from; });
  return inv;
}

export async function findFont(q) {
  try { return await call('findFont', q); } catch { return null; }
}
