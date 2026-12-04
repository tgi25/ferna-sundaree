'use strict';
// The menus of Ferna PDF Studio 1.3.0 for PDF tabs in the browser: Alt+F, Alt+E, Alt+V, Alt+C,
// Alt+R, Alt+P, Alt+T and Alt+H open them at the top of the page (there is no menu bar in the
// browser: the ribbon and these menus hold every command). Commands go to the PDF tab's viewer.
const { Menu } = require('electron');
const path = require('path');

function template(win, tab, h) {
  const send = cmd => () => win.ctx.pdfCommand(tab, cmd);
  const c = (label, cmd, accelerator, extra = {}) => ({ label, accelerator, registerAccelerator: false, click: send(cmd), ...extra });
  const tool = (label, t, accelerator) => c(label, 'tool:' + t, accelerator);
  const recent = h.recent.length
    ? [...h.recent.slice(0, 9).map((p, i) => ({ label: `&${i + 1} ${path.basename(p)}  —  ${path.dirname(p)}`, click: () => h.openFiles([p]) })), { type: 'separator' }, { label: 'Clear recent files', click: h.clearRecent }]
    : [{ label: '(none)', enabled: false }];
  const run = cmd => () => win.run(cmd);
  return [
    { label: '&File', submenu: [
      { label: '&Open…', accelerator: 'Ctrl+O', registerAccelerator: false, click: send('open') },
      { label: 'Open &recent', submenu: recent },
      { type: 'separator' },
      c('&Save', 'save', 'Ctrl+S'), c('Save &As…', 'saveAs', 'Ctrl+Shift+S'),
      { label: '&Export', submenu: [c('Pages as images (PNG/JPEG)…', 'exportImages'), c('Text (.txt)…', 'exportText'), c('Review summary (PDF)…', 'reviewSummary'), c('Review summary (CSV)…', 'reviewCsv')] },
      c('&Merge PDF files…', 'merge'),
      { type: 'separator' },
      c('Password protection…', 'password'), c('Document &properties…', 'properties', 'Ctrl+Alt+D'),
      { type: 'separator' },
      c('&Print…', 'print', 'Ctrl+P'),
      { type: 'separator' },
      { label: '&Close tab', accelerator: 'Ctrl+W', registerAccelerator: false, click: () => win.closeTab(tab) },
    ] },
    { label: '&Edit', submenu: [
      c('&Undo', 'undo', 'Ctrl+Z'), c('&Redo', 'redo', 'Ctrl+Y'),
      { type: 'separator' },
      { role: 'cut', registerAccelerator: false }, { role: 'copy', registerAccelerator: false }, { role: 'paste', registerAccelerator: false },
      { type: 'separator' },
      c('&Find…', 'find', 'Ctrl+F'), c('Find and &replace…', 'replace', 'Ctrl+H'),
      { type: 'separator' },
      c('&Edit text and images', 'editMode', 'Ctrl+E'), c('Add &text', 'addText'), c('Add &image…', 'addImage'),
      { type: 'separator' },
      c('Pre&ferences…', 'settings', 'Ctrl+,'),
    ] },
    { label: '&View', submenu: [
      c('Zoom &in', 'zoomIn', 'Ctrl+='), c('Zoom &out', 'zoomOut', 'Ctrl+-'), c('&Actual size', 'actualSize'), c('Fit &width', 'fitWidth', 'Ctrl+0'), c('Fit &page', 'fitPage', 'P'),
      c('&Lock zoom', 'zoomLock', 'Ctrl+Alt+Z'),
      { type: 'separator' },
      c('Rotate page &right', 'rotateRight', 'R'), c('Rotate page &left', 'rotateLeft', 'Shift+R'),
      { type: 'separator' },
      { label: '&Toolbars', submenu: h.toolbars() },
      c('&Sidebar', 'sidebar', 'F4'), c('&Comments pane', 'commentsPane', 'Ctrl+Alt+C'), c('AI &assistant', 'ai', 'I'), c('Read &aloud', 'readAloud', 'Ctrl+Shift+Y'),
      { type: 'separator' },
      { label: '&Full screen', accelerator: 'F11', registerAccelerator: false, click: run('fullscreen') },
      { label: 'All open &tabs…', accelerator: 'Ctrl+Shift+A', registerAccelerator: false, click: run('tabsAtPointer') },
      { label: 'Switch to the last tab used', accelerator: 'Ctrl+Tab', registerAccelerator: false, click: run('recentTab') },
    ] },
    { label: '&Comment', submenu: [
      tool('Select', 'select', 'V'), tool('Hand', 'hand', 'H'),
      { type: 'separator' },
      tool('Highlight', 'highlight', '1'), tool('Underline', 'underline', '2'), tool('Strike-out', 'strikeout', '3'), tool('Squiggly', 'squiggly', '4'), tool('Area highlight', 'areahl', '7'),
      { type: 'separator' },
      tool('Sticky note', 'note', 'N'), tool('Text box', 'freetext', 'T'), tool('Callout', 'callout'),
      { type: 'separator' },
      tool('Pen', 'pen', '5'), tool('Marker', 'marker', '6'), tool('Eraser', 'eraser', 'E'),
      { type: 'separator' },
      tool('Rectangle', 'rect'), tool('Ellipse', 'ellipse'), tool('Line', 'line'), tool('Arrow', 'arrow'), tool('Polygon', 'polygon'), tool('Polyline', 'polyline'), tool('Cloud', 'cloud'),
      { type: 'separator' },
      c('Stamp…', 'stamp'), c('Annotation panel', 'palette', 'A'),
    ] },
    { label: '&Review', submenu: [
      c('&Start reviewing', 'reviewMode', 'Ctrl+Shift+E'), c('Reviewer name and colour…', 'reviewer'),
      { type: 'separator' },
      c('New &comment', 'reviewComment', 'Ctrl+Alt+M'), c('Suggest &insertion', 'reviewInsert'), c('Suggest re&placement', 'reviewReplace'), c('Suggest &deletion', 'reviewDelete'),
      { type: 'separator' },
      c('&Reviewing pane', 'commentsPane', 'Ctrl+Alt+C'), c('&Previous comment', 'prevComment', 'Alt+Up'), c('&Next comment', 'nextComment', 'Alt+Down'),
      { type: 'separator' },
      c('&Accept', 'accept'), c('Re&ject', 'reject'), c('Accept all', 'acceptAll'), c('Reject all', 'rejectAll'),
      { type: 'separator' },
      c('Apply accepted changes to the text', 'applyAccepted'),
      { type: 'separator' },
      c('Export review summary (PDF)…', 'reviewSummary'), c('Export review summary (CSV)…', 'reviewCsv'),
    ] },
    { label: '&Pages', submenu: [
      c('&Organise pages', 'organise', 'Ctrl+Shift+O'), c('Insert &blank page', 'insertBlank'), c('&Insert pages from a file…', 'insertFile'), c('&Extract pages…', 'extract'), c('&Delete pages…', 'deletePages'), c('D&uplicate page', 'duplicatePage'),
      { type: 'separator' },
      c('Page &numbers…', 'pageNumbers'), c('&Header and footer…', 'headerFooter'), c('&Watermark…', 'watermark'), c('Remove added watermarks, headers and footers', 'removeDecorations'),
      { type: 'separator' },
      c('Add bookmark here', 'addBookmark', 'Ctrl+D'), c('Auto-Bookmark', 'autoBookmark'), c('Recognise text (OCR)…', 'ocr'),
    ] },
    { label: '&Tools', submenu: [
      c('&Edit text and images', 'editMode', 'Ctrl+E'), c('&Fill in forms', 'forms'), c('&Sign…', 'sign'), c('S&tamp…', 'stamp'),
      { type: 'separator' },
      c('Mark for &redaction', 'tool:redact'), c('&Apply redactions…', 'applyRedactions'),
      { type: 'separator' },
      c('&Password protection…', 'password'), c('AI &assistant', 'ai', 'I'), c('&Merge PDF files…', 'merge'), c('Recognise text (&OCR)…', 'ocr'),
    ] },
    { label: '&Help', submenu: [
      { label: '&User manual', accelerator: 'F1', registerAccelerator: false, click: h.manual },
      c('&Keyboard shortcuts', 'shortcuts', '?'),
    ] },
  ];
}

