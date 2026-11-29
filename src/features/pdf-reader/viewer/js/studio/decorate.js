// Watermarks, headers and footers, page numbers — written into the page content (marked as artifacts, so they can
// be removed again later and are skipped by screen readers).
/* global PDFLib */
import { el, toast } from '../util.js';
import { app, command, need, dialog, field, parsePages } from './index.js';
import { applyEdit, findFont } from './docops.js';
import { FontSet } from './textwriter.js';
import { PageModel } from './pageedit.js';

const L = () => PDFLib;
const n = () => app.state.doc?.numPages || 0;

export function init() {
  command('watermark', () => need() && watermarkDialog());
  command('headerFooter', () => need() && headerFooterDialog(false));
  command('pageNumbers', () => need() && headerFooterDialog(true));
  command('removeDecorations', () => need() && removeDecorations());
}

function marked(page, kind, draw) {
  const { PDFOperator, PDFName } = L();
  const ctx = page.doc.context;
  page.pushOperators(PDFOperator.of('BDC', [PDFName.of('Artifact'), ctx.obj({ Type: 'Pagination', Subtype: kind === 'wm' ? 'Watermark' : kind === 'hdr' ? 'Header' : 'Footer', FernaMark: L().PDFString.of(kind) })]));
  draw();
  page.pushOperators(PDFOperator.of('EMC', []));
}

// move the content stream added last to the start, so it is drawn behind the page
function sendBehind(page) {
  const { PDFName, PDFArray } = L();
  const c = page.node.get(PDFName.of('Contents'));
  const arr = page.doc.context.lookup(c);
  if (!(arr instanceof PDFArray) || arr.size() < 2) return;
  const last = arr.get(arr.size() - 1);
  arr.remove(arr.size() - 1);
  arr.insert(0, last);
}

const pagesField = () => {
  const inp = el('input', { type: 'text', placeholder: `All pages (1-${n()})` });
  return inp;
};
const pagesOf = (inp) => (inp.value.trim() ? parsePages(inp.value, n()) : [...Array(n()).keys()]);
const hexToRgb = (h) => [1, 3, 5].map((k) => parseInt(h.substr(k, 2), 16) / 255);

async function watermarkDialog() {
  const text = el('input', { type: 'text', value: 'CONFIDENTIAL' });
  const size = el('input', { type: 'number', value: '0', min: '0', max: '300', title: '0 = fit the page' });
  const color = el('input', { type: 'color', value: '#c62828' });
  const opacity = el('input', { type: 'range', min: '5', max: '100', value: '18' });
  const angle = el('select', {}, [['45', 'Diagonal'], ['0', 'Horizontal'], ['90', 'Vertical']].map(([v, t]) => el('option', { value: v, text: t })));
  const behind = el('input', { type: 'checkbox', checked: true });
  const pages = pagesField();
  const body = el('div', {}, [
    field('Watermark text', text),
    el('div', { class: 'st-row' }, [field('Font size (0 = fit)', size), field('Colour', color), field('Opacity', opacity), field('Direction', angle)]),
    field('Pages', pages),
    el('label', { class: 'chk' }, [behind, ' Behind the page content'])
  ]);
  let list;
  const ok = await dialog({ title: 'Add watermark', body, ok: 'Add', onOk: () => { if (!text.value.trim()) throw new Error('Type the watermark text.'); list = pagesOf(pages); return true; } });
  if (!ok) return;
  await applyEdit('Adding the watermark', async (bytes) => {
    const doc = await L().PDFDocument.load(bytes, { updateMetadata: false });
    const fonts = new FontSet(doc, findFont);
    const style = { family: 'Arial', baseFont: 'Arial-BoldMT', bold: true, italic: false, serif: false, mono: false };
    const segs = await fonts.segments(text.value.trim(), style);
    const pages = doc.getPages();
    const rot = +angle.value;
    for (const i of list) {
      const page = pages[i];
      const { width: W, height: H, x: X0, y: Y0 } = page.getMediaBox();
      const w1 = segs.reduce((a, s) => a + s.font.widthOfTextAtSize(s.text, 1), 0) || 1;
      const diag = rot === 45 ? Math.hypot(W, H) * 0.75 : rot === 90 ? H * 0.8 : W * 0.8;
      const fs = +size.value > 0 ? +size.value : Math.min(diag / w1, 160);
      const tw = w1 * fs;
      const rad = (rot * Math.PI) / 180;
      const cx = X0 + W / 2, cy = Y0 + H / 2;
      let x = cx - (Math.cos(rad) * tw) / 2 + (Math.sin(rad) * fs * 0.35);
      let y = cy - (Math.sin(rad) * tw) / 2 - (Math.cos(rad) * fs * 0.35);
      marked(page, 'wm', () => {
        for (const s of segs) {
          page.drawText(s.text, { x, y, size: fs, font: s.font, color: L().rgb(...hexToRgb(color.value)), opacity: +opacity.value / 100, rotate: L().degrees(rot) });
          const adv = s.font.widthOfTextAtSize(s.text, fs);
          x += Math.cos(rad) * adv; y += Math.sin(rad) * adv;
        }
      });
      if (behind.checked) sendBehind(page);
    }
    return { bytes: await doc.save({ useObjectStreams: false }) };
  });
}

