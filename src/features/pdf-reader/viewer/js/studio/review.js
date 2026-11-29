// "Review a PDF" — reviewing like Word's Review tab: every comment and suggested change carries the reviewer's name,
// initials, colour and time; changes can be suggested (insert / delete / replace) or typed straight into the text
// (tracked as suggestions); comments have replies and a status (Accepted, Rejected, Completed, Cancelled);
// a reviewing pane lists everything with filters and next/previous; accepted changes can be applied to the text;
// a review summary can be exported. Everything is stored as standard PDF annotations (as Acrobat writes them).
import { $, el, toast, uid } from '../util.js';
import { showPopover, hidePopover, popBtn, swatchBtn } from '../ui.js';
import { bbox, normRect, initialsOf, TYPE_LABEL } from '../annots.js';
import { app, command, call, need, dialog, field } from './index.js';
import { applyEdit, findFont } from './docops.js';
import * as E from './editops.js';
import { FontSet } from './textwriter.js';
import { blockChars } from './pageedit.js';

const PALETTE = ['#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#db2777', '#4d7c0f'];
const STATES = ['Accepted', 'Rejected', 'Completed', 'Cancelled', 'None'];
let pane = null, paneOpen = false, reviewOn = false;
const filters = { author: '', status: '', kind: '', q: '' };
let currentId = null;

export const reviewer = () => app.state.settings.reviewer || null;
export function isReviewing() { return reviewOn; }

export async function init() {
  const { store, state } = app;
  // every new annotation carries the reviewer's name and colour
  const add = store.add.bind(store);
  store.add = (a) => {
    const r = reviewer();
    if (r) { if (!a.author) a.author = r.name; if (!a.reviewColor) a.reviewColor = r.color; }
    return add(a);
  };
  if (!state.settings.reviewer && state.settings.author) state.settings.reviewer = { name: state.settings.author, initials: initialsOf(state.settings.author), color: PALETTE[0] };

  command('reviewMode', () => need() && setReview(!reviewOn));
  command('reviewer', () => reviewerDialog());
  command('reviewComment', () => need() && ensureReviewer().then((ok) => ok && newComment()));
  command('reviewInsert', () => need() && ensureReviewer().then((ok) => ok && suggest('insert')));
  command('reviewReplace', () => need() && ensureReviewer().then((ok) => ok && suggest('replace')));
  command('reviewDelete', () => need() && ensureReviewer().then((ok) => ok && suggest('delete')));
  command('commentsPane', () => need() && togglePane());
  command('nextComment', () => need() && step(1));
  command('prevComment', () => need() && step(-1));
  command('accept', () => setStatusCurrent('Accepted'));
  command('reject', () => setStatusCurrent('Rejected'));
  command('acceptAll', () => setStatusAll('Accepted'));
  command('rejectAll', () => setStatusAll('Rejected'));
  command('applyAccepted', () => need() && applyAccepted());
  command('reviewSummary', () => need() && exportSummaryPdf());
  command('reviewCsv', () => need() && exportCsv());

  window.__studioTools ||= {};
  window.__studioTools.caret = () => { ensureReviewer().then((ok) => ok && startCaretTool()); };

  pane = el('aside', { id: 'reviewPane', hidden: true });
  $('#main').append(pane);
  store.on('change', () => paneOpen && renderPane());
  store.on('reset', () => { if (paneOpen) renderPane(); });
  app.tools.on?.('select', (id) => { currentId = id || currentId; if (paneOpen) highlightCard(id); });
  // clicking a reviewer badge on the page selects that item
  app.container.addEventListener('click', (e) => {
    const b = e.target.closest('.rv-badge');
    if (!b) return;
    e.stopPropagation();
    focusItem(b.dataset.target, true);
  }, true);
  // the selection popup offers review actions while reviewing
  const tools = app.tools;
  const plain = tools.showSelectionPopup.bind(tools);
  tools.showSelectionPopup = (info) => (reviewOn ? reviewPopup(info) : plain(info));
}

// ------------------------------------------------------------------ reviewer identity
function ensureReviewer() {
  if (reviewer()?.name) return Promise.resolve(true);
  return reviewerDialog(true);
}

