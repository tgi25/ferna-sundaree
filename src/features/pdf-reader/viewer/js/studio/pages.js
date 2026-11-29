// Page operations: organise (drag to reorder, rotate, delete, duplicate), insert blank pages or pages from other
// PDFs, extract, delete and duplicate pages.
/* global PDFLib */
import { $, el, toast } from '../util.js';
import { app, command, call, need, dialog, field, parsePages } from './index.js';
import { applyEdit } from './docops.js';

const L = () => PDFLib;
const load = (b) => L().PDFDocument.load(b, { updateMetadata: false });
const save = (d) => d.save({ useObjectStreams: false });
const cur = () => app.viewer.current ?? 0;
const n = () => app.state.doc?.numPages || 0;

export function init() {
  command('organise', () => need() && openOrganiser());
  command('insertBlank', () => need() && insertBlank(cur()));
  command('insertFile', () => need() && insertFileDialog());
  command('extract', () => need() && extractDialog());
  command('deletePages', () => need() && deleteDialog());
  command('duplicatePage', () => need() && reorder([...Array(n()).keys()].flatMap((i) => (i === cur() ? [i, i] : [i])), 'Duplicating the page'));
}

// ------------------------------------------------------------------ core operations
// plan: [{src: old index | 'blank' | {ext: k, idx}, rot: degrees}] ; ext: list of external PDFDocument bytes
export async function rebuild(plan, label, ext = []) {
  const oldN = n();
  const res = await applyEdit(label, async (bytes) => {
    const doc = await load(bytes);
    const { PDFName, PDFArray, PDFNumber } = L();
    const N = (k) => PDFName.of(k);
    const ctx = doc.context;
    const pages = doc.getPages();
    // pages may inherit these from intermediate page-tree nodes: copy them onto the pages first
    for (const pg of pages) {
      for (const key of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
        if (pg.node.get(N(key))) continue;
        let node = pg.node.lookup(N('Parent'));
        for (let k = 0; node && k < 50; k++) {
          const v = node.get(N(key));
          if (v) { pg.node.set(N(key), v); break; }
          node = node.lookup(N('Parent'));
        }
      }
    }
    const used = new Set();
    const extDocs = await Promise.all(ext.map((b) => load(b)));
    const refs = [];
    for (const it of plan) {
      let pg;
      if (it.src === 'blank') {
        const ref = pages[Math.min(Math.max(0, it.like ?? 0), pages.length - 1)];
        pg = doc.addPage(ref ? [ref.getWidth(), ref.getHeight()] : [595.28, 841.89]);
      } else if (typeof it.src === 'object') {
        [pg] = await doc.copyPages(extDocs[it.src.ext], [it.src.idx]);
      } else if (used.has(it.src)) {
        [pg] = await doc.copyPages(doc, [it.src]);
      } else { used.add(it.src); pg = pages[it.src]; }
      if (it.rot) pg.setRotation(L().degrees(((pg.getRotation().angle + it.rot) % 360 + 360) % 360));
      refs.push(pg.ref);
    }
    // a flat page tree in the new order
    const rootRef = doc.catalog.get(N('Pages'));
    const root = ctx.lookup(rootRef);
    const kids = PDFArray.withContext(ctx);
    for (const r of refs) { kids.push(r); ctx.lookup(r).set(N('Parent'), rootRef); }
    root.set(N('Kids'), kids);
    root.set(N('Count'), PDFNumber.of(refs.length));
    const pageMap = new Array(oldN).fill(-1);
    plan.forEach((it, k) => { if (typeof it.src === 'number' && pageMap[it.src] < 0) pageMap[it.src] = k; });
    return { bytes: await save(doc), pageMap, newCount: plan.length };
  });
  return res;
}
const keep = () => [...Array(n()).keys()].map((i) => ({ src: i }));
function reorder(order, label) { return rebuild(order.map((i) => ({ src: i })), label); }

function insertBlank(after) {
  const plan = keep();
  plan.splice(after + 1, 0, { src: 'blank', like: after });
  return rebuild(plan, 'Inserting a blank page').then((r) => { if (r) app.viewer.scrollToPage(after + 1); });
}

