// Stamps (Approved, Reviewed, Draft…, dynamic "Reviewed by NAME on DATE") and signatures (drawn, typed or a picture).
import { $, el, toast, uid } from '../util.js';
import { app, command, call, need, dialog, field } from './index.js';
import { saveSettings } from '../settings.js';

const STAMPS = [
  ['APPROVED', '#15803d'], ['REVIEWED', '#1d4ed8'], ['CHECKED', '#1d4ed8'], ['MODERATED', '#7c3aed'], ['FINAL', '#15803d'],
  ['DRAFT', '#b45309'], ['REVISE', '#c2410c'], ['NOT APPROVED', '#b91c1c'], ['CONFIDENTIAL', '#b91c1c'], ['FOR COMMENT', '#0e7490'],
  ['COMPLETED', '#15803d'], ['VOID', '#b91c1c']
];

export function init() {
  command('stamp', () => need() && stampDialog());
  command('dateStamp', () => need() && placeStamp({ label: 'DATE', sub: new Date().toLocaleDateString(undefined, { dateStyle: 'long' }), color: '#1d4ed8', w: 150, h: 46 }));
  command('sign', () => need() && signDialog());
}

function who() { return app.state.settings.reviewer?.name || app.state.settings.author || ''; }

async function stampDialog() {
  let chosen = null;
  const dyn = el('input', { type: 'checkbox', checked: true });
  const custom = el('input', { type: 'text', placeholder: 'Your own stamp text' });
  const grid = el('div', { class: 'stamp-grid' });
  const pick = (label, color, b) => { chosen = { label, color }; grid.querySelectorAll('.stamp-pick').forEach((x) => x.classList.toggle('on', x === b)); };
  for (const [label, color] of STAMPS) {
    const b = el('button', { class: 'stamp-pick', type: 'button', style: `--stamp:${color}`, text: label });
    b.onclick = () => pick(label, color, b);
    b.ondblclick = () => $('.dialog .btn.primary')?.click();
    grid.append(b);
  }
  const body = el('div', {}, [
    grid, field('Or type your own', custom),
    el('label', { class: 'chk' }, [dyn, ` Add “by ${who() || 'your name'}” and today’s date`])
  ]);
  const ok = await dialog({
    title: 'Stamp', body, ok: 'Place', wide: true,
    onOk: () => { if (custom.value.trim()) chosen = { label: custom.value.trim().toUpperCase(), color: '#1d4ed8' }; if (!chosen) throw new Error('Choose a stamp.'); return true; }
  });
  if (!ok) return;
  const sub = dyn.checked ? `${who() ? 'by ' + who() + ' · ' : ''}${new Date().toLocaleDateString(undefined, { dateStyle: 'medium' })}` : '';
  placeStamp({ ...chosen, sub, w: Math.max(130, chosen.label.length * 13 + 30), h: sub ? 50 : 40 });
}

function placeStamp({ label, sub, color, image, w, h, type = 'stamp' }) {
  toast('Click on the page to place it.', 3000);
  document.body.classList.add('rv-picking');
  const handler = (e) => {
    const pv = app.viewer.pageFromEvent(e);
    if (!pv) return;
    e.preventDefault(); e.stopPropagation();
    app.container.removeEventListener('pointerdown', handler, true);
    document.body.classList.remove('rv-picking');
    const [X, Y] = pv.clientToPdf(e.clientX, e.clientY);
    const a = { id: uid(), page: pv.index, type, color: color || '#1d4ed8', opacity: 1, rect: [X - w / 2, Y - h / 2, X + w / 2, Y + h / 2], author: who(), created: Date.now() };
    if (image) a.image = image; else { a.label = label; if (sub) a.sub = sub; }
    app.store.add(a);
    setTimeout(() => app.tools.select(a.id), 50);
  };
  app.container.addEventListener('pointerdown', handler, true);
}

// ------------------------------------------------------------------ signatures
async function signDialog() {
  const saved = app.state.settings.signatures || [];
  const tabs = el('div', { class: 'sig-tabs' });
  const area = el('div', { class: 'sig-area' });
  let mode = saved.length ? 'saved' : 'draw';
  let getImage = null;
  const remember = el('input', { type: 'checkbox', checked: true });
  const show = (m) => {
    mode = m;
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
    area.textContent = '';
    if (m === 'draw') getImage = drawPad(area);
    else if (m === 'type') getImage = typePad(area);
    else if (m === 'image') getImage = imagePad(area);
    else getImage = savedPad(area, saved);
  };
  for (const [m, t] of [['saved', 'Saved'], ['draw', 'Draw'], ['type', 'Type'], ['image', 'Picture']]) {
    if (m === 'saved' && !saved.length) continue;
    tabs.append(el('button', { class: 'btn small', 'data-m': m, text: t, type: 'button', onclick: () => show(m) }));
  }
  const body = el('div', {}, [tabs, area, el('label', { class: 'chk' }, [remember, ' Remember this signature on this computer'])]);
  show(mode);
  let img = null;
  const ok = await dialog({ title: 'Sign', body, ok: 'Place signature', wide: true, onOk: async () => { img = await getImage(); if (!img) throw new Error('Draw, type or choose a signature first.'); return true; } });
  if (!ok || !img) return;
  if (remember.checked && mode !== 'saved') {
    app.state.settings.signatures = [img.data, ...saved.filter((s) => s !== img.data)].slice(0, 4);
    saveSettings(app.state.settings);
  }
  const w = 170, h = Math.max(30, Math.min(90, (170 * img.h) / img.w));
  placeStamp({ image: img.data, w, h, type: 'signature', color: '#000000' });
}