async function reviewerDialog(first = false) {
  const r = reviewer() || {};
  const osName = await call('userName').catch(() => '');
  const name = el('input', { type: 'text', value: r.name || app.state.settings.author || osName || '', placeholder: 'e.g. Prof. A. Perera' });
  const ini = el('input', { type: 'text', value: r.initials || '', maxlength: '4', placeholder: 'AP', style: 'width:70px' });
  let color = r.color || PALETTE[0];
  const sw = el('div', { class: 'rv-swatches' }, PALETTE.map((c) => {
    const b = el('button', { class: 'rv-sw' + (c === color ? ' on' : ''), style: `background:${c}`, title: c, type: 'button' });
    b.onclick = () => { color = c; sw.querySelectorAll('.rv-sw').forEach((x) => x.classList.toggle('on', x === b)); };
    return b;
  }));
  name.addEventListener('input', () => { if (!ini.dataset.touched) ini.value = initialsOf(name.value); });
  ini.addEventListener('input', () => { ini.dataset.touched = '1'; });
  const body = el('div', {}, [
    el('p', { class: 'muted', text: first ? 'Your name is shown on every comment and change you make, so others can see who reviewed what.' : 'Shown on every comment and change you make from now on.' }),
    field('Name', name), el('div', { class: 'st-row' }, [field('Initials', ini), field('Colour', sw)])
  ]);
  const ok = await dialog({
    title: 'Reviewer', body, ok: 'Save',
    onOk: () => {
      const n = name.value.trim();
      if (!n) { toast('Please type your name.'); return false; }
      app.state.settings.reviewer = { name: n, initials: (ini.value.trim() || initialsOf(n)).toUpperCase(), color };
      app.state.settings.author = n;
      saveSettings();
      return true;
    }
  });
  if (ok && paneOpen) renderPane();
  return !!ok;
}

async function saveSettings() {
  const { saveSettings: save } = await import('../settings.js');
  await save(app.state.settings);
}

// ------------------------------------------------------------------ review mode
async function setReview(on) {
  if (on && !(await ensureReviewer())) return;
  reviewOn = on;
  document.body.classList.toggle('review-mode', on);
  if (on) { togglePane(true); app.ribbon?.showTab('Review'); toast(`Reviewing as ${reviewer().name}. Select text to comment or suggest changes; in Edit mode, typing becomes tracked suggestions.`, 5000); }
  app.ribbon?.sync();
}

function reviewPopup(info) {
  const row = el('div', { class: 'pop-row rv-pop' });
  row.append(popBtn('comment', 'Comment on this text', () => commentOnSelection(info), '', 'Comment'));
  row.append(el('span', { class: 'pop-sep' }));
  row.append(popBtn('strike', 'Suggest deleting this text', () => suggestFromSelection('delete', info), '', 'Delete'));
  row.append(popBtn('text', 'Suggest replacing this text', () => suggestFromSelection('replace', info), '', 'Replace'));
  row.append(popBtn('plus', 'Suggest inserting text after this', () => suggestFromSelection('insert', info), '', 'Insert'));
  row.append(el('span', { class: 'pop-sep' }));
  for (const c of ['#ffd400', '#7ee081']) row.append(swatchBtn(c, 'Highlight', (col) => app.tools.createMarkupFromSelection('highlight', col)));
  row.append(popBtn('copy', 'Copy', () => { navigator.clipboard?.writeText(info.text); hidePopover(); }));
  showPopover(row, info.rect, { place: 'above', kind: 'selection' });
}

function base(page) {
  const r = reviewer();
  const now = Date.now();
  return { id: uid(), page, author: r?.name || '', reviewColor: r?.color, created: now, modified: now };
}

async function newComment() {
  const info = app.tools.selectionInfo();
  if (info) return commentOnSelection(info);
  // no selection: a sticky note where the user clicks next
  toast('Click on the page where the comment belongs.', 3000);
  pickPoint((pv, X, Y) => {
    const a = { ...base(pv.index), type: 'note', color: reviewer().color, rect: [X - 10, Y - 10, X + 10, Y + 10], contents: '' };
    app.store.add(a);
    openPane(); focusItem(a.id, false, true);
  });
}

function commentOnSelection(info) {
  hidePopover();
  const [a] = app.tools.createMarkupFromSelection('highlight', '#ffe680', info);
  if (!a) return;
  app.store.update(a.id, { reviewColor: reviewer().color, author: reviewer().name, created: Date.now(), isComment: true });
  openPane(); focusItem(a.id, false, true);
}

async function suggest(kind) {
  const info = app.tools.selectionInfo();
  if (info) return suggestFromSelection(kind, info);
  if (kind === 'insert') { startCaretTool(); return; }
  toast(kind === 'delete' ? 'Select the text that should be deleted.' : 'Select the text that should be replaced.', 3000);
}

