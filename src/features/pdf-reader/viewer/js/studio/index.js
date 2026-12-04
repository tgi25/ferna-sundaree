// Ferna PDF Studio — desktop integration and the features added on top of Ferna PDF Reader 1.6.2.
import { $, el, toast } from '../util.js';
import { Ribbon } from './ribbon.js';
import { install as installCopy } from './copytext.js';
import * as barsMod from './bars.js';

export const STUDIO = !!window.__studioHost;
export const host = window.__studioHost || null;
export const call = (name, ...a) => host.call(name, ...a);

const commands = new Map();
export function command(name, fn) { commands.set(name, fn); }
export function run(name, arg) {
  const fn = commands.get(name);
  if (!fn) { console.warn('unknown command', name); return; }
  try { return fn(arg); } catch (e) { console.error(e); toast(e.message || String(e), 5000); }
}

export let app = null;   // the viewer's internals (state, viewer, store, tools, functions)

export async function initStudio(ctx) {
  app = ctx;
  const { state, store, viewer } = ctx;
  // ---- report state to the tab strip
  store.on('dirty', (d) => call('state', { dirty: d }));
  const reportEmpty = () => call('state', { empty: !state.doc, ...(state.localPath ? { path: state.localPath } : {}) });
  viewer.on?.('document', reportEmpty);
  window.__studio = {
    async saveAndReport() { await ctx.save(false); return !store.dirty; },
    run
  };

  // ---- exact glyph positions for text selection (words the page image cannot separate, e.g. Sinhala)
  let gDoc = null, gBytes = null;
  const gPages = new Map();
  viewer.glyphSource = async (index) => {
    const bytes = state.baseBytes;
    if (!bytes) return null;
    if (bytes !== gBytes) { gBytes = bytes; gPages.clear(); gDoc = import('./editops.js').then((E) => E.loadDoc(bytes).then((doc) => ({ E, doc }))); }
    if (!gPages.has(index)) {
      gPages.set(index, gDoc.then(({ E, doc }) => E.analyse(doc, index).glyphs.map((g) => ({ id: g.id, x: g.x, y: g.y, x2: g.x2, size: g.size, space: g.space, dir: g.dir, invisible: g.invisible, uni: g.uni }))).catch((e) => { console.warn('glyphs', e); return null; }));
    }
    return gPages.get(index);
  };

  // ---- core commands (menu + ribbon + keys)
  const C = command;
  C('open', () => ctx.pickFile());
  C('save', () => ctx.save(false));
  C('saveAs', () => ctx.save(true));
  C('print', () => ctx.printDoc());
  C('password', () => need() && ctx.passwordDialog());
  C('merge', () => ctx.mergeDialog());
  C('ocr', () => need() && ctx.ocrDialog());
  C('settings', () => ctx.openSettings());
  C('shortcuts', () => ctx.showShortcuts());
  C('autoBookmark', () => need() && ctx.autoBookmark());
  C('addBookmark', () => need() && ctx.addBookmark());
  C('find', () => need() && ctx.openFind());
  C('undo', () => ctx.undo());
  C('redo', () => ctx.redo());
  C('palette', () => need() && ctx.togglePalette());
  C('sidebar', () => $('#btnSidebar')?.click());
  C('ai', () => $('#btnAI')?.click());
  // straight to the viewer, so that a locked zoom says so (its buttons are disabled then)
  C('zoomIn', () => viewer.zoomBy(1));
  C('zoomOut', () => viewer.zoomBy(-1));
  C('fitWidth', () => viewer.setZoom('width'));
  C('fitPage', () => viewer.setZoom('page'));
  C('zoomLock', () => ctx.setZoomLock(!viewer.zoomLocked));
  document.addEventListener('zoomlockchange', () => ctx.ribbon?.sync());
  C('actualSize', () => viewer.setZoom?.(1));
  C('rotateLeft', () => $('#btnRotL')?.click());
  C('rotateRight', () => $('#btnRotR')?.click());
  host.onCommand((cmd, arg) => {
    if (cmd.startsWith('tool:')) { if (need()) selectTool(cmd.slice(5)); return; }
    run(cmd, arg);
  });

  // ---- feature modules (each registers its own commands)
  const mods = await Promise.all([
    import('./edit.js'), import('./review.js'), import('./pages.js'), import('./forms.js'),
    import('./stamps.js'), import('./redact.js'), import('./decorate.js'), import('./extras.js'), import('./bars.js'), import('./tablist.js')
  ]);
  for (const m of mods) await m.init?.(ctx);

  installCopy();
  ctx.ribbon = new Ribbon(ctx);
  ctx.ribbon.sync();
  (await import('./bars.js')).afterRibbon();
  window.__studioMenuItems = () => barsMod.menuItems();
  wireWelcome(ctx);
  wireKeys(ctx);
  return {
    async openPending() {
      const p = await call('takePendingBytes');
      if (!p) return false;
      state.fileName = p.name || 'Untitled.pdf';
      state.localPath = null; state.fileUrl = null; state.fileHandle = null; state.viewKey = 'new:' + Date.now();
      await ctx.openBytes(p.bytes);
      store.touch();
      return true;
    }
  };
}