function trimCanvas(c) {
  const g = c.getContext('2d');
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let x1 = c.width, y1 = c.height, x2 = 0, y2 = 0;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 10) { if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y; }
  if (x2 <= x1 || y2 <= y1) return null;
  const pad = 6;
  const o = document.createElement('canvas');
  o.width = x2 - x1 + 2 * pad; o.height = y2 - y1 + 2 * pad;
  o.getContext('2d').drawImage(c, x1 - pad, y1 - pad, o.width, o.height, 0, 0, o.width, o.height);
  return { data: o.toDataURL('image/png'), w: o.width, h: o.height };
}

function drawPad(area) {
  const c = el('canvas', { class: 'sig-pad', width: '1200', height: '360' });
  const color = el('input', { type: 'color', value: '#0b2a6b' });
  area.append(c, el('div', { class: 'sig-row' }, [el('span', { class: 'muted small', text: 'Sign with the mouse, a pen or your finger.' }), el('span', { style: 'flex:1' }), color, el('button', { class: 'btn small', type: 'button', text: 'Clear', onclick: () => g.clearRect(0, 0, c.width, c.height) })]));
  const g = c.getContext('2d');
  g.lineCap = 'round'; g.lineJoin = 'round';
  let last = null;
  const pt = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * (c.width / r.width), (e.clientY - r.top) * (c.height / r.height), e.pressure || 0.5]; };
  c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); last = pt(e); });
  c.addEventListener('pointermove', (e) => {
    if (!last) return;
    const p = pt(e);
    g.strokeStyle = color.value;
    g.lineWidth = 3 + (e.pointerType === 'pen' ? p[2] * 5 : 3);
    g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke();
    last = p;
  });
  c.addEventListener('pointerup', () => { last = null; });
  return async () => trimCanvas(c);
}

function typePad(area) {
  const inp = el('input', { type: 'text', value: who(), placeholder: 'Your name', class: 'sig-name' });
  const fonts = ['Segoe Script', 'Lucida Handwriting', 'Brush Script MT', 'Ink Free', 'cursive'];
  const font = el('select', {}, fonts.map((f) => el('option', { value: f, text: f })));
  const prev = el('div', { class: 'sig-preview' });
  const upd = () => { prev.textContent = inp.value || ' '; prev.style.fontFamily = `"${font.value}", cursive`; };
  inp.addEventListener('input', upd); font.onchange = upd;
  inp.addEventListener('keydown', (e) => e.stopPropagation());
  area.append(el('div', { class: 'st-row' }, [field('Name', inp), field('Style', font)]), prev);
  upd();
  return async () => {
    if (!inp.value.trim()) return null;
    const c = document.createElement('canvas');
    c.width = 1400; c.height = 300;
    const g = c.getContext('2d');
    g.font = `120px "${font.value}", cursive`;
    g.fillStyle = '#0b2a6b';
    g.textBaseline = 'middle';
    g.fillText(inp.value.trim(), 20, 150);
    return trimCanvas(c);
  };
}

function imagePad(area) {
  let data = null;
  const prev = el('div', { class: 'sig-preview img' });
  const b = el('button', { class: 'btn', type: 'button', text: 'Choose a picture…' });
  b.onclick = async () => {
    const f = await call('pickImage');
    if (!f) return;
    const type = f.bytes[0] === 0x89 ? 'image/png' : 'image/jpeg';
    let s = '';
    for (let i = 0; i < f.bytes.length; i += 8192) s += String.fromCharCode(...f.bytes.subarray(i, i + 8192));
    const url = `data:${type};base64,${btoa(s)}`;
    const im = new Image();
    im.onload = () => {
      // make a white background transparent (scanned signatures)
      const c = document.createElement('canvas');
      const k = Math.min(1, 1400 / im.naturalWidth);
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      const g = c.getContext('2d');
      g.drawImage(im, 0, 0, c.width, c.height);
      const d = g.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < d.data.length; i += 4) { const v = (d.data[i] + d.data[i + 1] + d.data[i + 2]) / 3; if (v > 225) d.data[i + 3] = 0; else if (v > 180) d.data[i + 3] = Math.round(((225 - v) / 45) * 255); }
      g.putImageData(d, 0, 0);
      data = trimCanvas(c);
      prev.textContent = '';
      if (data) prev.append(el('img', { src: data.data, alt: '' }));
    };
    im.src = url;
  };
  area.append(b, el('p', { class: 'muted small', text: 'A photo or scan of your signature on white paper; the white background is removed.' }), prev);
  return async () => data;
}

function savedPad(area, saved) {
  let chosen = 0;
  const row = el('div', { class: 'sig-saved' });
  saved.forEach((s, k) => {
    const b = el('button', { class: 'sig-item' + (k === 0 ? ' on' : ''), type: 'button' }, [el('img', { src: s, alt: '' })]);
    b.onclick = () => { chosen = k; row.querySelectorAll('.sig-item').forEach((x) => x.classList.toggle('on', x === b)); };
    const del = el('button', { class: 'sig-del', type: 'button', title: 'Forget this signature', text: '×' });
    del.onclick = (e) => { e.stopPropagation(); saved.splice(k, 1); app.state.settings.signatures = saved; saveSettings(app.state.settings); b.remove(); };
    b.append(del);
    row.append(b);
  });
  area.append(row);
  return async () => {
    const s = saved[chosen];
    if (!s) return null;
    const im = new Image();
    await new Promise((r) => { im.onload = r; im.onerror = r; im.src = s; });
    return { data: s, w: im.naturalWidth || 300, h: im.naturalHeight || 100 };
  };
}