async function suggestFromSelection(kind, info) {
  hidePopover();
  const r = reviewer();
  if (kind === 'insert') {
    let created = null;
    for (const [page, { rects }] of info.byPage) {
      const last = normRect(rects[rects.length - 1]);
      const text = await askText('Insert text', 'Text to insert after the selection', '');
      if (text == null) return;
      created = addCaret(page, last[2], last[1], last[3] - last[1], text);
    }
    window.getSelection()?.removeAllRanges();
    if (created) { openPane(); focusItem(created.id); }
    return;
  }
  let replacement = '';
  if (kind === 'replace') {
    replacement = await askText('Replace text', `Replace “${info.text.slice(0, 80)}” with`, info.text);
    if (replacement == null) return;
  }
  const made = app.tools.createMarkupFromSelection('strikeout', kind === 'replace' ? '#2563eb' : '#dc2626', info);
  for (const a of made) app.store.update(a.id, { review: kind, replacement, reviewColor: r.color, author: r.name, created: Date.now() });
  if (made[0]) { openPane(); focusItem(made[0].id); }
}

function addCaret(page, x, yBase, h, text) {
  const a = { ...base(page), type: 'caret', review: 'insert', color: '#2563eb', rect: [x - h * 0.3, yBase - h * 0.15, x + h * 0.3, yBase + h * 0.45], contents: text };
  app.store.add(a);
  return a;
}

// caret tool: click between two characters to suggest an insertion there
function startCaretTool() {
  toast('Click in the text where something should be inserted.', 3000);
  pickPoint(async (pv, X, Y, e) => {
    let x = X, y = Y, h = 10;
    const pos = document.caretRangeFromPoint?.(e.clientX, e.clientY);
    if (pos && pos.startContainer.nodeType === 3 && pos.startContainer.parentElement.closest('.textLayer')) {
      const r = document.createRange();
      const n = pos.startContainer, o = pos.startOffset;
      r.setStart(n, Math.max(0, o - (o > 0 ? 1 : 0))); r.setEnd(n, Math.min(n.length, o > 0 ? o : 1));
      const b = r.getBoundingClientRect();
      if (b.height) {
        const px = o > 0 ? b.right : b.left;
        const [X1, Y1] = pv.clientToPdf(px, b.bottom);
        const [, Y2] = pv.clientToPdf(px, b.top);
        x = X1; y = Math.min(Y1, Y2) + Math.abs(Y2 - Y1) * 0.15; h = Math.abs(Y2 - Y1) * 0.8;
      }
    }
    const text = await askText('Insert text', 'Text to insert here', '');
    if (text == null || !text) return;
    const a = addCaret(pv.index, x, y, h, text);
    openPane(); focusItem(a.id);
  });
}

function pickPoint(fn) {
  document.body.classList.add('rv-picking');
  const h = (e) => {
    const pv = app.viewer.pageFromEvent(e);
    if (!pv) return;
    e.preventDefault(); e.stopPropagation();
    app.container.removeEventListener('pointerdown', h, true);
    document.body.classList.remove('rv-picking');
    const [X, Y] = pv.clientToPdf(e.clientX, e.clientY);
    fn(pv, X, Y, e);
  };
  app.container.addEventListener('pointerdown', h, true);
}

function askText(title, label, value) {
  const ta = el('textarea', { rows: '3', style: 'width:100%;font:inherit;padding:6px;border:1px solid var(--line);border-radius:6px;background:var(--panel);color:var(--text)' });
  ta.value = value || '';
  return dialog({ title, body: el('div', {}, [field(label, ta)]), ok: 'OK', onOk: () => ta.value });
}