async function insertFileDialog() {
  const files = await call('pickPdfs', true);
  if (!files.length) return;
  const counts = [];
  for (const f of files) { try { counts.push((await load(f.bytes)).getPageCount()); } catch { toast(`“${f.name}” could not be read (it may be password-protected).`, 5000); return; } }
  const where = el('select', {}, [['after', `After the current page (${cur() + 1})`], ['before', `Before the current page (${cur() + 1})`], ['end', 'At the end'], ['start', 'At the beginning']].map(([v, t]) => el('option', { value: v, text: t })));
  const range = el('input', { type: 'text', placeholder: 'All pages, or e.g. 1-3, 5' });
  const body = el('div', {}, [
    el('p', { text: files.map((f, k) => `${f.name} (${counts[k]} page${counts[k] === 1 ? '' : 's'})`).join(', ') }),
    field('Insert', where), files.length === 1 ? field('Pages', range) : null
  ].filter(Boolean));
  const ok = await dialog({ title: 'Insert pages from a file', body, ok: 'Insert', onOk: () => { if (range.value.trim()) parsePages(range.value, counts[0]); return true; } });
  if (!ok) return;
  const add = [];
  files.forEach((f, k) => {
    const idx = files.length === 1 && range.value.trim() ? parsePages(range.value, counts[0]) : [...Array(counts[k]).keys()];
    for (const i of idx) add.push({ src: { ext: k, idx: i } });
  });
  const plan = keep();
  const at = { after: cur() + 1, before: cur(), end: plan.length, start: 0 }[where.value];
  plan.splice(at, 0, ...add);
  const r = await rebuild(plan, 'Inserting pages', files.map((f) => f.bytes));
  if (r) { app.viewer.scrollToPage(at); toast(`Inserted ${add.length} page${add.length === 1 ? '' : 's'}.`); }
}

async function extractDialog(preset = null) {
  const range = el('input', { type: 'text', value: preset || String(cur() + 1) });
  const del = el('input', { type: 'checkbox' });
  const sep = el('input', { type: 'checkbox' });
  const body = el('div', {}, [
    field('Pages to extract', range, `This document has ${n()} pages. Example: 1-3, 7, 10-`),
    el('label', { class: 'chk' }, [sep, ' Save each page as a separate file']),
    el('label', { class: 'chk' }, [del, ' Delete the extracted pages from this document'])
  ]);
  let pages = null;
  const ok = await dialog({ title: 'Extract pages', body, ok: 'Extract', onOk: () => { pages = parsePages(range.value, n()); if (!pages.length) throw new Error('Type the pages to extract.'); return true; } });
  if (!ok) return;
  return extract(pages, { separate: sep.checked, remove: del.checked });
}

export async function extract(pages, { separate = false, remove = false } = {}) {
  app.setLoading(true, 'Extracting pages…');
  try {
    // annotations go with the extracted pages
    const full = await app.buildPdf({ encrypt: false });
    const src = await load(full);
    const base = app.docTitle().replace(/\.pdf$/i, '');
    if (separate) {
      const dir = await call('pickFolder');
      if (!dir) return;
      for (const i of pages) {
        const d = await L().PDFDocument.create();
        const [p] = await d.copyPages(src, [i]);
        d.addPage(p);
        await call('writeInFolder', dir, `${base} - page ${i + 1}.pdf`, await d.save());
      }
      toast(`Saved ${pages.length} file${pages.length === 1 ? '' : 's'} in ${dir}`, 4000);
    } else {
      const d = await L().PDFDocument.create();
      for (const p of await d.copyPages(src, pages)) d.addPage(p);
      await call('openBytesInNewTab', `${base} (pages ${compact(pages)}).pdf`, await d.save());
    }
  } catch (e) { toast('Could not extract: ' + e.message, 5000); return; } finally { app.setLoading(false); }
  if (remove) await deletePages(pages);
}
function compact(list) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
    out.push(j > i ? `${list[i] + 1}-${list[j] + 1}` : `${list[i] + 1}`);
    i = j;
  }
  return out.join(',');
}

async function deleteDialog() {
  const range = el('input', { type: 'text', value: String(cur() + 1) });
  let pages = null;
  const ok = await dialog({
    title: 'Delete pages', ok: 'Delete',
    body: el('div', {}, [field('Pages to delete', range, `This document has ${n()} pages. Example: 2, 5-7`)]),
    onOk: () => { pages = parsePages(range.value, n()); if (!pages.length) throw new Error('Type the pages to delete.'); if (pages.length >= n()) throw new Error('A document needs at least one page.'); return true; }
  });
  if (ok) await deletePages(pages);
}
export function deletePages(pages) {
  const del = new Set(pages);
  return rebuild(keep().filter((it) => !del.has(it.src)), `Deleting ${pages.length} page${pages.length === 1 ? '' : 's'}`);
}

