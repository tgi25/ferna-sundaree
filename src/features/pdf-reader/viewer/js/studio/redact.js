// Redaction: mark areas (or selected text), then apply — the text under the marks is removed from the file,
// pictures are removed or blacked out, and black boxes are drawn. Also: remove hidden information.
/* global PDFLib */
import { el, toast, uid } from '../util.js';
import { app, command, need, dialog } from './index.js';
import { applyEdit } from './docops.js';
import * as E from './editops.js';
import { normRect } from '../annots.js';
import { getDocument } from '../../../lib/pdfjs/pdf.min.mjs';

let drawing = false;

export function init() {
  window.__studioTools ||= {};
  window.__studioTools.redact = () => { if (need()) startMarking(); };
  command('applyRedactions', () => need() && applyDialog());
  command('sanitize', () => need() && sanitizeDialog());
}

function startMarking() {
  const info = app.tools.selectionInfo();
  if (info) {
    for (const [page, { rects }] of info.byPage) app.store.add({ id: uid(), page, type: 'redact', color: '#d00000', rects: rects.map(normRect), created: Date.now() });
    window.getSelection()?.removeAllRanges();
    toast('Marked for redaction. Choose Apply redactions to remove it permanently.', 4000);
    return;
  }
  if (drawing) return;
  drawing = true;
  app.setTool('select');
  document.body.classList.add('rv-picking');
  toast('Drag over the areas to redact. Press Esc when finished.', 4000);
  const ghost = el('div', { class: 'ed-ghost redact' });
  const down = (e) => {
    const pv = app.viewer.pageFromEvent(e);
    if (!pv || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const sx = e.clientX, sy = e.clientY;
    document.body.append(ghost);
    const move = (ev) => Object.assign(ghost.style, { left: Math.min(sx, ev.clientX) + 'px', top: Math.min(sy, ev.clientY) + 'px', width: Math.abs(ev.clientX - sx) + 'px', height: Math.abs(ev.clientY - sy) + 'px' });
    const up = (ev) => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      ghost.remove();
      if (Math.abs(ev.clientX - sx) < 4 || Math.abs(ev.clientY - sy) < 4) return;
      const [X1, Y1] = pv.clientToPdf(sx, sy), [X2, Y2] = pv.clientToPdf(ev.clientX, ev.clientY);
      app.store.add({ id: uid(), page: pv.index, type: 'redact', color: '#d00000', rects: [normRect([X1, Y1, X2, Y2])], created: Date.now() });
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
  };
  const stop = (e) => {
    if (e && e.key !== 'Escape') return;
    e?.stopImmediatePropagation();
    drawing = false;
    document.body.classList.remove('rv-picking');
    app.container.removeEventListener('pointerdown', down, true);
    document.removeEventListener('keydown', stop, true);
  };
  app.container.addEventListener('pointerdown', down, true);
  document.addEventListener('keydown', stop, true);
}

async function applyDialog() {
  const marks = app.store.all().filter((a) => a.type === 'redact');
  if (!marks.length) { toast('Nothing is marked for redaction. Use Mark redaction first (select text, or drag over an area).', 5000); return; }
  const meta = el('input', { type: 'checkbox', checked: true });
  const body = el('div', {}, [
    el('p', { html: `<b>${marks.length}</b> area${marks.length === 1 ? '' : 's'} on ${new Set(marks.map((m) => m.page)).size} page(s) will be blacked out. The text under them is <b>removed from the file</b> and pictures under them are removed or blacked out. This cannot be undone after you save.` }),
    el('label', { class: 'chk' }, [meta, ' Also remove the document’s metadata (author, title, keywords)'])
  ]);
  const ok = await dialog({ title: 'Apply redactions', body, ok: 'Redact' });
  if (!ok) return;
  const areas = marks.flatMap((m) => m.rects.map((rect) => ({ page: m.page, rect: normRect(rect) })));
  let stats = null;
  const res = await applyEdit('Applying redactions', async (bytes) => {
    const r = await E.redact(bytes, areas, { imageFix: (pi, img, rects) => rasterFix(bytes, pi, img, rects) });
    stats = r;
    let out = r.bytes;
    if (meta.checked) out = await stripMeta(out, { metadataOnly: true });
    return { bytes: out };
  });
  if (!res) return;
  // the marks and any annotation inside a redacted area go too
  const ids = new Set(marks.map((m) => m.id));
  for (const a of app.store.all()) {
    if (ids.has(a.id)) continue;
    const b = E.union([...(a.rects || []), ...(a.rect ? [a.rect] : [])].map(normRect));
    if (areas.some((x) => x.page === a.page && b[0] < x.rect[2] && b[2] > x.rect[0] && b[1] < x.rect[3] && b[3] > x.rect[1])) ids.add(a.id);
  }
  app.store.removeMany([...ids]);
  toast(`Redacted: ${stats.removedGlyphs} characters and ${stats.removedImages} picture${stats.removedImages === 1 ? '' : 's'} removed. Save to make it permanent.`, 6000);
}

// A picture partly under a redaction: render it (from the page) and black out the redacted part.
async function rasterFix(bytes, pageIndex, img, rects) {
  const pdf = await getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  try {
    const page = await pdf.getPage(pageIndex + 1);
    const [x1, y1, x2, y2] = img.box;
    const scale = Math.min(4, Math.max(1.5, 1600 / Math.max(1, x2 - x1)));
    const vp = page.getViewport({ scale, rotation: 0 });
    const c = document.createElement('canvas');
    c.width = Math.ceil((x2 - x1) * scale); c.height = Math.ceil((y2 - y1) * scale);
    const g = c.getContext('2d');
    // shift so the picture's box fills the canvas
    const [vx, vy] = vp.convertToViewportPoint(x1, y2);
    g.translate(-vx, -vy);
    await page.render({ canvasContext: g, viewport: vp, annotationMode: 0 }).promise;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#000';
    for (const r of rects) {
      const [ax, ay] = vp.convertToViewportPoint(r[0], r[3]), [bx, by] = vp.convertToViewportPoint(r[2], r[1]);
      g.fillRect(ax - vx, ay - vy, bx - ax, by - ay);
    }
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9));
    return { data: new Uint8Array(await blob.arrayBuffer()), type: 'jpg' };
  } finally { pdf.destroy(); }
}