// ------------------------------------------------------------------ track edits typed in Edit mode
// Called by the text editor while reviewing: the difference between old and new text becomes suggestions.
export function trackEdit(pv, block, newText) {
  return Promise.resolve().then(() => {
    const chars = blockChars(block);
    const old = chars.map((c) => c.ch).join('');
    const tokOld = tokenize(old), tokNew = tokenize(newText);
    const ops = diff(tokOld.map((t) => t.s), tokNew.map((t) => t.s));
    const r = reviewer();
    let made = 0;
    // group consecutive deletes/inserts into one change
    const groups = [];
    for (const o of ops) {
      const g = groups[groups.length - 1];
      if (o.op === '=') { groups.push({ eq: true, o }); continue; }
      if (g && !g.eq) { if (o.op === '-') g.del.push(o.a); else g.ins.push(o.b); }
      else groups.push({ eq: false, del: o.op === '-' ? [o.a] : [], ins: o.op === '+' ? [o.b] : [], before: o.a0 });
    }
    for (const g of groups) {
      if (g.eq) continue;
      const delTok = g.del.map((i) => tokOld[i]).filter((t) => t.s.trim());
      const insText = g.ins.map((i) => tokNew[i].s).join('').trim();
      if (delTok.length) {
        const from = delTok[0].start, to = delTok[delTok.length - 1].end;
        const rects = lineRects(chars.slice(from, to).filter((c) => c.g).map((c) => c.g));
        if (!rects.length) continue;
        const a = { ...base(pv.index), type: 'strikeout', color: insText ? '#2563eb' : '#dc2626', opacity: 1, rects, upright: [0, 1], text: old.slice(from, to), review: insText ? 'replace' : 'delete', replacement: insText };
        app.store.add(a); made++;
      } else if (insText) {
        // insertion point: end of the previous kept token
        const prevTok = tokOld[g.before - 1] || tokOld.find((t) => t.s.trim());
        const idx = prevTok ? (g.before > 0 ? prevTok.end - 1 : prevTok.start) : 0;
        const ch = chars.slice(0, idx + 1).reverse().find((c) => c.g) || chars.find((c) => c.g);
        if (!ch) continue;
        const gl = ch.g;
        const h = gl.box[3] - gl.box[1];
        const x = g.before > 0 ? gl.x2 : gl.x;
        addCaret(pv.index, x, gl.y - h * 0.05, h, (g.before > 0 ? ' ' : '') + insText + (g.before > 0 ? '' : ' '));
        made++;
      }
    }
    if (made) { openPane(); toast(`${made} suggested change${made === 1 ? '' : 's'} recorded for ${r.name}.`, 3000); }
    return made;
  });
}
function tokenize(s) {
  const out = [];
  const re = /\s+|[\p{L}\p{M}\p{N}]+|[^\s\p{L}\p{M}\p{N}]/gu;
  for (let m; (m = re.exec(s));) out.push({ s: m[0], start: m.index, end: m.index + m[0].length });
  return out;
}
function diff(a, b) {
  const n = a.length, m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const ops = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { ops.push({ op: '=', a: i, b: j }); i++; j++; }
    else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { ops.push({ op: '+', b: j, a0: i }); j++; }
    else { ops.push({ op: '-', a: i, a0: i }); i++; }
  }
  return ops;
}
function lineRects(glyphs) {
  const lines = [];
  for (const g of glyphs) {
    const L = lines.find((l) => Math.abs(l.y - g.y) < g.size * 0.4);
    if (L) { L.r[0] = Math.min(L.r[0], g.box[0]); L.r[1] = Math.min(L.r[1], g.box[1]); L.r[2] = Math.max(L.r[2], g.box[2]); L.r[3] = Math.max(L.r[3], g.box[3]); }
    else lines.push({ y: g.y, r: g.box.slice() });
  }
  return lines.map((l) => l.r);
}

// ------------------------------------------------------------------ the reviewing pane
function items() {
  return app.store.all().filter((a) => a.review || a.contents || a.isComment || a.replies?.length || a.status || a.type === 'note' || a.type === 'caret')
    .sort((a, b) => a.page - b.page || bbox(b)[3] - bbox(a)[3] || bbox(a)[0] - bbox(b)[0]);
}
const kindOf = (a) => (a.review ? 'change' : 'comment');
function label(a) {
  if (a.review === 'insert') return 'Insert';
  if (a.review === 'delete') return 'Delete';
  if (a.review === 'replace') return 'Replace';
  if (a.type === 'note') return 'Comment';
  if (a.type === 'highlight' && (a.contents || a.isComment)) return 'Comment';
  return (a.area ? 'Area highlight' : TYPE_LABEL[a.type]) || a.type;
}
function statusOf(a) { return a.status?.state && a.status.state !== 'None' ? a.status.state : 'Open'; }
function visible(list) {
  return list.filter((a) => (!filters.author || (a.author || 'Unknown') === filters.author)
    && (!filters.status || statusOf(a) === filters.status)
    && (!filters.kind || kindOf(a) === filters.kind)
    && (!filters.q || [a.contents, a.text, a.replacement, a.author, ...(a.replies || []).map((r) => r.text)].join(' ').toLowerCase().includes(filters.q.toLowerCase())));
}

function togglePane(force) {
  paneOpen = force ?? !paneOpen;
  pane.hidden = !paneOpen;
  if (paneOpen) renderPane();
  app.viewer.layout?.();
}
function openPane() { if (!paneOpen) togglePane(true); }

