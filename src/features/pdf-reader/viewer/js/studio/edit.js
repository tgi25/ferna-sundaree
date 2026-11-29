// "Edit PDF" mode: click text to change it in place, move/resize/replace/delete pictures, add text and pictures.
import { $, el, toast } from '../util.js';
import { app, command, call, need } from './index.js';
import { applyEdit, findFont, changeListeners } from './docops.js';
import * as E from './editops.js';
import { keepLineHyphen } from './pageedit.js';
import { isReviewing, trackEdit } from './review.js';

let on = false;
let cache = { bytes: null, doc: null, models: new Map() };
let editor = null;          // the open text editor
let imgSel = null;          // selected picture
let placing = null;         // 'text' | {image}
const FONTS = ['Original', 'Arial', 'Calibri', 'Cambria', 'Georgia', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Verdana', 'Courier New', 'Iskoola Pota', 'Noto Sans Sinhala'];

async function model(i) {
  const bytes = app.state.baseBytes;
  if (cache.bytes !== bytes) cache = { bytes, doc: await E.loadDoc(bytes), models: new Map() };
  if (!cache.models.has(i)) cache.models.set(i, new E.PageModel(cache.doc, i));
  return cache.models.get(i);
}

export function isEditing() { return on; }

export function init() {
  command('editMode', () => need() && toggle());
  command('addText', () => { if (!need()) return; if (!on) toggle(true); startPlace('text'); });
  command('addImage', () => { if (!need()) return; if (!on) toggle(true); pickAndPlaceImage(); });
  const { viewer } = app;
  viewer.on('pagerendered', (pv) => { if (on) drawPage(pv); });
  viewer.on('layout', () => { if (on) refreshAll(); });
  changeListeners.push(() => { cache.bytes = null; if (on) { closeEditor(false); selectImage(null); refreshAll(); } });
  document.addEventListener('keydown', (e) => {
    if (!on) return;
    if (editor) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (placing) stopPlace(); else if (imgSel) selectImage(null); else toggle(false); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && imgSel && !e.target.closest('input,textarea,[contenteditable]')) {
      e.preventDefault(); e.stopImmediatePropagation(); deleteImage();
    }
  }, true);
  // in edit mode the page itself does nothing (no text selection, no annotation tools)
  app.container.addEventListener('pointerdown', (e) => {
    if (!on || placing) return;
    if (e.target.closest('.ed-block, .ed-img, .ed-text, .ed-bar, .page-badge')) return;
    if (e.target.closest('.page')) { e.stopPropagation(); if (imgSel) selectImage(null); }
  }, true);
  // placing new text or a picture
  app.container.addEventListener('pointerdown', (e) => {
    if (!on || !placing) return;
    const pv = app.viewer.pageFromEvent(e);
    if (!pv) return;
    e.preventDefault(); e.stopPropagation();
    const [X, Y] = pv.clientToPdf(e.clientX, e.clientY);
    if (placing === 'text') { stopPlace(); openNewText(pv, X, Y); return; }
    const img = placing.image;
    const startX = e.clientX, startY = e.clientY;
    const ghost = el('div', { class: 'ed-ghost' });
    document.body.append(ghost);
    const move = (ev) => {
      Object.assign(ghost.style, { left: Math.min(startX, ev.clientX) + 'px', top: Math.min(startY, ev.clientY) + 'px', width: Math.abs(ev.clientX - startX) + 'px', height: Math.abs(ev.clientY - startY) + 'px' });
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      ghost.remove();
      stopPlace();
      const [X2, Y2] = pv.clientToPdf(ev.clientX, ev.clientY);
      let box;
      if (Math.abs(ev.clientX - startX) < 6 && Math.abs(ev.clientY - startY) < 6) {
        const maxW = pv.rawW * 0.5;
        const s = Math.min(1, maxW / img.w, (pv.rawH * 0.5) / img.h);
        box = [X, Y - img.h * s, X + img.w * s, Y];
      } else box = [Math.min(X, X2), Math.min(Y, Y2), Math.max(X, X2), Math.max(Y, Y2)];
      applyEdit('Adding the picture', (b) => E.addImage(b, pv.index, img.data, img.type, box));
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
  }, true);
}

function toggle(force) {
  on = force ?? !on;
  document.body.classList.toggle('edit-mode', on);
  if (on) {
    window.getSelection()?.removeAllRanges();
    document.querySelector('#popover')?.setAttribute('hidden', '');
    app.tools.setTool?.('select');
    app.setTool('select');
    if (app.state.encrypted) { toast('This PDF’s encryption cannot be rewritten, so it cannot be edited.'); on = false; document.body.classList.remove('edit-mode'); return; }
    refreshAll();
    toast('Edit mode: click text to change it, drag pictures to move them. Esc to finish.', 3500);
  } else {
    closeEditor(true);
    selectImage(null);
    stopPlace();
    document.querySelectorAll('.ed-ov').forEach((x) => x.remove());
  }
  app.ribbon?.sync();
}

function refreshAll() {
  document.querySelectorAll('.ed-ov').forEach((x) => x.remove());
  for (const pv of app.viewer.pages) if (pv.renderedKey) drawPage(pv);
}

const pos = (pv, X, Y) => ({ left: `calc(var(--scale-factor) * ${X - pv.x0}px)`, top: `calc(var(--scale-factor) * ${pv.y0 + pv.rawH - Y}px)` });
const size = (w, h) => ({ width: `calc(var(--scale-factor) * ${w}px)`, height: `calc(var(--scale-factor) * ${h}px)` });

async function drawPage(pv) {
  if (pv.htmlLayer.querySelector('.ed-ov')) return;
  const ov = el('div', { class: 'ed-ov' });
  pv.htmlLayer.append(ov);
  let pm;
  try { pm = await model(pv.index); } catch (e) { console.error(e); return; }
  if (!on || !ov.isConnected) return;
  for (const b of pm.blocks()) {
    const [x1, y1, x2, y2] = b.box;
    const d = el('div', { class: 'ed-block' + (b.editable ? '' : ' ed-noedit'), title: b.editable ? 'Click to edit this text' : 'This text uses a font without character information; click to retype it' });
    Object.assign(d.style, pos(pv, x1 - 1, y2 + 1), size(x2 - x1 + 2, y2 - y1 + 2));
    d.addEventListener('pointerdown', (e) => { if (placing) return; e.stopPropagation(); });
    d.addEventListener('click', (e) => { if (placing) return; e.stopPropagation(); selectImage(null); openEditor(pv, b); });
    ov.append(d);
  }
  for (const im of pm.images) {
    const [x1, y1, x2, y2] = im.box;
    if (x2 - x1 < 2 || y2 - y1 < 2) continue;
    const d = el('div', { class: 'ed-img', title: 'Drag to move · handles resize · Delete removes' });
    Object.assign(d.style, pos(pv, x1, y2), size(x2 - x1, y2 - y1));
    d._img = im;
    d.addEventListener('pointerdown', (e) => { if (placing) return; e.stopPropagation(); e.preventDefault(); selectImage({ pv, im, d }); startImageDrag(e, 'move'); });
    ov.append(d);
  }
  if (pm.forms.length && !pm.blocks().length) ov.append(el('div', { class: 'ed-note', text: 'The text on this page is inside a grouped object; it can be covered with new text, or redacted.' }));
}

// ------------------------------------------------------------------ pictures
function selectImage(s) {
  if (imgSel) { imgSel.d.classList.remove('sel'); imgSel.bar?.remove(); imgSel.d.querySelectorAll('.h').forEach((h) => h.remove()); }
  imgSel = s;
  if (!s) return;
  s.d.classList.add('sel');
  for (const h of ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w']) {
    const hd = el('div', { class: 'h h-' + h });
    hd.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); startImageDrag(e, h); });
    s.d.append(hd);
  }
  const bar = el('div', { class: 'ed-bar' }, [
    el('button', { class: 'btn small', text: 'Replace…', onclick: replaceImage }),
    el('button', { class: 'btn small', text: 'Delete', onclick: deleteImage }),
    el('button', { class: 'btn small', text: 'Done', onclick: () => selectImage(null) })
  ]);
  bar.addEventListener('pointerdown', (e) => e.stopPropagation());
  s.pv.htmlLayer.append(bar);
  Object.assign(bar.style, pos(s.pv, s.im.box[0], s.im.box[3] + 30 / s.pv.scale));
  s.bar = bar;
}