// ------------------------------------------------------------------ organiser
let org = null;

async function openOrganiser() {
  if (org) { closeOrganiser(); return; }
  const doc = app.state.doc;
  const items = [...Array(doc.numPages).keys()].map((i) => ({ src: i, rot: 0, key: 'p' + i }));
  const ext = [];
  const grid = el('div', { class: 'org-grid' });
  const info = el('span', { class: 'muted' });
  const bar = el('div', { class: 'org-bar' }, [
    el('b', { text: 'Organise pages' }), info, el('span', { style: 'flex:1' }),
    btn('⟲ Rotate left', () => rotateSel(-90)), btn('⟳ Rotate right', () => rotateSel(90)),
    btn('Duplicate', dupSel), btn('Delete', delSel), btn('Blank page', addBlank), btn('Insert file…', addFile), btn('Extract…', extractSel),
    el('span', { class: 'org-sep' }),
    el('button', { class: 'btn', text: 'Cancel', onclick: () => closeOrganiser() }),
    el('button', { class: 'btn primary', text: 'Apply', onclick: () => applyOrganiser() })
  ]);
  const panel = el('div', { id: 'organiser' }, [bar, grid, el('div', { class: 'org-tip muted', text: 'Drag pages to reorder. Click to select; Ctrl+click or Shift+click for more. Delete removes the selected pages.' })]);
  $('#main').append(panel);
  document.body.classList.add('organise-mode');
  app.ribbon?.sync();
  org = { panel, grid, items, ext, sel: new Set(), last: null, info, thumbs: new Map() };
  panel.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Delete') delSel();
    else if (e.key === 'Escape') closeOrganiser();
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); org.items.forEach((it) => org.sel.add(it.key)); draw(); }
  });
  panel.tabIndex = 0;
  panel.focus();
  draw();
}

function btn(text, fn) { return el('button', { class: 'btn small', text, onclick: fn }); }