const fmtDate = (t) => (t ? new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
function avatar(name, color) { return el('span', { class: 'rv-av', style: `background:${color || '#6b7280'}`, text: initialsOf(name || '?') }); }

function renderPane() {
  const all = items();
  const list = visible(all);
  const authors = [...new Set(all.map((a) => a.author || 'Unknown'))];
  const sel = (key, opts) => {
    const s = el('select', { class: 'rv-filter' }, opts.map(([v, t]) => el('option', { value: v, text: t })));
    s.value = filters[key];
    s.onchange = () => { filters[key] = s.value; renderPane(); };
    return s;
  };
  const search = el('input', { type: 'search', class: 'rv-search', placeholder: 'Search comments', value: filters.q });
  search.addEventListener('input', () => { filters.q = search.value; clearTimeout(search._t); search._t = setTimeout(() => { renderPane(); pane.querySelector('.rv-search')?.focus(); }, 250); });
  search.addEventListener('keydown', (e) => e.stopPropagation());
  const counts = { change: all.filter((a) => a.review).length, open: all.filter((a) => statusOf(a) === 'Open').length };
  const r = reviewer();
  const head = el('div', { class: 'rv-head' }, [
    el('div', { class: 'rv-title' }, [el('b', { text: 'Reviewing pane' }), el('span', { class: 'muted', text: ` ${all.length} item${all.length === 1 ? '' : 's'} · ${counts.change} change${counts.change === 1 ? '' : 's'} · ${counts.open} open` }),
      el('button', { class: 'tb small rv-x', title: 'Close', text: '×', onclick: () => togglePane(false) })]),
    el('div', { class: 'rv-me' }, [avatar(r?.name, r?.color), el('span', { text: r ? `Reviewing as ${r.name}` : 'No reviewer name yet' }), el('button', { class: 'btn small', text: r ? 'Change' : 'Set name', onclick: () => reviewerDialog() })]),
    el('div', { class: 'rv-filters' }, [
      sel('author', [['', 'All reviewers'], ...authors.map((a) => [a, a])]),
      sel('status', [['', 'Any status'], ['Open', 'Open'], ['Accepted', 'Accepted'], ['Rejected', 'Rejected'], ['Completed', 'Completed'], ['Cancelled', 'Cancelled']]),
      sel('kind', [['', 'Comments and changes'], ['comment', 'Comments only'], ['change', 'Changes only']])
    ]),
    search,
    el('div', { class: 'rv-nav' }, [
      el('button', { class: 'btn small', text: '◀ Previous', onclick: () => step(-1) }),
      el('button', { class: 'btn small', text: 'Next ▶', onclick: () => step(1) }),
      el('span', { style: 'flex:1' }),
      el('button', { class: 'btn small', text: 'Summary…', onclick: () => exportSummaryPdf() })
    ])
  ]);
  const body = el('div', { class: 'rv-list' });
  if (!list.length) body.append(el('div', { class: 'empty', text: all.length ? 'Nothing matches the filters.' : 'No comments or changes yet. Select text and choose Comment, Delete, Replace or Insert — or turn on Start reviewing and type into the text in Edit mode.' }));
  let lastPage = -1;
  for (const a of list) {
    if (a.page !== lastPage) { body.append(el('div', { class: 'rv-page', text: 'Page ' + (a.page + 1) })); lastPage = a.page; }
    body.append(card(a));
  }
  pane.replaceChildren(head, body);
  if (currentId) highlightCard(currentId);
}

function card(a) {
  const st = statusOf(a);
  const c = el('div', { class: 'rv-card' + (a.applied ? ' applied' : ''), 'data-id': a.id });
  c.style.borderLeftColor = a.reviewColor || '#9ca3af';
  const what = [];
  if (a.review === 'delete') what.push(el('div', { class: 'rv-change' }, [el('span', { text: 'Delete ' }), el('del', { text: a.text || '' })]));
  else if (a.review === 'replace') what.push(el('div', { class: 'rv-change' }, [el('span', { text: 'Replace ' }), el('del', { text: a.text || '' }), el('span', { text: ' with ' }), el('ins', { text: a.replacement || '' })]));
  else if (a.review === 'insert') what.push(el('div', { class: 'rv-change' }, [el('span', { text: 'Insert ' }), el('ins', { text: a.contents || '' })]));
  else if (a.text) what.push(el('div', { class: 'rv-quote', text: '“' + a.text.slice(0, 300) + (a.text.length > 300 ? '…' : '') + '”' }));
  const commentText = a.review === 'insert' ? a.note || '' : a.contents || '';
  const comment = el('div', { class: 'rv-comment', text: commentText || '', title: 'Click to edit' });
  if (!commentText) comment.classList.add('empty');
  comment.dataset.ph = a.review ? 'Add a reason (optional)…' : 'Write a comment…';
  comment.addEventListener('click', (e) => { e.stopPropagation(); editComment(a, comment); });
  const statusSel = el('select', { class: 'rv-status s-' + st.toLowerCase(), title: 'Status' }, [['None', 'Open'], ...STATES.filter((s) => s !== 'None').map((s) => [s, s])].map(([v, t]) => el('option', { value: v, text: t })));
  statusSel.value = a.status?.state || 'None';
  statusSel.addEventListener('click', (e) => e.stopPropagation());
  statusSel.onchange = () => setStatus(a.id, statusSel.value);
  const replies = el('div', { class: 'rv-replies' }, (a.replies || []).map((r) => el('div', { class: 'rv-reply' }, [
    el('div', { class: 'rv-meta' }, [avatar(r.author, colorFor(r.author)), el('b', { text: r.author || 'Unknown' }), el('span', { class: 'muted', text: ' · ' + fmtDate(r.date) })]),
    el('div', { text: r.text })
  ])));
  const replyBox = el('textarea', { class: 'rv-replybox', rows: '1', placeholder: 'Reply…' });
  replyBox.addEventListener('click', (e) => e.stopPropagation());
  replyBox.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addReply(a.id, replyBox.value); }
  });
  const acts = el('div', { class: 'rv-acts' }, [
    a.review ? el('button', { class: 'btn small', title: 'Accept this change', text: '✓ Accept', onclick: (e) => { e.stopPropagation(); setStatus(a.id, 'Accepted'); } }) : null,
    a.review ? el('button', { class: 'btn small', title: 'Reject this change', text: '✗ Reject', onclick: (e) => { e.stopPropagation(); setStatus(a.id, 'Rejected'); } }) : null,
    a.review && !a.applied && statusOf(a) !== 'Rejected' ? el('button', { class: 'btn small', title: 'Accept and change the text of the PDF now', text: 'Accept & apply', onclick: (e) => { e.stopPropagation(); setStatus(a.id, 'Accepted'); applyAccepted([a.id]); } }) : null,
    !a.review ? el('button', { class: 'btn small', text: 'Resolve', title: 'Mark as completed', onclick: (e) => { e.stopPropagation(); setStatus(a.id, 'Completed'); } }) : null,
    el('span', { style: 'flex:1' }),
    statusSel,
    el('button', { class: 'tb small', title: 'Delete', text: '🗑', onclick: (e) => { e.stopPropagation(); app.store.remove(a.id); } })
  ].filter(Boolean));
  const statusLine = a.status && a.status.state !== 'None' ? el('div', { class: 'rv-statusline' }, [el('span', { class: 'rv-chip s-' + a.status.state.toLowerCase(), text: a.status.state }), el('span', { class: 'muted', text: ` by ${a.status.author || 'Unknown'} · ${fmtDate(a.status.date)}` + (a.applied ? ' · applied to the text' : '') })]) : null;
  c.append(
    el('div', { class: 'rv-meta' }, [avatar(a.author, a.reviewColor), el('b', { text: a.author || 'Unknown' }), el('span', { class: 'rv-kind', text: label(a) }), el('span', { class: 'muted rv-date', text: fmtDate(a.modified || a.created) })]),
    ...[...what, comment, statusLine, replies, replyBox, acts].filter(Boolean)
  );
  c.addEventListener('click', () => focusItem(a.id, true));
  return c;
}
function colorFor(name) {
  if (name && name === reviewer()?.name) return reviewer().color;
  const a = app.store.all().find((x) => x.author === name && x.reviewColor);
  return a?.reviewColor || '#6b7280';
}

