// Filling in PDF forms (AcroForm): text fields, check boxes, radio buttons, lists. Values are written into the PDF
// with the standard form API when the document is saved.
/* global PDFLib */
import { el, toast } from '../util.js';
import { app, command, need } from './index.js';
import { loadBase, changeListeners } from './docops.js';

let on = false;
const pending = new Map();   // field name → value
let fieldCache = null;

export function init() {
  command('forms', () => need() && toggle());
  app.viewer.on('pagerendered', (pv) => { if (on) drawPage(pv); });
  changeListeners.push(() => { fieldCache = null; if (on) refresh(); });
  window.__studioBeforeBuild = flush;
  // offer form filling automatically when a document has fields
  app.viewer.on('pagerendered', async (pv) => {
    if (on || pv.index !== 0 || app.state._formsChecked === app.state.viewKey) return;
    app.state._formsChecked = app.state.viewKey;
    const fields = await app.state.doc.getFieldObjects?.().catch(() => null);
    if (fields && Object.keys(fields).length) toast('This PDF has form fields — choose Forms & Sign → Fill forms to fill them in.', 5000);
  });
}

function toggle(force) {
  on = force ?? !on;
  document.body.classList.toggle('forms-mode', on);
  if (on) refresh();
  else {
    document.querySelectorAll('.fm-ov').forEach((x) => x.remove());
    if (pending.size) flush().then(() => loadBase(app.state.baseBytes));
  }
  app.ribbon?.sync();
}

function refresh() {
  document.querySelectorAll('.fm-ov').forEach((x) => x.remove());
  let any = false;
  for (const pv of app.viewer.pages) if (pv.renderedKey) { drawPage(pv); any = true; }
  if (!any) toast('Scroll to the form.');
}

async function drawPage(pv) {
  if (pv.htmlLayer.querySelector('.fm-ov')) return;
  const ov = el('div', { class: 'fm-ov' });
  pv.htmlLayer.append(ov);
  const page = await app.state.doc.getPage(pv.index + 1);
  const annots = await page.getAnnotations({ intent: 'display' });
  const widgets = annots.filter((a) => a.subtype === 'Widget' && a.fieldName && !a.hidden);
  if (!widgets.length) return;
  const pos = (r) => ({ left: `calc(var(--scale-factor) * ${r[0] - pv.x0}px)`, top: `calc(var(--scale-factor) * ${pv.y0 + pv.rawH - r[3]}px)`, width: `calc(var(--scale-factor) * ${r[2] - r[0]}px)`, height: `calc(var(--scale-factor) * ${r[3] - r[1]}px)` });
  for (const w of widgets) {
    const name = w.fieldName;
    const r = w.rect;
    const val = pending.has(name) ? pending.get(name) : w.fieldValue;
    let inp = null;
    const fsz = w.textFieldFontSize || w.defaultAppearanceData?.fontSize || 0;
    if (w.fieldType === 'Tx') {
      inp = w.multiLine ? el('textarea') : el('input', { type: w.password ? 'password' : 'text' });
      inp.value = val ?? '';
      if (w.maxLen) inp.maxLength = w.maxLen;
      inp.style.fontSize = fsz ? `calc(var(--scale-factor) * ${fsz}px)` : `calc(var(--scale-factor) * ${Math.min(12, (r[3] - r[1]) * 0.7)}px)`;
      inp.addEventListener('input', () => set(name, inp.value));
    } else if (w.fieldType === 'Btn' && w.checkBox) {
      inp = el('input', { type: 'checkbox' });
      inp.checked = val != null && val !== 'Off' && val !== false && (val === true || val === w.exportValue || val === 'Yes' || val === 'On' || val === w.buttonValue);
      inp.addEventListener('change', () => set(name, inp.checked));
    } else if (w.fieldType === 'Btn' && w.radioButton) {
      inp = el('input', { type: 'radio', name: 'fm-' + name });
      inp.checked = val != null && val === w.buttonValue;
      inp.addEventListener('change', () => { if (inp.checked) set(name, w.buttonValue); });
    } else if (w.fieldType === 'Ch') {
      inp = el('select', { multiple: w.multiSelect ? true : null }, (w.options || []).map((o) => el('option', { value: o.exportValue ?? o.displayValue, text: o.displayValue ?? o.exportValue })));
      const v = Array.isArray(val) ? val[0] : val;
      if (v != null) inp.value = v;
      inp.addEventListener('change', () => set(name, inp.value));
    }
    if (!inp) continue;
    if (w.readOnly) inp.disabled = true;
    inp.classList.add('fm-field');
    Object.assign(inp.style, pos(r));
    inp.title = w.alternativeText || name;
    inp.addEventListener('keydown', (e) => e.stopPropagation());
    inp.addEventListener('pointerdown', (e) => e.stopPropagation());
    ov.append(inp);
  }
}

function set(name, value) {
  pending.set(name, value);
  app.store.touch();
}

// write pending values into the base document (called before saving and when leaving form mode)
async function flush() {
  if (!pending.size) return;
  const { PDFDocument, PDFTextField, PDFCheckBox, PDFRadioGroup, PDFDropdown, PDFOptionList } = PDFLib;
  const doc = await PDFDocument.load(app.state.baseBytes, { updateMetadata: false });
  const form = doc.getForm();
  let unicode = false;
  for (const [name, v] of pending) {
    const f = form.getFieldMaybe(name);
    if (!f) continue;
    try {
      if (f instanceof PDFTextField) { try { if (!/\d\s+Tf/.test(f.acroField.getDefaultAppearance() || '') || /\s0\s+Tf/.test(f.acroField.getDefaultAppearance() || '')) f.setFontSize(11); } catch { /* ignore */ } f.setText(String(v ?? '')); if (/[^\u0000-ÿ]/.test(String(v))) unicode = true; }
      else if (f instanceof PDFCheckBox) (v ? f.check() : f.uncheck());
      else if (f instanceof PDFRadioGroup) { if (v) f.select(String(v)); }
      else if (f instanceof PDFDropdown || f instanceof PDFOptionList) { if (v != null) f.select(String(v)); }
    } catch (e) { console.warn('form field', name, e); }
  }
  try {
    if (unicode) {
      if (window.fontkit) doc.registerFontkit(window.fontkit);
      const bytes = new Uint8Array(await (await fetch(new URL('../../../lib/fonts/NotoSansSinhala-Regular.ttf', import.meta.url))).arrayBuffer());
      const font = await doc.embedFont(bytes, { subset: false });
      form.updateFieldAppearances(font);
    } else form.updateFieldAppearances();
  } catch (e) { console.warn('appearances', e); }
  app.state.baseBytes = await doc.save({ useObjectStreams: false });
  pending.clear();
}

export function formsPending() { return pending.size; }
void fieldCache;
