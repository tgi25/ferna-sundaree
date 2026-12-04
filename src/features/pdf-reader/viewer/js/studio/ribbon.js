// The tabbed toolbar ("ribbon") found in desktop PDF software: Home · Comment · Edit · Review · Pages · Forms & Sign · Protect.
import { el } from '../util.js';
import { run, selectTool } from './index.js';

const I = {
  open: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  save: '<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8V3M7 21v-7h10v7"/>',
  print: '<path d="M6 9V3h12v6M6 18H4a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-2"/><path d="M6 14h12v7H6z"/>',
  merge: '<path d="M4 4h7v7H4zM13 13h7v7h-7z"/><path d="M11 7.5h4.5V13M13 16.5H8.5V11"/>',
  scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M4 12h16"/>',
  props: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  speak: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  find: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>',
  replace: '<path d="M4 7h11l-3-3M20 17H9l3 3"/>',
  cursor: '<path d="M5 3l6 17 2.5-7L21 10.5z"/>',
  hand: '<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11M11 10V4a1.5 1.5 0 0 1 3 0v6M14 10V5.5a1.5 1.5 0 0 1 3 0V12M17 9.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-4.6-2.2L4.3 14.5a1.5 1.5 0 0 1 2.3-1.9L8 14"/>',
  highlight: '<path d="M9 15l-2 2v3h3l2-2"/><path d="M9 15l7-11 4 4-11 7z"/><path d="M4 21h16" stroke-width="3" opacity=".45"/>',
  underline: '<path d="M7 4v6a5 5 0 0 0 10 0V4M5 20h14"/>',
  strike: '<path d="M16 6.5A4 3 0 0 0 12 4c-2.5 0-4 1.3-4 3 0 3.5 8 2.5 8 7 0 2-1.8 3.5-4.2 3.5A5 5 0 0 1 7.5 15M4 12h16"/>',
  squiggly: '<path d="M7 4v5a5 5 0 0 0 10 0V4"/><path d="M3 19l2.25-2 2.25 2 2.25-2 2.25 2 2.25-2 2.25 2 2.25-2 2.25 2"/>',
  note: '<path d="M5 4h14a1 1 0 0 1 1 1v10l-5 5H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M15 20v-5h5M8 9h8M8 13h5"/>',
  text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  callout: '<rect x="9" y="3" width="12" height="9" rx="1"/><path d="M12 7.5h6M9 10l-6 9"/>',
  pen: '<path d="M3 21c3-1 4-4 6-6l8.5-8.5a2.1 2.1 0 0 0-3-3L6 12c-2 2-5 3-6 6"/><path d="M13 5l3 3"/>',
  marker: '<path d="M14 4l6 6-8 8H8v-4z"/><path d="M4 21h8" stroke-width="3" opacity=".45"/>',
  eraser: '<path d="M8 20l-4.3-4.3a1.5 1.5 0 0 1 0-2.1L13.6 3.7a1.5 1.5 0 0 1 2.1 0l4.6 4.6a1.5 1.5 0 0 1 0 2.1L10 20z"/><path d="M8 20h12M9 9l6 6"/>',
  rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>',
  line: '<path d="M5 19L19 5"/>',
  arrow: '<path d="M5 19L19 5M10 5h9v9"/>',
  polygon: '<path d="M12 3l8 6-3 11H7L4 9z"/>',
  polyline: '<path d="M3 18l5-9 5 6 4-10 4 6"/>',
  cloud: '<path d="M7 18a4 4 0 0 1-.8-7.9A5 5 0 0 1 16 8.5a4 4 0 0 1 1 9.5z"/>',
  stamp: '<path d="M9 3h6v5l3 4H6l3-4z"/><path d="M4 15h16v3H4zM6 21h12"/>',
  areahl: '<rect x="3.5" y="5.5" width="17" height="13" rx="1" fill="currentColor" fill-opacity=".28" stroke-dasharray="3 2"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/><path d="M14 20h6"/>',
  addtext: '<path d="M4 6V4h10v2M9 4v12M7 16h4"/><path d="M18 12v8M14 16h8"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 8"/>',
  redact: '<rect x="3" y="7" width="18" height="10" rx="1" fill="currentColor"/>',
  apply: '<path d="M4 12l5 5L20 6"/>',
  water: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  header: '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M7 7h10M7 17h10" stroke-width="2.5"/>',
  number: '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M10 15l2-2v6"/>',
  review: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12.5h5"/>',
  comment: '<path d="M4 5h16v11H9l-5 4z"/><path d="M12 8v5M9.5 10.5h5"/>',
  insert: '<path d="M12 20V9M7 14l5-5 5 5"/><path d="M4 4h16"/>',
  replacetext: '<path d="M4 9h7" stroke-width="2.4"/><path d="M14 16h6M17 13v6"/><path d="M4 16l4-8"/>',
  deletetext: '<path d="M4 12h16"/><path d="M6 8h12M6 16h12" opacity=".4"/>',
  pane: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M15 4v16M17 8h2M17 11h2"/>',
  prev: '<path d="M15 6l-6 6 6 6"/>',
  next: '<path d="M9 6l6 6-6 6"/>',
  accept: '<path d="M4 12l5 5L20 6"/>',
  reject: '<path d="M6 6l12 12M18 6L6 18"/>',
  summary: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 15.5h7M9 19h4"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  organise: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="9" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  blank: '<path d="M6 3h9l4 4v14H6z"/><path d="M12 11v6M9 14h6"/>',
  insertfile: '<path d="M6 3h9l4 4v14H6z"/><path d="M12 17v-6M9 14l3 3 3-3"/>',
  extract: '<path d="M6 3h9l4 4v14H6z"/><path d="M12 11v6M9 14l3-3 3 3"/>',
  delpage: '<path d="M6 3h9l4 4v14H6z"/><path d="M9.5 11.5l5 5M14.5 11.5l-5 5"/>',
  dup: '<rect x="8" y="8" width="12" height="13" rx="1"/><path d="M16 8V4H4v13h4"/>',
  rotl: '<path d="M4 4v5h5"/><path d="M4.6 9A8 8 0 1 1 6 16.5"/>',
  rotr: '<path d="M20 4v5h-5"/><path d="M19.4 9A8 8 0 1 0 18 16.5"/>',
  bmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  form: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M6 9h5M6 14h5"/><rect x="13" y="8" width="5" height="2.5"/><rect x="13" y="13" width="5" height="2.5"/>',
  sign: '<path d="M3 17c3-6 5-9 6-8s-2 7 0 7 3-5 5-5-1 5 1 5 3-2 4-3"/><path d="M3 21h18"/>',
  date: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  zoomlock: '<circle cx="9.5" cy="9.5" r="6"/><path d="M14 14l2.2 2.2"/><rect x="14.5" y="16" width="8" height="6.3" rx="1.3" fill="currentColor"/><path d="M16.3 16v-1.4a2.2 2.2 0 0 1 4.4 0V16"/>',
  ai: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  export: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 15v5h14v-5"/>',
  clean: '<path d="M4 20l7-7M13 11l5-5 2 2-5 5zM6 14l4 4"/>'
};