export function need() {
  if (!app.state.doc) { toast('Open a PDF first.'); return false; }
  return true;
}

export function selectTool(t) {
  const extra = window.__studioTools?.[t];
  if (extra) { extra(); return; }
  app.setTool(t);
}

function wireWelcome(ctx) {
  $('#welcomeMerge')?.addEventListener('click', () => ctx.mergeDialog());
  const list = $('#recentList');
  const fill = async () => {
    if (!list) return;
    const files = await call('recent');
    list.textContent = '';
    if (!files.length) return;
    list.append(el('div', { class: 'recent-h', text: 'Recent files' }));
    for (const p of files.slice(0, 8)) {
      const name = p.split(/[\\/]/).pop();
      list.append(el('button', { class: 'recent-item', title: p, onclick: () => call('openPath', p) }, [
        el('span', { class: 'rn', text: name }), el('span', { class: 'rp', text: p.slice(0, p.length - name.length - 1) })
      ]));
    }
  };
  const obs = new MutationObserver(() => { if (!$('#welcome').hidden) fill(); });
  obs.observe($('#welcome'), { attributes: true, attributeFilter: ['hidden'] });
  fill();
  // Dropped files open in their own tab (the app knows their path, so Save overwrites them)
  document.addEventListener('drop', (e) => {
    const files = [...(e.dataTransfer?.files || [])].map((f) => window.fernaHost.pathForFile(f)).filter((p) => /\.pdf$/i.test(p));
    if (files.length) { e.preventDefault(); e.stopImmediatePropagation(); call('openPaths', files); }
  }, true);
}