function startImageDrag(e, mode) {
  const s = imgSel;
  if (!s) return;
  const { pv, im, d } = s;
  const [X0, Y0] = pv.clientToPdf(e.clientX, e.clientY);
  const b0 = im.box.slice();
  let box = b0.slice();
  const ar = (b0[2] - b0[0]) / ((b0[3] - b0[1]) || 1);
  const move = (ev) => {
    const [X, Y] = pv.clientToPdf(ev.clientX, ev.clientY);
    const dx = X - X0, dy = Y - Y0;
    box = b0.slice();
    if (mode === 'move') { box = [b0[0] + dx, b0[1] + dy, b0[2] + dx, b0[3] + dy]; }
    else {
      if (mode.includes('w')) box[0] = Math.min(b0[2] - 4, b0[0] + dx);
      if (mode.includes('e')) box[2] = Math.max(b0[0] + 4, b0[2] + dx);
      if (mode.includes('s')) box[1] = Math.min(b0[3] - 4, b0[1] + dy);
      if (mode.includes('n')) box[3] = Math.max(b0[1] + 4, b0[3] + dy);
      if (mode.length === 2 && !ev.shiftKey) { // corners keep proportions unless Shift is held
        const w = box[2] - box[0], h = w / ar;
        if (mode.includes('s')) box[1] = box[3] - h; else box[3] = box[1] + h;
      }
    }
    Object.assign(d.style, pos(pv, box[0], box[3]), size(box[2] - box[0], box[3] - box[1]));
  };
  const up = () => {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    const changed = box.some((v, k) => Math.abs(v - b0[k]) > 0.5);
    if (changed) applyEdit(mode === 'move' ? 'Moving the picture' : 'Resizing the picture', (b) => E.imageAction(b, pv.index, b0, 'move', { box }));
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
}

function deleteImage() {
  const s = imgSel;
  if (!s) return;
  selectImage(null);
  applyEdit('Deleting the picture', (b) => E.imageAction(b, s.pv.index, s.im.box, 'delete'));
}

async function readPicture() {
  const f = await call('pickImage');
  if (!f) return null;
  const data = f.bytes;
  const type = data[0] === 0x89 && data[1] === 0x50 ? 'png' : data[0] === 0xff && data[1] === 0xd8 ? 'jpg' : null;
  if (!type) { toast('Please choose a PNG or JPEG picture.'); return null; }
  const url = URL.createObjectURL(new Blob([data], { type: type === 'png' ? 'image/png' : 'image/jpeg' }));
  const dims = await new Promise((res) => { const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.onerror = () => res([300, 200]); im.src = url; });
  URL.revokeObjectURL(url);
  return { data, type, w: dims[0] * 0.75, h: dims[1] * 0.75, name: f.name };
}

async function replaceImage() {
  const s = imgSel;
  if (!s) return;
  const p = await readPicture();
  if (!p) return;
  selectImage(null);
  applyEdit('Replacing the picture', (b) => E.imageAction(b, s.pv.index, s.im.box, 'replace', { data: p.data, type: p.type }));
}

async function pickAndPlaceImage() {
  const p = await readPicture();
  if (!p) return;
  startPlace({ image: p });
  toast('Click on the page to place the picture, or drag to draw its size.', 4000);
}

function startPlace(what) {
  placing = what;
  document.body.classList.add('ed-placing');
  if (what === 'text') toast('Click on the page where the new text should start.', 3000);
}
function stopPlace() { placing = null; document.body.classList.remove('ed-placing'); }

// ------------------------------------------------------------------ text editor
const cssFamily = (st) => `"${st.family}", ${st.mono ? 'monospace' : st.serif ? 'serif' : 'sans-serif'}`;
const rgbCss = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;

function sampleBackground(pv, X, Y) {
  try {
    const cv = pv.canvasWrapper.querySelector('canvas');
    if (!cv) return '#fff';
    const [lx, ly] = pv.pdfToLocal(X, Y);
    const k = cv.width / pv.div.clientWidth;
    const px = cv.getContext('2d', { willReadFrequently: true }).getImageData(Math.max(0, Math.round(lx * k)), Math.max(0, Math.round(ly * k)), 1, 1).data;
    return `rgb(${px[0]},${px[1]},${px[2]})`;
  } catch { return '#fff'; }
}

function spanFor(text, st) {
  const s = el('span', { text });
  s.dataset.base = JSON.stringify({ family: st.family, baseFont: st.baseFont, serif: st.serif, mono: st.mono });
  Object.assign(s.style, { fontFamily: cssFamily(st), fontWeight: st.bold ? '700' : '400', fontStyle: st.italic ? 'italic' : 'normal', color: rgbCss(st.color) });
  s.style.fontSize = `calc(var(--scale-factor) * ${st.size}px)`;
  return s;
}

function openEditor(pv, block) {
  closeEditor(true);
  const st = block.style;
  const latex = /^(CM|LM|SF|EC)|LMRoman|Latin Modern/i.test(st.baseFont || st.family);
  const ed = el('div', { class: 'ed-text', spellcheck: 'true' });
  ed.contentEditable = 'true';
  // lines → one flowing paragraph (line-end hyphens of TeX documents are hyphenation, so they are joined)
  block.lines.forEach((ln, k) => {
    ln.runs.forEach((r, j) => {
      let text = r.text;
      const lastRun = j === ln.runs.length - 1;
      const next = block.lines[k + 1];
      if (lastRun && next) {
        text = text.replace(/\s+$/, '');
        const lm = /([\p{L}]+)-$/u.exec(text);
        if (lm && /^[a-z]/.test(next.text) && (latex || block.justified) && !keepLineHyphen(lm[1], next.text)) text = text.slice(0, -1);
        else if (!/-$/.test(text)) text += ' ';
      }
      ed.append(spanFor(text.replace(/[ﬀ-ﬆ]/g, (c) => c.normalize('NFKC')), r.style));
    });
  });
  const [x1, y1, x2, y2] = block.box;
  const mask = el('div', { class: 'ed-mask' });
  Object.assign(mask.style, pos(pv, x1 - 1.5, y2 + 1.5), size(x2 - x1 + 3, y2 - y1 + 3), { background: sampleBackground(pv, x1 - 2, y2 + 2) });
  const top = block.lines[0].y + block.lines[0].size * 0.9;
  Object.assign(ed.style, pos(pv, block.x, top), {
    width: `calc(var(--scale-factor) * ${Math.max(block.x2 - block.x, block.size * 4)}px)`,
    lineHeight: `calc(var(--scale-factor) * ${block.lead}px)`, textAlign: block.align === 'justify' ? 'justify' : block.align,
    fontFamily: cssFamily(st), fontSize: `calc(var(--scale-factor) * ${st.size}px)`, color: rgbCss(st.color), textIndent: `calc(var(--scale-factor) * ${block.firstIndent || 0}px)`
  });
  pv.htmlLayer.append(mask, ed);
  editor = { pv, block, ed, mask, original: ed.innerHTML, align: block.align, isNew: false };
  editor.bar = toolbar(editor);
  wireEditor(editor);
}

function openNewText(pv, X, Y) {
  closeEditor(true);
  const st = { family: 'Arial', baseFont: 'Arial', serif: false, mono: false, bold: false, italic: false, size: 12, color: [0, 0, 0] };
  const ed = el('div', { class: 'ed-text new', spellcheck: 'true' });
  ed.contentEditable = 'true';
  ed.append(spanFor('', st));
  const width = Math.max(60, Math.min(320, pv.x0 + pv.rawW - X - 36));
  Object.assign(ed.style, pos(pv, X, Y), {
    width: `calc(var(--scale-factor) * ${width}px)`, minHeight: `calc(var(--scale-factor) * 16px)`,
    lineHeight: `calc(var(--scale-factor) * ${st.size * 1.2}px)`, fontFamily: cssFamily(st), fontSize: `calc(var(--scale-factor) * ${st.size}px)`
  });
  pv.htmlLayer.append(ed);
  editor = { pv, ed, isNew: true, X, Y, width, align: 'left', newStyle: st, original: '' };
  editor.bar = toolbar(editor);
  wireEditor(editor);
}

function wireEditor(E2) {
  const { ed } = E2;
  ed.addEventListener('pointerdown', (e) => e.stopPropagation());
  ed.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); closeEditor(false); }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commitEditor(); }
    else if ((e.ctrlKey || e.metaKey) && /^[biu]$/i.test(e.key)) { e.preventDefault(); if (e.key.toLowerCase() === 'b') styleSelection({ bold: 'toggle' }); else if (e.key.toLowerCase() === 'i') styleSelection({ italic: 'toggle' }); }
  });
  ed.addEventListener('paste', (e) => {
    e.preventDefault();
    const t = (e.clipboardData.getData('text/plain') || '').replace(/\r/g, '');
    document.execCommand('insertText', false, t);
  });
  requestAnimationFrame(() => {
    ed.focus();
    const r = document.createRange();
    r.selectNodeContents(ed);
    r.collapse(false);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  // clicking outside commits
  setTimeout(() => {
    const out = (e) => {
      if (!editor || editor.ed !== ed) { document.removeEventListener('pointerdown', out, true); return; }
      if (ed.contains(e.target) || editor.bar.contains(e.target)) return;
      document.removeEventListener('pointerdown', out, true);
      commitEditor();
    };
    document.addEventListener('pointerdown', out, true);
  }, 0);
}

function toolbar(E2) {
  const fam = el('select', { class: 'ed-fam', title: 'Font' }, FONTS.map((f) => el('option', { value: f, text: f })));
  const sz = el('input', { class: 'ed-size', type: 'number', min: '4', max: '144', step: '0.5', title: 'Font size (pt)', value: String(E2.block?.style.size || 12) });
  const col = el('input', { type: 'color', title: 'Text colour', value: '#' + (E2.block?.style.color || [0, 0, 0]).map((v) => v.toString(16).padStart(2, '0')).join('') });
  const b = el('button', { class: 'tb small', title: 'Bold (Ctrl+B)', html: '<b>B</b>', onclick: () => styleSelection({ bold: 'toggle' }) });
  const i = el('button', { class: 'tb small', title: 'Italic (Ctrl+I)', html: '<i>I</i>', onclick: () => styleSelection({ italic: 'toggle' }) });
  const al = ['left', 'center', 'right', 'justify'].map((a) => el('button', { class: 'tb small ed-al' + (E2.align === a ? ' on' : ''), title: 'Align ' + a, text: { left: '⟸', center: '≡', right: '⟹', justify: '☰' }[a], onclick: (ev) => { E2.align = a; E2.ed.style.textAlign = a; ev.currentTarget.parentElement.querySelectorAll('.ed-al').forEach((x) => x.classList.toggle('on', x === ev.currentTarget)); } }));
  fam.onchange = () => { if (fam.value !== 'Original') styleSelection({ family: fam.value }); };
  sz.onchange = () => { const v = parseFloat(sz.value); if (v > 0) styleSelection({ size: v }); };
  col.oninput = () => styleSelection({ color: [1, 3, 5].map((k) => parseInt(col.value.substr(k, 2), 16)) });
  const bar = el('div', { class: 'ed-bar ed-tbar' }, [fam, sz, b, i, col, ...al,
    el('span', { class: 'sep' }),
    E2.isNew ? null : el('button', { class: 'btn small', text: 'Delete text', title: 'Remove this text from the page', onclick: () => { E2.ed.textContent = ''; commitEditor(); } }),
    el('button', { class: 'btn small', text: 'Cancel', title: 'Esc', onclick: () => closeEditor(false) }),
    el('button', { class: 'btn small primary', text: 'Done', title: 'Ctrl+Enter', onclick: () => commitEditor() })
  ].filter(Boolean));
  for (const x of bar.querySelectorAll('button')) x.addEventListener('mousedown', (e) => e.preventDefault()); // keep the text selection
  bar.addEventListener('pointerdown', (e) => e.stopPropagation());
  bar.addEventListener('keydown', (e) => e.stopPropagation());
  E2.pv.htmlLayer.append(bar);
  const place = () => {
    const L = E2.pv.div.getBoundingClientRect(), r = E2.ed.getBoundingClientRect();
    const H = E2.pv.htmlLayer.getBoundingClientRect();
    const left = Math.max(L.left + 4, Math.min(r.left, L.right - bar.offsetWidth - 4));
    const top = r.top - L.top > 44 ? r.top - 40 : r.bottom + 6;
    // the html layer may be rotated with the page: place in screen terms, converted to the layer's box
    bar.style.left = (left - H.left) / (H.width / E2.pv.htmlLayer.offsetWidth || 1) + 'px';
    bar.style.top = (top - H.top) / (H.height / E2.pv.htmlLayer.offsetHeight || 1) + 'px';
  };
  requestAnimationFrame(place);
  return bar;
}

// Apply a style to the selected text (or to all of it when nothing is selected)
function styleSelection(change) {
  if (!editor) return;
  const { ed } = editor;
  const sel = window.getSelection();
  let range = sel.rangeCount ? sel.getRangeAt(0) : null;
  if (!range || range.collapsed || !ed.contains(range.commonAncestorContainer)) { range = document.createRange(); range.selectNodeContents(ed); }
  // split text nodes at the range ends, then style every text node inside the range
  const nodes = [];
  const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
  for (let n; (n = walker.nextNode());) if (range.intersectsNode(n) && n.textContent) nodes.push(n);
  const touched = [];
  for (let n of nodes) {
    let s = 0, e = n.textContent.length;
    if (n === range.startContainer) s = range.startOffset;
    if (n === range.endContainer) e = range.endOffset;
    if (s >= e) continue;
    if (e < n.textContent.length) n.splitText(e);
    if (s > 0) n = n.splitText(s);
    const parent = n.parentElement;
    let span = parent;
    if (parent === ed || parent.childNodes.length > 1) {
      span = parent === ed ? el('span') : parent.cloneNode(false);
      n.replaceWith(span);
      span.append(n);
      if (parent !== ed) {
        // move the following siblings into a copy of the parent, so order is kept
        const after = parent.cloneNode(false);
        let sib = span.nextSibling;
        while (sib) { const nx = sib.nextSibling; after.append(sib); sib = nx; }
        parent.after(span);
        if (after.childNodes.length) span.after(after);
        if (!parent.childNodes.length) parent.remove();
      }
    }
    touched.push(span);
  }
  const c0 = touched.length ? getComputedStyle(touched[0]) : null;
  const boldTo = change.bold === 'toggle' ? (c0 && parseInt(c0.fontWeight, 10) >= 600 ? '400' : '700') : change.bold ? '700' : '400';
  const italTo = change.italic === 'toggle' ? (c0 && c0.fontStyle === 'italic' ? 'normal' : 'italic') : change.italic ? 'italic' : 'normal';
  for (let k = 0; k < touched.length; k++) {
    const s = touched[k];
    if (change.bold) s.style.fontWeight = boldTo;
    if (change.italic) s.style.fontStyle = italTo;
    if (change.size) s.style.fontSize = `calc(var(--scale-factor) * ${change.size}px)`;
    if (change.color) s.style.color = rgbCss(change.color);
    if (change.family) { s.style.fontFamily = `"${change.family}", sans-serif`; const b = JSON.parse(s.dataset.base || '{}'); s.dataset.base = JSON.stringify({ ...b, family: change.family, baseFont: change.family, serif: /times|cambria|georgia|serif/i.test(change.family), mono: /courier/i.test(change.family) }); }
  }
  // keep the selection on the styled text
  if (touched.length) {
    const r = document.createRange();
    r.setStartBefore(touched[0]); r.setEndAfter(touched[touched.length - 1]);
    sel.removeAllRanges(); sel.addRange(r);
  }
}

// Turn the editor's DOM into runs [{text, style}]
function readRuns(E2) {
  const runs = [];
  const scale = E2.pv.scale;
  const walk = (node) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) {
        if (!n.textContent) continue;
        const p = n.parentElement;
        const c = getComputedStyle(p);
        const base = JSON.parse(p.closest('[data-base]')?.dataset.base || JSON.stringify(E2.newStyle || {}));
        const rgbm = /(\d+),\s*(\d+),\s*(\d+)/.exec(c.color) || [0, 0, 0, 0];
        const st = {
          family: base.family || 'Arial', baseFont: base.baseFont || '', serif: !!base.serif, mono: !!base.mono,
          bold: parseInt(c.fontWeight, 10) >= 600, italic: c.fontStyle === 'italic',
          size: Math.round((parseFloat(c.fontSize) / scale) * 10) / 10, color: [+rgbm[1], +rgbm[2], +rgbm[3]]
        };
        const last = runs[runs.length - 1];
        const text = n.textContent.replace(/ /g, ' ');
        if (last && JSON.stringify(last.style) === JSON.stringify(st)) last.text += text;
        else runs.push({ text, style: st });
      } else if (n.nodeName === 'BR') { if (runs.length) runs[runs.length - 1].text += '\n'; }
      else if (n.nodeType === 1) {
        if (/^(DIV|P)$/.test(n.nodeName) && runs.length && !runs[runs.length - 1].text.endsWith('\n')) runs[runs.length - 1].text += '\n';
        walk(n);
      }
    }
  };
  walk(E2.ed);
  return runs;
}

