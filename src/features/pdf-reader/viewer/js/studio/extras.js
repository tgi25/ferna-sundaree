// More standard tools: polygon / polyline / cloud / callout, find and replace, document properties, read aloud,
// export pages as images or text.
/* global PDFLib */
import { $, el, toast, uid, svgEl, f } from '../util.js';
import { app, command, call, need, dialog, field, parsePages } from './index.js';
import { applyEdit, findFont } from './docops.js';
import { PageModel, blockChars, charsToRuns } from './pageedit.js';
import { FontSet, drawRuns } from './textwriter.js';
import { frameOf } from './editops.js';
import { isReviewing } from './review.js';
import { cloudPathD } from '../annots.js';
import { getDocument } from '../../../lib/pdfjs/pdf.min.mjs';

export function init() {
  window.__studioTools ||= {};
  for (const t of ['polygon', 'polyline', 'cloud']) window.__studioTools[t] = () => need() && polyTool(t);
  window.__studioTools.callout = () => need() && calloutTool();
  command('replace', () => need() && replaceDialog());
  command('properties', () => need() && propertiesDialog());
  command('readAloud', () => need() && readAloud());
  command('exportImages', () => need() && exportImages());
  command('exportText', () => need() && exportText());
}

// ------------------------------------------------------------------ polygon / polyline / cloud
function polyTool(type) {
  app.setTool('select');
  const props = { polygon: { color: '#e5322d', width: 1.5 }, polyline: { color: '#e5322d', width: 1.5 }, cloud: { color: '#e5322d', width: 1.2 } }[type];
  toast(`${type[0].toUpperCase() + type.slice(1)}: click to add corners, double-click or Enter to finish, Esc to cancel.`, 4000);
  document.body.classList.add('rv-picking');
  let pv = null, pts = [], cursor = null;
  const preview = () => {
    if (!pv) return;
    pv.selGroup.replaceChildren();
    const all = cursor ? [...pts, ...cursor] : pts;
    if (all.length < 4) return;
    const attrs = { stroke: props.color, 'stroke-width': props.width, fill: 'none', 'stroke-dasharray': '3 2' };
    pv.selGroup.append(type === 'cloud' && all.length >= 6 ? svgEl('path', { ...attrs, d: cloudPathD(all) }) : svgEl(type === 'polygon' ? 'polygon' : 'polyline', { ...attrs, points: all.map(f).join(' ') }));
  };
  const finish = (save) => {
    app.container.removeEventListener('pointerdown', down, true);
    app.container.removeEventListener('pointermove', mv, true);
    app.container.removeEventListener('dblclick', dbl, true);
    document.removeEventListener('keydown', key, true);
    document.body.classList.remove('rv-picking');
    if (pv) pv.selGroup.replaceChildren();
    const min = type === 'polyline' ? 4 : 6;
    if (save && pts.length >= min) {
      const a = { id: uid(), page: pv.index, type, color: props.color, width: props.width, opacity: 1, pts: pts.slice(), fill: false };
      app.store.add(a);
      setTimeout(() => app.tools.select(a.id), 30);
    }
  };
  const down = (e) => {
    const p = app.viewer.pageFromEvent(e);
    if (!p || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    if (pv && p !== pv) return;
    pv = p;
    const [X, Y] = pv.clientToPdf(e.clientX, e.clientY);
    const n = pts.length;
    if (n >= 2 && Math.hypot(pts[n - 2] - X, pts[n - 1] - Y) < 2) return;
    pts.push(X, Y);
    preview();
  };
  const mv = (e) => { if (!pv) return; cursor = pv.clientToPdf(e.clientX, e.clientY); preview(); };
  const dbl = (e) => { e.preventDefault(); e.stopPropagation(); finish(true); };
  const key = (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); } };
  app.container.addEventListener('pointerdown', down, true);
  app.container.addEventListener('pointermove', mv, true);
  app.container.addEventListener('dblclick', dbl, true);
  document.addEventListener('keydown', key, true);
}