function editComment(a, node) {
  if (node.isContentEditable) return;
  const field = a.review === 'insert' ? 'note' : 'contents';
  node.contentEditable = 'plaintext-only';
  node.classList.remove('empty');
  node.focus();
  const done = () => {
    node.contentEditable = 'false';
    const v = node.textContent.trim();
    if (v !== (a[field] || '')) app.store.update(a.id, { [field]: v });
  };
  node.addEventListener('blur', done, { once: true });
  node.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); node.blur(); } if (e.key === 'Escape') { node.textContent = a[field] || ''; node.blur(); } });
}

async function addReply(id, text) {
  text = String(text || '').trim();
  if (!text) return;
  if (!(await ensureReviewer())) return;
  const a = app.store.get(id);
  if (!a) return;
  const replies = [...(a.replies || []), { id: uid(), author: reviewer().name, text, date: Date.now() }];
  app.store.update(id, { replies });
  setTimeout(() => focusItem(id, false), 30);
}

async function setStatus(id, state) {
  if (!(await ensureReviewer())) return;
  const a = app.store.get(id);
  if (!a) return;
  const entry = { state, author: reviewer().name, date: Date.now() };
  app.store.update(id, { status: entry, statusHistory: [...(a.statusHistory || []), entry] });
}
function setStatusCurrent(state) {
  const id = app.tools.selectedId || currentId;
  if (!id || !app.store.get(id)) { toast('Select a comment or change first (Next / Previous).'); return; }
  setStatus(id, state);
}
async function setStatusAll(state) {
  if (!(await ensureReviewer())) return;
  const list = visible(items()).filter((a) => a.review && statusOf(a) === 'Open');
  if (!list.length) { toast('There are no open changes.'); return; }
  const entry = { state, author: reviewer().name, date: Date.now() };
  app.store.pushCustom?.({
    redo: () => { for (const a of list) { const x = app.store.items.get(a.id); if (x) { x.status = entry; x.statusHistory = [...(a.statusHistory || []), entry]; } } app.renderAllAnnotations(); },
    undo: () => { for (const a of list) { const x = app.store.items.get(a.id); if (x) { x.status = a.status; x.statusHistory = a.statusHistory; } } app.renderAllAnnotations(); }
  });
  if (paneOpen) renderPane();
  toast(`${state} ${list.length} change${list.length === 1 ? '' : 's'}.`);
}