function closeEditor(commit) {
  if (!editor) return;
  if (commit) { commitEditor(); return; }
  const E2 = editor;
  editor = null;
  E2.ed.remove(); E2.mask?.remove(); E2.bar?.remove();
}

function commitEditor() {
  const E2 = editor;
  if (!E2) return;
  editor = null;
  const runs = readRuns(E2);
  const changed = E2.ed.innerHTML !== E2.original || E2.align !== (E2.block?.align || 'left');
  const { pv } = E2;
  const cleanup = () => { E2.ed.remove(); E2.mask?.remove(); E2.bar?.remove(); };
  if (!changed) { cleanup(); return; }
  if (E2.isNew) {
    if (!runs.some((r) => r.text.trim())) { cleanup(); return; }
    const size = Math.max(...runs.map((r) => r.style.size));
    const frame = { x: E2.X, x2: E2.X + E2.width, y: E2.Y - size * 0.95, lead: size * 1.2, align: E2.align, firstIndent: 0 };
    applyEdit('Adding text', (b) => E.addText(b, pv.index, runs, frame, { findFont })).finally(cleanup);
  } else if (isReviewing()) {
    // while reviewing, typed edits become tracked suggestions instead of changing the text
    const text = runs.map((r) => r.text).join('').replace(/\s+/g, ' ').trim();
    trackEdit(pv, E2.block, text).finally(cleanup);
  } else {
    const align = E2.align;
    applyEdit(runs.some((r) => r.text.trim()) ? 'Editing text' : 'Deleting text', (b) => E.editBlock(b, pv.index, E2.block.box, runs, { findFont, frame: { align } })).finally(cleanup);
  }
}