function calloutTool() {
  app.setTool('select');
  toast('Callout: click the point the callout refers to, then click where the text box should go.', 4500);
  document.body.classList.add('rv-picking');
  let anchor = null, pv = null;
  const down = (e) => {
    const p = app.viewer.pageFromEvent(e);
    if (!p || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const [X, Y] = p.clientToPdf(e.clientX, e.clientY);
    if (!anchor) { anchor = [X, Y]; pv = p; return; }
    if (p !== pv) return;
    app.container.removeEventListener('pointerdown', down, true);
    document.body.classList.remove('rv-picking');
    const props = app.tools.propsFor('freetext');
    const a = { id: uid(), page: pv.index, type: 'freetext', color: props.color || '#1a1a1a', opacity: 1, fontSize: props.fontSize || 12, rect: [X, Y - 22, X + 160, Y], text: '', upright: [0, 1], callout: anchor, author: app.tools.author };
    app.store.add(a);
    app.tools.startEditFreeText(app.store.get(a.id), true, true);
  };
  app.container.addEventListener('pointerdown', down, true);
}

// ------------------------------------------------------------------ find and replace
async function replaceDialog() {
  const find = el('input', { type: 'text' });
  const repl = el('input', { type: 'text' });
  const cs = el('input', { type: 'checkbox' });
  const ww = el('input', { type: 'checkbox', checked: true });
  const pages = el('input', { type: 'text', placeholder: 'All pages' });
  const sel = window.getSelection()?.toString().trim();
  if (sel && sel.length < 80) find.value = sel;
  const reviewing = isReviewing();
  const body = el('div', {}, [
    field('Find', find), field('Replace with', repl),
    el('div', { class: 'st-row' }, [el('label', { class: 'chk' }, [cs, ' Match case']), el('label', { class: 'chk' }, [ww, ' Whole words only'])]),
    field('Pages', pages),
    el('p', { class: 'muted small', text: reviewing ? 'You are reviewing: each match becomes a suggested replacement that others can accept or reject.' : 'The text is changed in the PDF itself; each paragraph with a match is written again in the closest installed font.' })
  ]);
  let opts;
  const ok = await dialog({ title: 'Find and replace', body, ok: reviewing ? 'Suggest replacements' : 'Replace all', onOk: () => {
    if (!find.value) throw new Error('Type the text to find.');
    opts = { find: find.value, repl: repl.value, cs: cs.checked, ww: ww.checked, pages: pages.value.trim() ? parsePages(pages.value, app.state.doc.numPages) : null };
    return true;
  } });
  if (!ok) return;
  if (reviewing) return suggestReplacements(opts);
  let count = 0;
  const res = await applyEdit('Replacing text', async (bytes) => {
    const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
    const fonts = new FontSet(doc, findFont);
    const list = opts.pages || [...Array(doc.getPageCount()).keys()];
    for (const i of list) {
      const pm = new PageModel(doc, i);
      const todo = [];
      for (const b of pm.blocks()) {
        const chars = blockChars(b);
        const text = chars.map((c) => c.ch).join('');
        const hits = matches(text, opts);
        if (hits.length) todo.push({ b, chars, hits });
      }
      if (!todo.length) continue;
      pm.removeGlyphs(new Set(todo.flatMap((t) => t.b.glyphs.map((g) => g.id))));
      pm.commit();
      for (const { b, chars, hits } of todo) {
        const out = [];
        let k = 0;
        for (const [s, e] of hits) {
          out.push(...chars.slice(k, s));
          const st = chars[s].style;
          for (const ch of Array.from(opts.repl)) out.push({ ch, style: st });
          k = e; count++;
        }
        out.push(...chars.slice(k));
        await drawRuns(pm.page, fonts, charsToRuns(out), frameOf(b));
      }
    }
    if (!count) return null;
    return { bytes: await doc.save({ useObjectStreams: false }) };
  });
  toast(count ? `Replaced ${count} occurrence${count === 1 ? '' : 's'}.` : 'No matches found.', 3500);
  void res;
}
function matches(text, { find, cs, ww }) {
  const esc = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(ww ? `(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])` : esc, 'gu' + (cs ? '' : 'i'));
  const out = [];
  for (let m; (m = re.exec(text));) { out.push([m.index, m.index + m[0].length]); if (!m[0].length) re.lastIndex++; }
  return out;
}
async function suggestReplacements(opts) {
  const doc = await PDFLib.PDFDocument.load(app.state.baseBytes, { updateMetadata: false });
  const list = opts.pages || [...Array(doc.getPageCount()).keys()];
  const r = app.state.settings.reviewer || {};
  let count = 0;
  for (const i of list) {
    const pm = new PageModel(doc, i);
    for (const b of pm.blocks()) {
      const chars = blockChars(b);
      const text = chars.map((c) => c.ch).join('');
      for (const [s, e] of matches(text, opts)) {
        const gl = chars.slice(s, e).filter((c) => c.g).map((c) => c.g);
        if (!gl.length) continue;
        const rects = [];
        for (const g of gl) {
          const L = rects.find((x) => Math.abs(x.y - g.y) < g.size * 0.4);
          if (L) { L.r[0] = Math.min(L.r[0], g.box[0]); L.r[1] = Math.min(L.r[1], g.box[1]); L.r[2] = Math.max(L.r[2], g.box[2]); L.r[3] = Math.max(L.r[3], g.box[3]); } else rects.push({ y: g.y, r: g.box.slice() });
        }
        app.store.add({ id: uid(), page: i, type: 'strikeout', color: '#2563eb', opacity: 1, rects: rects.map((x) => x.r), upright: [0, 1], text: text.slice(s, e), review: opts.repl ? 'replace' : 'delete', replacement: opts.repl, author: r.name, reviewColor: r.color, created: Date.now() });
        count++;
      }
    }
  }
  toast(count ? `${count} suggested replacement${count === 1 ? '' : 's'} added.` : 'No matches found.', 3500);
}

// ------------------------------------------------------------------ document properties
async function propertiesDialog() {
  const { state } = app;
  const doc = await PDFLib.PDFDocument.load(state.baseBytes, { updateMetadata: false });
  const meta = await state.doc.getMetadata().catch(() => ({}));
  const info = meta.info || {};
  const pg = doc.getPages()[app.viewer.current || 0];
  const sz = pg ? `${(pg.getWidth() / 72 * 25.4).toFixed(0)} × ${(pg.getHeight() / 72 * 25.4).toFixed(0)} mm (${pg.getWidth().toFixed(0)} × ${pg.getHeight().toFixed(0)} pt)` : '';
  const fonts = new Set();
  for (let i = 0; i < Math.min(doc.getPageCount(), 30); i++) { try { for (const f2 of new PageModel(doc, i).fonts.values()) if (f2) fonts.add(f2.baseFont + (f2.subtype ? ` (${f2.subtype})` : '')); } catch { /* ignore */ } }
  const inp = (v) => { const x = el('input', { type: 'text', value: v || '' }); x.addEventListener('keydown', (e) => e.stopPropagation()); return x; };
  const title = inp(doc.getTitle()), author = inp(doc.getAuthor()), subject = inp(doc.getSubject()), keywords = inp(doc.getKeywords());
  const row = (k, v) => el('tr', {}, [el('th', { text: k }), el('td', { text: v || '—' })]);
  const fmt = (d) => { try { return d ? new Date(d).toLocaleString() : ''; } catch { return ''; } };
  const body = el('div', {}, [
    el('div', { class: 'st-row' }, [field('Title', title), field('Author', author)]),
    el('div', { class: 'st-row' }, [field('Subject', subject), field('Keywords', keywords)]),
    el('table', { class: 'props-table' }, [
      row('File', state.localPath || state.fileName), row('Size', state.originalBytes ? (state.originalBytes.length / 1024 / 1024).toFixed(2) + ' MB' : ''),
      row('Pages', String(state.doc.numPages)), row('Page size', sz), row('PDF version', info.PDFFormatVersion),
      row('Created', fmt(doc.getCreationDate())), row('Modified', fmt(doc.getModificationDate())),
      row('Application', info.Creator), row('PDF producer', info.Producer),
      row('Security', state.encryption ? (state.encryption.ownerOnly ? 'Permissions password' : 'Password to open') + ' · ' + (state.encryption.algorithm || '') : 'None'),
      row('Tagged', info.IsMarked ? 'Yes' : 'No'), row('Form fields', info.IsAcroFormPresent ? 'Yes' : 'No'),
      row('Fonts', [...fonts].slice(0, 30).join(', '))
    ])
  ]);
  const ok = await dialog({ title: 'Document properties', body, ok: 'Save changes', wide: true });
  if (!ok) return;
  const changed = title.value !== (doc.getTitle() || '') || author.value !== (doc.getAuthor() || '') || subject.value !== (doc.getSubject() || '') || keywords.value !== (doc.getKeywords() || '');
  if (!changed) return;
  await applyEdit('Updating the properties', async (bytes) => {
    const d = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
    d.setTitle(title.value); d.setAuthor(author.value); d.setSubject(subject.value);
    d.setKeywords(keywords.value.split(/[,;]\s*/).filter(Boolean));
    d.setModificationDate(new Date());
    return { bytes: await d.save({ useObjectStreams: false }) };
  });
}

// ------------------------------------------------------------------ read aloud
let speaking = null;
async function readAloud() {
  if (speaking) { stopSpeaking(); return; }
  const synth = window.speechSynthesis;
  if (!synth) { toast('Read aloud is not available on this computer.'); return; }
  const voices = await new Promise((res) => { const v = synth.getVoices(); if (v.length) res(v); else { synth.onvoiceschanged = () => res(synth.getVoices()); setTimeout(() => res(synth.getVoices()), 1500); } });
  const bar = el('div', { id: 'readBar' });
  const voiceSel = el('select', {}, voices.map((v, k) => el('option', { value: String(k), text: `${v.name} (${v.lang})` })));
  const saved = app.state.settings.readVoice;
  const k0 = voices.findIndex((v) => v.name === saved);
  voiceSel.value = String(k0 >= 0 ? k0 : Math.max(0, voices.findIndex((v) => /^en/i.test(v.lang))));
  const rate = el('input', { type: 'range', min: '0.6', max: '1.8', step: '0.1', value: String(app.state.settings.readRate || 1) });
  const pause = el('button', { class: 'btn small', text: 'Pause' });
  const label = el('span', { class: 'muted small' });
  bar.append(el('b', { text: '🔊 Read aloud' }), label, voiceSel, el('span', { class: 'muted small', text: 'Speed' }), rate, pause, el('button', { class: 'btn small', text: 'Stop', onclick: stopSpeaking }));
  document.body.append(bar);
  speaking = { bar, page: app.viewer.current || 0, line: 0, stopped: false };
  pause.onclick = () => { if (synth.paused) { synth.resume(); pause.textContent = 'Pause'; } else { synth.pause(); pause.textContent = 'Resume'; } };
  voiceSel.onchange = () => { app.state.settings.readVoice = voices[+voiceSel.value]?.name; restart(); };
  rate.onchange = () => { app.state.settings.readRate = +rate.value; restart(); };
  const restart = () => { synth.cancel(); };
  const next = async () => {
    const s = speaking;
    if (!s || s.stopped) return;
    if (s.page >= app.state.doc.numPages) { stopSpeaking(); return; }
    const lines = await app.doctext.pageLines(s.page);
    const sentences = [];
    let cur = '';
    for (const l of lines) { cur += (cur && !cur.endsWith('-') ? ' ' : '') + l.text.replace(/-$/, ''); if (/[.!?:]["”’)]?$/.test(l.text) || cur.length > 400) { sentences.push(cur); cur = ''; } }
    if (cur) sentences.push(cur);
    if (s.line >= sentences.length) { s.page++; s.line = 0; if (s.page < app.state.doc.numPages) app.viewer.scrollToPage(s.page); return next(); }
    label.textContent = `page ${s.page + 1}`;
    const u = new SpeechSynthesisUtterance(sentences[s.line]);
    u.voice = voices[+voiceSel.value] || null;
    u.rate = +rate.value;
    u.onend = () => { if (!s.stopped) { s.line++; next(); } };
    u.onerror = () => { if (!s.stopped) { s.line++; setTimeout(next, 50); } };
    synth.speak(u);
  };
  next();
}
function stopSpeaking() {
  if (!speaking) return;
  speaking.stopped = true;
  speechSynthesis.cancel();
  speaking.bar.remove();
  speaking = null;
}

// ------------------------------------------------------------------ export
async function exportImages() {
  const pages = el('input', { type: 'text', placeholder: 'All pages' });
  const fmt = el('select', {}, [['png', 'PNG (sharp text)'], ['jpeg', 'JPEG (smaller files)']].map(([v, t]) => el('option', { value: v, text: t })));
  const dpi = el('select', {}, ['96', '150', '200', '300'].map((v) => el('option', { value: v, text: v + ' dpi' })));
  dpi.value = '150';
  let list;
  const ok = await dialog({ title: 'Export pages as images', body: el('div', {}, [field('Pages', pages), el('div', { class: 'st-row' }, [field('Format', fmt), field('Resolution', dpi)])]), ok: 'Choose folder…', onOk: () => { list = pages.value.trim() ? parsePages(pages.value, app.state.doc.numPages) : [...Array(app.state.doc.numPages).keys()]; return true; } });
  if (!ok) return;
  const dir = await call('pickFolder');
  if (!dir) return;
  app.setLoading(true, 'Exporting…', 0);
  try {
    const bytes = await app.buildPdf({ encrypt: false });
    const pdf = await getDocument({ data: bytes, isEvalSupported: false }).promise;
    const base = app.docTitle().replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, '_');
    for (let k = 0; k < list.length; k++) {
      app.setLoading(true, `Exporting page ${list[k] + 1}…`, k / list.length);
      const page = await pdf.getPage(list[k] + 1);
      const vp = page.getViewport({ scale: +dpi.value / 72, rotation: (page.rotate + (app.viewer.pages[list[k]]?.userRot || 0)) % 360 });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      const blob = await new Promise((res) => c.toBlob(res, 'image/' + fmt.value, 0.9));
      await call('writeInFolder', dir, `${base} - page ${list[k] + 1}.${fmt.value === 'png' ? 'png' : 'jpg'}`, new Uint8Array(await blob.arrayBuffer()));
    }
    pdf.destroy();
    toast(`Saved ${list.length} image${list.length === 1 ? '' : 's'} in ${dir}`, 4000);
  } catch (e) { toast('Export failed: ' + e.message, 5000); } finally { app.setLoading(false); }
}

async function exportText() {
  app.setLoading(true, 'Collecting the text…');
  let out = '';
  try {
    for (let i = 0; i < app.state.doc.numPages; i++) {
      const lines = await app.doctext.pageLines(i);
      out += `--- Page ${i + 1} ---\r\n` + lines.map((l) => l.text).join('\r\n') + '\r\n\r\n';
    }
  } finally { app.setLoading(false); }
  const p = await call('saveFile', app.docTitle().replace(/\.pdf$/i, '') + '.txt', new TextEncoder().encode('﻿' + out), 'txt');
  if (p) toast('Saved ' + p);
}