function step(dir) {
  const list = visible(items());
  if (!list.length) { toast('No comments or changes.'); return; }
  openPane();
  let k = list.findIndex((a) => a.id === (app.tools.selectedId || currentId));
  k = k < 0 ? (dir > 0 ? 0 : list.length - 1) : (k + dir + list.length) % list.length;
  focusItem(list[k].id, true);
}

function focusItem(id, scroll = true, edit = false) {
  const a = app.store.get(id);
  if (!a) return;
  currentId = id;
  if (scroll) {
    const b = bbox(a);
    app.viewer.scrollToPoint(a.page, b[0], b[3], { center: true });
  }
  setTimeout(() => app.tools.select(id), 60);
  if (paneOpen) {
    highlightCard(id);
    const c = pane.querySelector(`.rv-card[data-id="${CSS.escape(id)}"]`);
    if (edit && c) setTimeout(() => editComment(a, c.querySelector('.rv-comment')), 80);
  }
}
function highlightCard(id) {
  pane.querySelectorAll('.rv-card.cur').forEach((x) => x.classList.remove('cur'));
  const c = id && pane.querySelector(`.rv-card[data-id="${CSS.escape(id)}"]`);
  if (c) { c.classList.add('cur'); c.scrollIntoView({ block: 'nearest' }); }
}

// ------------------------------------------------------------------ apply accepted changes
async function applyAccepted(ids = null) {
  const list = items().filter((a) => a.review && !a.applied && (ids ? ids.includes(a.id) : statusOf(a) === 'Accepted'));
  if (!list.length) { toast('There are no accepted changes waiting to be applied.'); return; }
  const byPage = new Map();
  for (const a of list) { if (!byPage.has(a.page)) byPage.set(a.page, []); byPage.get(a.page).push(a); }
  const doneIds = [];
  const res = await applyEdit('Applying accepted changes', async (bytes) => {
    let b = bytes;
    for (const [page, as] of byPage) {
      const changes = as.map((a) => (a.review === 'insert'
        ? { kind: 'insert', point: [(a.rect[0] + a.rect[2]) / 2, a.rect[1] + (a.rect[3] - a.rect[1]) * 0.3], text: a.contents || '' }
        : { kind: a.review, rects: a.rects, text: a.replacement || '' }));
      const r = await E.applyTextChanges(b, page, changes, { findFont });
      b = r.bytes;
      r.applied.forEach((k) => doneIds.push(as[k].id));
    }
    return { bytes: b };
  });
  if (!res) return;
  // the marks no longer match the new text: they stay in the list as applied (and hidden on the page)
  for (const id of doneIds) {
    const a = app.store.items.get(id);
    if (a) { a.applied = true; if (!a.status || a.status.state !== 'Accepted') { const entry = { state: 'Accepted', author: reviewer()?.name || '', date: Date.now() }; a.status = entry; a.statusHistory = [...(a.statusHistory || []), entry]; } }
  }
  app.renderAllAnnotations();
  if (paneOpen) renderPane();
  const missed = list.length - doneIds.length;
  toast(`Applied ${doneIds.length} change${doneIds.length === 1 ? '' : 's'} to the text${missed ? ` (${missed} could not be placed)` : ''}.`, 4000);
}

// ------------------------------------------------------------------ summary
function summaryRows() {
  return items().map((a) => ({
    page: a.page + 1, type: label(a), author: a.author || 'Unknown', date: fmtDate(a.modified || a.created), status: statusOf(a) + (a.applied ? ' (applied)' : ''),
    text: a.text || '', change: a.review === 'replace' ? `→ ${a.replacement || ''}` : a.review === 'insert' ? `+ ${a.contents || ''}` : '',
    comment: (a.review === 'insert' ? a.note : a.contents) || '', replies: (a.replies || []).map((r) => `${r.author}: ${r.text}`)
  }));
}

