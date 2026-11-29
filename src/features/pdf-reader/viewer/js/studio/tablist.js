// "All open tabs" (Ctrl+Shift+A): a searchable list of every open document in every window — useful when the
// tab bar is hidden. Arrow keys or the mouse choose, Enter switches, Delete closes a tab, Esc cancels.
import { el } from '../util.js';
import { command, call } from './index.js';

let box = null;

export function init() {
  // In Ferna Sundaree the browser's own tabs list (Ferna Tabs) shows every tab, PDFs and web pages.
  if (window.__studioHost?.browser) { command('allTabs', () => call('shellKey', 'allTabs')); return; }
  command('allTabs', () => (box ? close() : open()));
}

function close() { box?.remove(); box = null; }

async function open() {
  const { tabs, windows } = await call('listTabs');
  let sel = Math.max(0, tabs.findIndex((t) => t.current));
  const input = el('input', { type: 'search', class: 'tl-search', placeholder: `Search ${tabs.length} open tab${tabs.length === 1 ? '' : 's'}…`, 'aria-label': 'Search open tabs' });
  const list = el('div', { class: 'tl-list', role: 'listbox' });
  const back = el('div', { class: 'tl-back' });
  const panel = el('div', { class: 'tl-panel', role: 'dialog', 'aria-label': 'All open tabs' }, [
    el('div', { class: 'tl-head' }, [el('b', { text: 'Open tabs' }), el('span', { class: 'muted small', text: 'Ctrl+Shift+A · ↑↓ choose · Enter open · Delete close · Esc cancel' })]),
    input, list
  ]);
  back.append(panel);
  document.body.append(back);
  box = back;
  let shown = tabs;
  const render = () => {
    const q = input.value.trim().toLowerCase();
    shown = tabs.filter((t) => !q || (t.title + ' ' + t.path).toLowerCase().includes(q));
    if (sel >= shown.length) sel = shown.length - 1;
    if (sel < 0) sel = 0;
    list.textContent = '';
    if (!shown.length) { list.append(el('div', { class: 'tl-empty muted', text: 'No open tab matches.' })); return; }
    shown.forEach((t, k) => {
      const folder = t.path ? t.path.replace(/[\\/][^\\/]*$/, '') : 'Not saved yet';
      const row = el('div', { class: 'tl-row' + (k === sel ? ' sel' : '') + (t.current ? ' cur' : ''), role: 'option', 'aria-selected': String(k === sel), title: t.path || t.title }, [
        el('span', { class: 'tl-num', text: String(k + 1) }),
        el('span', { class: 'tl-text' }, [el('span', { class: 'tl-title', text: t.title }), el('span', { class: 'tl-path', text: folder + (windows > 1 ? ` · window ${t.window}` : '') })]),
        t.dirty ? el('span', { class: 'tl-dirty', title: 'Unsaved changes' }) : null,
        t.current ? el('span', { class: 'tl-badge', text: 'this tab' }) : null,
        el('button', { class: 'tl-x', title: 'Close this tab', text: '×', onclick: (e) => { e.stopPropagation(); closeTab(t); } })
      ].filter(Boolean));
      row.addEventListener('mousemove', () => { if (sel !== k) { sel = k; mark(); } });
      row.addEventListener('click', () => choose(t));
      list.append(row);
    });
  };
  const mark = () => [...list.children].forEach((r, k) => { r.classList.toggle('sel', k === sel); r.setAttribute('aria-selected', String(k === sel)); if (k === sel) r.scrollIntoView({ block: 'nearest' }); });
  const choose = (t) => { close(); if (t && !t.current) call('switchTab', t.id); };
  const closeTab = async (t) => {
    await call('closeTabById', t.id);
    if (t.current) return;              // this tab is gone with its page
    const i = tabs.indexOf(t);
    if (i >= 0) tabs.splice(i, 1);
    render();
  };
  input.addEventListener('input', () => { sel = 0; render(); });
  back.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) { e.preventDefault(); sel = (sel + 1) % Math.max(1, shown.length); mark(); }
    else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) { e.preventDefault(); sel = (sel - 1 + shown.length) % Math.max(1, shown.length); mark(); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(shown[sel]); }
    else if (e.key === 'Delete' && shown[sel] && !input.value) { e.preventDefault(); closeTab(shown[sel]); }
    else if ((e.ctrlKey || e.metaKey) && e.shiftKey && /^Key[AL]$/.test(e.code)) { e.preventDefault(); close(); }
    else if (/^[1-9]$/.test(e.key) && e.altKey) { e.preventDefault(); choose(shown[+e.key - 1]); }
  });
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  render();
  input.focus();
}