/** One of the menus by name ("File", "Edit" …), or all of them in one menu. */
function menu(win, tab, name, h) {
  const t = template(win, tab, h);
  if (!name) return Menu.buildFromTemplate(t);
  const item = t.find(x => x.label.replace(/&/g, '') === name);
  return item ? Menu.buildFromTemplate(item.submenu) : null;
}

/** Toolbars of the PDF reader (the browser's own bars stay with Ctrl+Shift+H). */
function toolbarItems(ui, set, toggleAll) {
  return [
    { label: ui.quickBar || ui.ribbonTabs ? 'Hide all toolbars' : 'Show all toolbars', accelerator: 'Ctrl+Shift+F', registerAccelerator: false, click: toggleAll },
    { type: 'separator' },
    { label: 'Quick access toolbar', type: 'checkbox', checked: ui.quickBar, click: () => set({ quickBar: !ui.quickBar }) },
    { label: 'Ribbon tabs', type: 'checkbox', checked: ui.ribbonTabs, click: () => set({ ribbonTabs: !ui.ribbonTabs }) },
    { label: 'Keep the ribbon open', type: 'checkbox', accelerator: 'Ctrl+F1', registerAccelerator: false, checked: ui.ribbonPinned, click: () => set({ ribbonPinned: !ui.ribbonPinned }) },
  ];
}

module.exports = { menu, toolbarItems, template };