const TABS = [
  ['Home', [
    ['open', 'Open', 'open'], ['save', 'Save', 'save'], ['print', 'Print', 'print'], '|',
    ['tool:select', 'Select', 'cursor'], ['tool:hand', 'Hand', 'hand'], ['zoomLock', 'Lock zoom', 'zoomlock', 'toggle'], ['find', 'Find', 'find'], ['replace', 'Replace', 'replace'], '|',
    ['merge', 'Merge', 'merge'], ['ocr', 'OCR', 'scan'], ['autoBookmark', 'Bookmarks', 'bmark'], ['ai', 'AI', 'ai'], ['readAloud', 'Read aloud', 'speak'], ['properties', 'Properties', 'props']
  ]],
  ['Comment', [
    ['tool:highlight', 'Highlight', 'highlight'], ['tool:underline', 'Underline', 'underline'], ['tool:strikeout', 'Strike', 'strike'], ['tool:squiggly', 'Squiggly', 'squiggly'], ['tool:areahl', 'Area', 'areahl'], '|',
    ['tool:note', 'Note', 'note'], ['tool:freetext', 'Text box', 'text'], ['tool:callout', 'Callout', 'callout'], '|',
    ['tool:pen', 'Pen', 'pen'], ['tool:marker', 'Marker', 'marker'], ['tool:eraser', 'Eraser', 'eraser'], '|',
    ['tool:rect', 'Rectangle', 'rect'], ['tool:ellipse', 'Ellipse', 'ellipse'], ['tool:line', 'Line', 'line'], ['tool:arrow', 'Arrow', 'arrow'], ['tool:polygon', 'Polygon', 'polygon'], ['tool:polyline', 'Polyline', 'polyline'], ['tool:cloud', 'Cloud', 'cloud'], '|',
    ['stamp', 'Stamp', 'stamp'], ['commentsPane', 'Comments', 'pane']
  ]],
  ['Edit', [
    ['editMode', 'Edit text & images', 'edit', 'toggle'], ['addText', 'Add text', 'addtext'], ['addImage', 'Add image', 'image'], '|',
    ['replace', 'Find & replace', 'replace'], '|',
    ['tool:redact', 'Mark redaction', 'redact'], ['applyRedactions', 'Apply redactions', 'apply'], '|',
    ['watermark', 'Watermark', 'water'], ['headerFooter', 'Header & footer', 'header'], ['pageNumbers', 'Page numbers', 'number']
  ]],
  ['Review', [
    ['reviewMode', 'Start reviewing', 'review', 'toggle'], ['reviewer', 'Reviewer', 'person'], '|',
    ['reviewComment', 'New comment', 'comment'], ['reviewInsert', 'Insert', 'insert'], ['reviewReplace', 'Replace', 'replacetext'], ['reviewDelete', 'Delete', 'deletetext'], '|',
    ['commentsPane', 'Reviewing pane', 'pane'], ['prevComment', 'Previous', 'prev'], ['nextComment', 'Next', 'next'], '|',
    ['accept', 'Accept', 'accept'], ['reject', 'Reject', 'reject'], ['acceptAll', 'Accept all', 'accept'], ['rejectAll', 'Reject all', 'reject'], ['applyAccepted', 'Apply accepted', 'edit'], '|',
    ['reviewSummary', 'Summary', 'summary']
  ]],
  ['Pages', [
    ['organise', 'Organise', 'organise', 'toggle'], ['insertBlank', 'Blank page', 'blank'], ['insertFile', 'Insert file', 'insertfile'], ['extract', 'Extract', 'extract'], ['deletePages', 'Delete', 'delpage'], ['duplicatePage', 'Duplicate', 'dup'], '|',
    ['rotateLeft', 'Rotate left', 'rotl'], ['rotateRight', 'Rotate right', 'rotr'], '|',
    ['pageNumbers', 'Page numbers', 'number'], ['headerFooter', 'Header & footer', 'header'], ['watermark', 'Watermark', 'water'], '|',
    ['addBookmark', 'Add bookmark', 'bmark'], ['merge', 'Merge', 'merge'], ['exportImages', 'Export images', 'export']
  ]],
  ['Forms & Sign', [
    ['forms', 'Fill forms', 'form', 'toggle'], ['sign', 'Sign', 'sign'], ['stamp', 'Stamp', 'stamp'], ['dateStamp', 'Date', 'date']
  ]],
  ['Protect', [
    ['password', 'Password', 'lock'], ['tool:redact', 'Mark redaction', 'redact'], ['applyRedactions', 'Apply redactions', 'apply'], ['sanitize', 'Remove hidden info', 'clean']
  ]]
];