async function headerFooterDialog(numbersOnly) {
  const inp = (v = '') => { const i = el('input', { type: 'text', value: v }); i.addEventListener('keydown', (e) => e.stopPropagation()); return i; };
  const hl = inp(), hc = inp(), hr = inp(), fl = inp(), fc = inp(numbersOnly ? 'Page {page} of {pages}' : ''), fr = inp();
  const size = el('input', { type: 'number', value: '9', min: '5', max: '40' });
  const color = el('input', { type: 'color', value: '#444444' });
  const margin = el('input', { type: 'number', value: '28', min: '5', max: '120', title: 'Distance from the page edge (pt)' });
  const start = el('input', { type: 'number', value: '1', min: '0' });
  const skipFirst = el('input', { type: 'checkbox' });
  const pages = pagesField();
  const preset = el('select', {}, [['', 'Choose a style…'], ['Page {page} of {pages}', 'Page 1 of 10'], ['{page}', '1'], ['- {page} -', '- 1 -'], ['{page} / {pages}', '1 / 10']].map(([v, t]) => el('option', { value: v, text: t })));
  preset.onchange = () => { if (preset.value) fc.value = preset.value; };
  const pos = el('select', {}, [['fc', 'Bottom centre'], ['fr', 'Bottom right'], ['fl', 'Bottom left'], ['hc', 'Top centre'], ['hr', 'Top right']].map(([v, t]) => el('option', { value: v, text: t })));
  const body = numbersOnly
    ? el('div', {}, [
      el('div', { class: 'st-row' }, [field('Style', preset), field('Position', pos)]),
      field('Text', fc, 'Use {page} for the page number and {pages} for the number of pages'),
      el('div', { class: 'st-row' }, [field('Start at', start), field('Font size', size), field('Colour', color), field('Margin (pt)', margin)]),
      field('Pages', pages), el('label', { class: 'chk' }, [skipFirst, ' Not on the first page (title page)'])
    ])
    : el('div', {}, [
      el('p', { class: 'muted small', text: 'Codes: {page} page number · {pages} number of pages · {date} today · {title} document title · {file} file name' }),
      el('div', { class: 'st-row' }, [field('Header left', hl), field('Header centre', hc), field('Header right', hr)]),
      el('div', { class: 'st-row' }, [field('Footer left', fl), field('Footer centre', fc), field('Footer right', fr)]),
      el('div', { class: 'st-row' }, [field('Font size', size), field('Colour', color), field('Margin (pt)', margin), field('First page number', start)]),
      field('Pages', pages), el('label', { class: 'chk' }, [skipFirst, ' Not on the first page'])
    ]);
  let list;
  const ok = await dialog({ title: numbersOnly ? 'Add page numbers' : 'Add header and footer', body, ok: 'Add', wide: !numbersOnly, onOk: () => { list = pagesOf(pages); if (skipFirst.checked) list = list.filter((i) => i !== 0); return true; } });
  if (!ok) return;
  let slots;
  if (numbersOnly) { slots = { hl: '', hc: '', hr: '', fl: '', fc: '', fr: '' }; slots[pos.value] = fc.value; }
  else slots = { hl: hl.value, hc: hc.value, hr: hr.value, fl: fl.value, fc: fc.value, fr: fr.value };
  if (!Object.values(slots).some((v) => v.trim())) { toast('Nothing to add.'); return; }
  const title = app.docTitle();
  const file = app.state.fileName;
  const date = new Date().toLocaleDateString();
  const total = n() + (+start.value - 1);
  await applyEdit(numbersOnly ? 'Adding page numbers' : 'Adding header and footer', async (bytes) => {
    const doc = await L().PDFDocument.load(bytes, { updateMetadata: false });
    const fonts = new FontSet(doc, findFont);
    const style = { family: 'Arial', baseFont: 'ArialMT', bold: false, italic: false, serif: false, mono: false };
    const pages = doc.getPages();
    const fs = +size.value || 9, m = +margin.value || 28;
    const col = L().rgb(...hexToRgb(color.value));
    for (const i of list) {
      const page = pages[i];
      const { width: W, height: H, x: X0, y: Y0 } = page.getMediaBox();
      const rot = page.getRotation().angle % 360;
      const fill = (t) => t.replace(/\{page\}/g, String(i + +start.value)).replace(/\{pages\}/g, String(total)).replace(/\{date\}/g, date).replace(/\{title\}/g, title).replace(/\{file\}/g, file);
      for (const [k, v] of Object.entries(slots)) {
        if (!v.trim()) continue;
        const t = fill(v);
        const segs = await fonts.segments(t, style);
        const w = segs.reduce((a, s) => a + s.font.widthOfTextAtSize(s.text, fs), 0);
        // positions in the page as the reader sees it (taking /Rotate into account)
        const VW = rot % 180 ? H : W, VH = rot % 180 ? W : H;
        let vx = k[1] === 'l' ? m : k[1] === 'r' ? VW - m - w : (VW - w) / 2;
        const vy = k[0] === 'h' ? VH - m - fs * 0.8 : m;
        let [x, y] = viewToUser(vx, vy, rot, W, H);
        x += X0; y += Y0;
        marked(page, k[0] === 'h' ? 'hdr' : 'ftr', () => {
          let ox = x, oy = y;
          for (const s of segs) {
            page.drawText(s.text, { x: ox, y: oy, size: fs, font: s.font, color: col, rotate: L().degrees(rot) });
            const adv = s.font.widthOfTextAtSize(s.text, fs);
            const rad = (rot * Math.PI) / 180;
            ox += Math.cos(rad) * adv; oy += Math.sin(rad) * adv;
          }
        });
        void vx;
      }
    }
    return { bytes: await doc.save({ useObjectStreams: false }) };
  });
}
// a point in the rotated (viewed) page → unrotated user space
function viewToUser(vx, vy, rot, W, H) {
  switch (rot) {
    case 90: return [W - vy, vx];
    case 180: return [W - vx, H - vy];
    case 270: return [vy, H - vx];
    default: return [vx, vy];
  }
}

// Remove watermarks, headers and footers added by Ferna PDF Studio
async function removeDecorations() {
  await applyEdit('Removing watermarks, headers and footers', async (bytes) => {
    const doc = await L().PDFDocument.load(bytes, { updateMetadata: false });
    let count = 0;
    for (let i = 0; i < doc.getPageCount(); i++) {
      const pm = new PageModel(doc, i);
      let depth = 0, inMark = false;
      for (const o of pm.ops) {
        if (o.op === 'BDC' || o.op === 'BMC') {
          if (inMark) depth++;
          else if (o.op === 'BDC' && o.args[0]?.v === 'Artifact' && o.args[1]?.t === 'dict' && o.args[1].v.FernaMark) { inMark = true; depth = 0; o.replace = ''; count++; continue; }
        }
        if (inMark) {
          if (o.op === 'EMC') { if (depth === 0) { inMark = false; o.replace = ''; continue; } depth--; }
          o.replace = '';
        }
      }
      pm.commit();
    }
    if (!count) { toast('No watermarks, headers or footers added by Ferna PDF Studio were found.'); return null; }
    return { bytes: await doc.save({ useObjectStreams: false }) };
  });
}