async function sanitizeDialog() {
  const body = el('div', {}, [
    el('p', { text: 'Removes information that is not visible on the pages:' }),
    el('ul', {}, ['Document properties (author, title, subject, keywords, creator) and XMP metadata', 'Embedded files and attachments', 'JavaScript and automatic actions', 'Page thumbnails and private application data'].map((t) => el('li', { text: t })))
  ]);
  const ok = await dialog({ title: 'Remove hidden information', body, ok: 'Remove' });
  if (!ok) return;
  const r = await applyEdit('Removing hidden information', async (bytes) => ({ bytes: await stripMeta(bytes) }));
  if (r) toast('Hidden information removed. Save to keep the change.', 4000);
}

async function stripMeta(bytes, { metadataOnly = false } = {}) {
  const { PDFDocument, PDFName, PDFDict } = PDFLib;
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const cat = doc.catalog;
  const N = (s) => PDFName.of(s);
  for (const k of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer']) { try { doc.getInfoDict().delete(N(k)); } catch { /* ignore */ } }
  cat.delete(N('Metadata'));
  if (!metadataOnly) {
    const names = cat.lookup(N('Names'));
    if (names instanceof PDFDict) { names.delete(N('JavaScript')); names.delete(N('EmbeddedFiles')); }
    cat.delete(N('OpenAction')); cat.delete(N('AA')); cat.delete(N('PieceInfo'));
    for (const p of doc.getPages()) { p.node.delete(N('Thumb')); p.node.delete(N('PieceInfo')); p.node.delete(N('AA')); }
  }
  return doc.save({ useObjectStreams: false });
}