export class Ribbon {
  constructor() {
    this.toggles = new Map();
    const tabs = el('div', { class: 'rb-tabs', role: 'tablist' });
    const body = el('div', { class: 'rb-body' });
    this.el = el('div', { id: 'ribbon' }, [tabs, body]);
    const saved = (() => { try { return localStorage.getItem('ribbonTab'); } catch { return null; } })();
    const panes = [];
    TABS.forEach(([name, items], k) => {
      const t = el('button', { class: 'rb-tab', text: name, role: 'tab' });
      const pane = el('div', { class: 'rb-pane', hidden: true });
      for (const it of items) {
        if (it === '|') { pane.append(el('span', { class: 'rb-sep' })); continue; }
        const [cmd, label, ic, kind] = it;
        const b = el('button', { class: 'rb-btn', title: label, 'data-cmd': cmd });
        b.innerHTML = `<svg viewBox="0 0 24 24">${I[ic] || ''}</svg><span>${label}</span>`;
        b.addEventListener('click', () => (cmd.startsWith('tool:') ? selectTool(cmd.slice(5)) : run(cmd)));
        if (kind === 'toggle') { if (!this.toggles.has(cmd)) this.toggles.set(cmd, []); this.toggles.get(cmd).push(b); }
        pane.append(b);
      }
      t.addEventListener('click', () => this.tabClick(k));
      t.addEventListener('dblclick', () => run('toggleRibbonPin'));
      tabs.append(t);
      body.append(pane);
      panes.push([t, pane, name]);
    });
    const pin = el('button', { class: 'rb-collapse', title: '' });
    pin.onclick = () => run('toggleRibbonPin');
    this.pinBtn = pin;
    tabs.append(el('span', { class: 'rb-spacer' }), pin);
    this.panes = panes;
    this.body = body;
    const header = document.querySelector('header') || document.querySelector('#toolbar');
    header.after(this.el);
    this.current = Math.max(0, panes.findIndex((p) => p[2] === saved));
    this.show(this.current);
    this.state = {};
    this.pinned = true;
    // collapsed ribbon: a dropped-down tab closes when you click elsewhere, after a command, or with Esc
    document.addEventListener('pointerdown', (e) => { if (this.dropped && !this.el.contains(e.target)) this.closeDrop(); }, true);
    body.addEventListener('click', (e) => { if (this.dropped && e.target.closest('.rb-btn')) setTimeout(() => this.closeDrop(), 0); });
    document.addEventListener('keydown', (e) => { if (this.dropped && e.key === 'Escape') { e.stopImmediatePropagation(); this.closeDrop(); } }, true);
  }