async function exportCsv() {
  const rows = summaryRows();
  const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const lines = [['Page', 'Type', 'Reviewer', 'Date', 'Status', 'Text', 'Change', 'Comment', 'Replies'].map(q).join(',')];
  for (const r of rows) lines.push([r.page, r.type, r.author, r.date, r.status, r.text, r.change, r.comment, r.replies.join(' | ')].map(q).join(','));
  const bytes = new TextEncoder().encode('﻿' + lines.join('\r\n'));
  const name = app.docTitle().replace(/\.pdf$/i, '') + ' - review.csv';
  const p = await call('saveFile', name, bytes, 'csv');
  if (p) toast('Saved ' + p);
}

async function exportSummaryPdf() {
  if (!summaryRows().length) { toast('There are no comments or changes to summarise.'); return; }
  const bytes = await summaryPdfBytes();
  const name = app.docTitle().replace(/\.pdf$/i, '') + ' - review summary.pdf';
  const p = await call('saveFile', name, bytes, 'pdf');
  if (p) { toast('Saved ' + p, 4000); call('openPath', p); }
}

export async function summaryPdfBytes() {
  const rows = summaryRows();
  const { PDFDocument, rgb } = PDFLib;
  const doc = await PDFDocument.create();
  const fonts = new FontSet(doc, findFont);
  const reg = { family: 'Arial', baseFont: 'Arial', serif: false, mono: false, bold: false, italic: false };
  const W = 595, H = 842, M = 50;
  let page = doc.addPage([W, H]);
  let y = H - M;
  const write = async (text, size, { bold = false, color = [0.1, 0.1, 0.12], indent = 0, gap = 2 } = {}) => {
    const style = { ...reg, bold };
    const words = String(text).split(/(\s+)/);
    let line = [];
    let lw = 0;
    const maxW = W - 2 * M - indent;
    const flush = async () => {
      if (y < M + size) { page = doc.addPage([W, H]); y = H - M; }
      let x = M + indent;
      for (const w of line) { for (const s of await fonts.segments(w, style)) { if (s.text) page.drawText(s.text, { x, y, size, font: s.font, color: rgb(...color) }); x += s.font.widthOfTextAtSize(s.text, size); } }
      y -= size * 1.3;
      line = []; lw = 0;
    };
    for (const w of words) {
      if (!w) continue;
      let ww = 0;
      for (const s of await fonts.segments(w, style)) ww += s.font.widthOfTextAtSize(s.text, size);
      if (lw + ww > maxW && line.length) { await flush(); if (/^\s+$/.test(w)) continue; }
      line.push(w); lw += ww;
    }
    if (line.length) await flush();
    y -= gap;
  };
  const authors = {};
  for (const r of rows) authors[r.author] = (authors[r.author] || 0) + 1;
  await write('Review summary', 20, { bold: true });
  await write(app.docTitle(), 12, { color: [0.3, 0.3, 0.35] });
  await write(`Generated ${new Date().toLocaleString()} with Ferna PDF Studio · ${rows.length} item${rows.length === 1 ? '' : 's'}`, 9, { color: [0.4, 0.4, 0.45], gap: 8 });
  await write('Reviewers: ' + Object.entries(authors).map(([a, n]) => `${a} (${n})`).join(', '), 10, { gap: 4 });
  const byStatus = {};
  for (const r of rows) byStatus[r.status] = (byStatus[r.status] || 0) + 1;
  await write('Status: ' + Object.entries(byStatus).map(([a, n]) => `${a} ${n}`).join(' · '), 10, { gap: 12 });
  let lastPage = 0;
  for (const r of rows) {
    if (r.page !== lastPage) { y -= 4; await write('Page ' + r.page, 13, { bold: true, color: [0.12, 0.3, 0.6], gap: 4 }); lastPage = r.page; }
    await write(`${r.type} — ${r.author} — ${r.date} — ${r.status}`, 9.5, { bold: true, color: [0.25, 0.25, 0.3] });
    if (r.text) await write('“' + r.text + '”', 9.5, { indent: 12, color: [0.35, 0.35, 0.4] });
    if (r.change) await write(r.change, 10, { indent: 12, color: [0.1, 0.35, 0.75] });
    if (r.comment) await write(r.comment, 10, { indent: 12 });
    for (const rep of r.replies) await write('↳ ' + rep, 9.5, { indent: 24, color: [0.3, 0.3, 0.35] });
    y -= 6;
  }
  doc.setTitle('Review summary – ' + app.docTitle());
  doc.setProducer('Ferna PDF Studio');
  return doc.save();
}