function wireKeys(ctx) {
  const typing = (e) => e.target.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""]');
  document.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    // letters by physical key: with Ctrl+Shift Windows may switch the keyboard layout (e.g. to Sinhala),
    // and then e.key is not a Latin letter
    const k = /^Key[A-Z]$/.test(e.code || '') ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
    let cmd = null;
    if (ctrl && !e.shiftKey && !e.altKey && k === 'e') cmd = 'editMode';
    else if (ctrl && !e.shiftKey && k === 'h') cmd = 'replace';
    else if (ctrl && k === ',') cmd = 'settings';
    else if (ctrl && e.altKey && k === 'm') cmd = 'reviewComment';
    else if (ctrl && e.altKey && k === 'c') cmd = 'commentsPane';
    else if (ctrl && e.altKey && k === 'd') cmd = 'properties';
    else if (ctrl && e.shiftKey && k === 'e') cmd = 'reviewMode';
    else if (ctrl && e.shiftKey && k === 'o') cmd = 'organise';
    else if (ctrl && e.shiftKey && k === 'y') cmd = 'readAloud';
    else if (e.altKey && !ctrl && e.key === 'ArrowDown' && !typing(e)) cmd = 'nextComment';
    else if (e.altKey && !ctrl && e.key === 'ArrowUp' && !typing(e)) cmd = 'prevComment';
    else if (e.key === 'F1' && !ctrl) { e.preventDefault(); call('manualPath').then((p) => p && call('openPath', p)); return; }
    else if (e.key === 'F11') { e.preventDefault(); call('shellKey', 'fullScreen'); return; }
    else if (e.key === 'F1' && ctrl) { e.preventDefault(); e.stopImmediatePropagation(); run('toggleRibbonPin'); return; }
    else if (ctrl && e.shiftKey && k === 'f') cmd = 'toggleBars';
    else if (ctrl && e.shiftKey && !e.altKey && (k === 'a' || k === 'l')) cmd = 'allTabs';
    else if (ctrl && !e.shiftKey && !e.altKey && (e.key === 'PageDown' || e.key === 'PageUp')) { e.preventDefault(); e.stopImmediatePropagation(); call('shellKey', e.key === 'PageDown' ? 'nextTab' : 'prevTab'); return; }
    else if (e.altKey && !ctrl && !e.shiftKey && /^[fevcrpth]$/.test(k) && !typing(e)) {
      const name = { f: 'File', e: 'Edit', v: 'View', c: 'Comment', r: 'Review', p: 'Pages', t: 'Tools', h: 'Help' }[k];
      e.preventDefault(); e.stopImmediatePropagation(); call('popupMenu', name); return;
    }
    else if (ctrl && !e.altKey && (k === 't' || k === 'n' || k === 'w' || k === 'tab' || (e.shiftKey && k === 'i'))) {
      e.preventDefault(); e.stopImmediatePropagation();
      call('shellKey', k === 't' ? 'newTab' : k === 'n' ? 'newWindow' : k === 'w' ? 'closeTab' : k === 'i' ? 'devTools' : 'toggleTab');
      return;
    }
    if (cmd) { e.preventDefault(); e.stopImmediatePropagation(); run(cmd); }
  }, true);
}

// ---------- helpers shared by the feature modules
export function dialog({ title, body, ok = 'OK', cancel = 'Cancel', wide = false, onOk }) {
  return new Promise((resolve) => {
    const back = el('div', { class: 'dialog-backdrop' });
    const close = (v) => { back.remove(); document.removeEventListener('keydown', esc, true); resolve(v); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } };
    const okBtn = el('button', { class: 'btn primary', text: ok });
    okBtn.onclick = async () => {
      try {
        const v = onOk ? await onOk() : true;
        if (v === false) return;
        close(v ?? true);
      } catch (e) { toast(e.message || String(e), 5000); }
    };
    const box = el('div', { class: 'dialog' + (wide ? ' wide' : ''), role: 'dialog' }, [
      el('h2', { text: title }), body,
      el('div', { class: 'actions' }, [cancel ? el('button', { class: 'btn', text: cancel, onclick: () => close(null) }) : null, okBtn].filter(Boolean))
    ]);
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') { e.preventDefault(); okBtn.click(); }
    });
    back.append(box);
    document.body.append(back);
    document.addEventListener('keydown', esc, true);
    setTimeout(() => box.querySelector('input, textarea, select')?.focus(), 30);
  });
}

export function field(label, input, hint) {
  return el('label', { class: 'st-field' }, [el('span', { class: 'st-lbl', text: label }), input, hint ? el('span', { class: 'muted small', text: hint }) : null].filter(Boolean));
}

export function parsePages(text, n) {
  const out = new Set();
  const s = String(text || '').trim();
  if (!s) return [];
  for (const part of s.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d+)?\s*(-)?\s*(\d+)?$/.exec(part);
    if (!m || (!m[1] && !m[3])) throw new Error(`“${part}” is not a page or range`);
    let a = m[1] ? +m[1] : 1;
    let b = m[2] ? (m[3] ? +m[3] : n) : a;
    if (a > b) [a, b] = [b, a];
    if (a < 1 || b > n) throw new Error(`Page ${a < 1 ? a : b} does not exist (the document has ${n} pages)`);
    for (let i = a; i <= b; i++) out.add(i - 1);
  }
  return [...out].sort((x, y) => x - y);
}