  setPinned(p) {
    this.pinned = !!p;
    this.el.classList.toggle('unpinned', !this.pinned);
    this.pinBtn.innerHTML = this.pinned
      ? '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 10l4-4 4 4"/></svg>'
      : '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M10 2l4 4-2 1-2 3 1 2-1 1-3-3-4 4H2v-1l4-4-3-3 1-1 2 1 3-2z"/></svg>';
    this.pinBtn.title = this.pinned ? 'Collapse the ribbon — show only its tabs (Ctrl+F1)' : 'Pin the ribbon open (Ctrl+F1, or double-click a tab)';
    if (this.pinned) this.closeDrop();
    else this.panes.forEach(([t]) => t.classList.remove('active'));
    if (this.pinned) this.show(this.current);
  }

  tabClick(k) {
    if (this.pinned) { this.show(k); return; }
    if (this.dropped && this.current === k) { this.closeDrop(); return; }
    this.show(k);
    this.dropped = true;
    this.el.classList.add('dropped');
  }
  closeDrop() {
    if (!this.dropped) return;
    this.dropped = false;
    this.el.classList.remove('dropped');
    if (!this.pinned) this.panes.forEach(([t]) => t.classList.remove('active'));
  }

  show(k) {
    this.current = k;
    this.panes.forEach(([t, p], i) => { t.classList.toggle('active', i === k); p.hidden = i !== k; });
    try { localStorage.setItem('ribbonTab', this.panes[k][2]); } catch { /* ignore */ }
  }
  showTab(name) { const k = this.panes.findIndex((p) => p[2] === name); if (k >= 0) { this.show(k); if (!this.pinned) this.panes[k][0].classList.remove('active'); } }

  setToggle(cmd, on) { this.state[cmd] = on; for (const b of this.toggles.get(cmd) || []) b.classList.toggle('on', !!on); }
  sync() {
    this.setToggle('editMode', document.body.classList.contains('edit-mode'));
    this.setToggle('reviewMode', document.body.classList.contains('review-mode'));
    this.setToggle('organise', document.body.classList.contains('organise-mode'));
    this.setToggle('forms', document.body.classList.contains('forms-mode'));
    this.setToggle('zoomLock', document.body.classList.contains('zoom-locked'));
  }
}