function draw() {
  const { grid, items, sel } = org;
  grid.textContent = '';
  org.info.textContent = ` ${items.length} page${items.length === 1 ? '' : 's'}${sel.size ? ` · ${sel.size} selected` : ''}`;
  items.forEach((it, k) => {
    const card = el('div', { class: 'org-card' + (sel.has(it.key) ? ' sel' : ''), draggable: 'true', 'data-key': it.key });
    const holder = el('div', { class: 'org-thumb' });
    const label = it.src === 'blank' ? 'Blank' : typeof it.src === 'object' ? `${org.ext[it.src.ext].name} p.${it.src.idx + 1}` : `Page ${it.src + 1}`;
    card.append(holder, el('div', { class: 'org-num', text: String(k + 1) }), el('div', { class: 'org-lbl', text: label }));
    thumb(it).then((c) => { if (c) { holder.append(c); c.style.transform = it.rot ? `rotate(${it.rot}deg)` : ''; } });
    card.addEventListener('click', (e) => {
      if (e.shiftKey && org.last != null) {
        const a = items.findIndex((x) => x.key === org.last), b = k;
        for (let i = Math.min(a, b); i <= Math.max(a, b); i++) sel.add(items[i].key);
      } else if (e.ctrlKey || e.metaKey) { sel.has(it.key) ? sel.delete(it.key) : sel.add(it.key); }
      else { sel.clear(); sel.add(it.key); }
      org.last = it.key;
      draw();
    });
    card.addEventListener('dblclick', () => { closeOrganiser(); if (typeof it.src === 'number') app.viewer.scrollToPage(it.src); });
    card.addEventListener('dragstart', (e) => { org.drag = sel.has(it.key) ? [...sel] : [it.key]; e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging'); });
    card.addEventListener('dragend', () => card.classList.remove('dragging'));
    card.addEventListener('dragover', (e) => {
      e.preventDefault();
      const r = card.getBoundingClientRect();
      grid.querySelectorAll('.drop-l,.drop-r').forEach((x) => x.classList.remove('drop-l', 'drop-r'));
      card.classList.add(e.clientX < r.left + r.width / 2 ? 'drop-l' : 'drop-r');
    });
    card.addEventListener('drop', (e) => {
      e.preventDefault();
      const r = card.getBoundingClientRect();
      const after = e.clientX >= r.left + r.width / 2;
      const moving = items.filter((x) => org.drag?.includes(x.key));
      if (!moving.length || moving.includes(it)) { draw(); return; }
      const rest = items.filter((x) => !moving.includes(x));
      const at = rest.indexOf(it) + (after ? 1 : 0);
      rest.splice(at, 0, ...moving);
      org.items = rest;
      draw();
    });
    grid.append(card);
  });
}

async function thumb(it) {
  const key = it.src === 'blank' ? 'blank' : JSON.stringify(it.src);
  if (org.thumbs.has(key)) return org.thumbs.get(key).then((c) => c && cloneCanvas(c));
  const p = (async () => {
    const c = document.createElement('canvas');
    if (it.src === 'blank') { c.width = 85; c.height = 120; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 85, 120); return c; }
    let page;
    if (typeof it.src === 'object') {
      const ext = org.ext[it.src.ext];
      ext.pdf ||= await (await import('../../../lib/pdfjs/pdf.min.mjs')).getDocument({ data: ext.bytes.slice(), isEvalSupported: false }).promise;
      page = await ext.pdf.getPage(it.src.idx + 1);
    } else page = await app.state.doc.getPage(it.src + 1);
    const vp0 = page.getViewport({ scale: 1 });
    const s = 140 / Math.max(vp0.width, vp0.height);
    const vp = page.getViewport({ scale: s * 1.5 });
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    return c;
  })().catch(() => null);
  org.thumbs.set(key, p);
  return p.then((c) => c && cloneCanvas(c));
}
function cloneCanvas(c) { const d = document.createElement('canvas'); d.width = c.width; d.height = c.height; d.getContext('2d').drawImage(c, 0, 0); return d; }

const selected = () => org.items.filter((x) => org.sel.has(x.key));
function rotateSel(d) { const s = selected(); if (!s.length) { toast('Select pages first.'); return; } for (const it of s) it.rot = ((it.rot + d) % 360 + 360) % 360; draw(); }
function delSel() {
  const s = selected();
  if (!s.length) { toast('Select pages first.'); return; }
  if (s.length >= org.items.length) { toast('A document needs at least one page.'); return; }
  org.items = org.items.filter((x) => !org.sel.has(x.key));
  org.sel.clear();
  draw();
}
let dupCounter = 0;
function dupSel() {
  const s = selected();
  if (!s.length) { toast('Select pages first.'); return; }
  const last = org.items.indexOf(s[s.length - 1]);
  org.items.splice(last + 1, 0, ...s.map((x) => ({ ...x, key: x.key + '-d' + ++dupCounter })));
  draw();
}
function insertAt() { const s = selected(); return s.length ? org.items.indexOf(s[s.length - 1]) + 1 : org.items.length; }
function addBlank() {
  const at = insertAt();
  const like = org.items[Math.max(0, at - 1)];
  org.items.splice(at, 0, { src: 'blank', like: typeof like?.src === 'number' ? like.src : 0, rot: 0, key: 'b' + ++dupCounter });
  draw();
}
async function addFile() {
  const files = await call('pickPdfs', true);
  const at = insertAt();
  const add = [];
  for (const f of files) {
    let count;
    try { count = (await load(f.bytes)).getPageCount(); } catch { toast(`“${f.name}” could not be read.`); continue; }
    const k = org.ext.push({ name: f.name, bytes: f.bytes }) - 1;
    for (let i = 0; i < count; i++) add.push({ src: { ext: k, idx: i }, rot: 0, key: `x${k}-${i}-${++dupCounter}` });
  }
  org.items.splice(at, 0, ...add);
  draw();
}
async function extractSel() {
  const s = selected().filter((x) => typeof x.src === 'number');
  if (!s.length) { toast('Select pages of this document first.'); return; }
  const changed = org.items.some((x, k) => x.src !== k || x.rot) || org.items.length !== app.state.doc.numPages;
  if (changed) { toast('Apply or cancel your changes before extracting.'); return; }
  const list = s.map((x) => x.src).sort((a, b) => a - b);
  closeOrganiser();
  extract(list);
}

async function applyOrganiser() {
  const plan = org.items.map((x) => ({ src: x.src, rot: x.rot, like: x.like }));
  const ext = org.ext.map((x) => x.bytes);
  const unchanged = plan.length === app.state.doc.numPages && plan.every((x, k) => x.src === k && !x.rot);
  closeOrganiser();
  if (unchanged) return;
  const r = await rebuild(plan, 'Organising pages', ext);
  if (r) toast('Pages organised — Save to keep the new order.');
}
function closeOrganiser() {
  if (!org) return;
  org.panel.remove();
  org = null;
  document.body.classList.remove('organise-mode');
  app.ribbon?.sync();
  app.container.focus({ preventScroll: true });
}
