// Showing and hiding the bars: menu bar, tab bar, quick access toolbar, ribbon tabs, ribbon (pinned or dropping
// down). The choice is shared by every window and tab, and kept between sessions.
import { el } from '../util.js';
import { app, command, call } from './index.js';

let ui = { menuBar: true, tabBar: true, quickBar: true, ribbonTabs: true, ribbonPinned: true };
let pill = null;

export async function init() {
  try { ui = { ...ui, ...(await call('uiPrefs')) }; } catch { /* ignore */ }
  command('uiPrefs', (arg) => { if (arg) { ui = { ...ui, ...arg }; apply(); } });
  command('toggleBars', () => call('toggleAllBars'));
  command('showBars', () => call('toggleAllBars', true));
  command('toggleRibbonPin', () => set({ ribbonPinned: !ui.ribbonPinned }));
  command('barsMenu', (pos) => call('barsMenu', pos?.x ?? 40, pos?.y ?? 40));
  for (const k of ['menuBar', 'tabBar', 'quickBar', 'ribbonTabs']) command('toggle:' + k, () => set({ [k]: !ui[k] }));
  // the reveal button when everything is hidden: move the pointer to the top edge of the window
  pill = el('button', { id: 'barsPill', title: 'Show the toolbars again (Ctrl+Shift+F)', text: 'Show toolbars', onclick: () => call('toggleAllBars', true) });
  document.body.append(pill);
  let t = null;
  document.addEventListener('pointermove', (e) => {
    if (!allHidden()) return;
    if (e.clientY < 8) { pill.classList.add('show'); clearTimeout(t); t = setTimeout(() => { if (!pill.matches(':hover')) pill.classList.remove('show'); }, 2500); }
  });
  pill.addEventListener('mouseleave', () => { clearTimeout(t); t = setTimeout(() => pill.classList.remove('show'), 800); });
}

export function afterRibbon() { apply(); }

function set(change) { ui = { ...ui, ...change }; apply(); return call('setUiPrefs', change); }
const BROWSER = !!window.__studioHost?.browser; // Ferna Sundaree: the browser has its own tab bar
const allHidden = () => !ui.quickBar && !ui.ribbonTabs && (BROWSER || !ui.tabBar);

function apply() {
  document.body.classList.toggle('no-quickbar', !ui.quickBar);
  document.body.classList.toggle('no-ribbon', !ui.ribbonTabs);
  app.ribbon?.setPinned(ui.ribbonPinned);
  if (pill) { pill.hidden = !allHidden(); if (!allHidden()) pill.classList.remove('show'); }
  app.viewer?.layout?.();
}

// items for the page right-click menu
export function menuItems() {
  const any = BROWSER ? ui.quickBar || ui.ribbonTabs : ui.menuBar || ui.tabBar || ui.quickBar || ui.ribbonTabs;
  const mark = (on) => (on ? '✓  ' : '      ');
  return [
    '-',
    { title: 'Toolbars' },
    { icon: 'menu', label: any ? 'Hide all toolbars' : 'Show all toolbars', kb: 'Ctrl+Shift+F', action: () => call('toggleAllBars') },
    { icon: 'merge', label: 'All open tabs…', kb: 'Ctrl+Shift+A', action: () => window.__studio.run('allTabs') },
    ...(BROWSER ? [] : [
      { label: mark(ui.menuBar) + 'Menu bar', action: () => set({ menuBar: !ui.menuBar }) },
      { label: mark(ui.tabBar) + 'Tab bar', action: () => set({ tabBar: !ui.tabBar }) }]),
    { label: mark(ui.quickBar) + 'Quick access toolbar', action: () => set({ quickBar: !ui.quickBar }) },
    { label: mark(ui.ribbonTabs) + 'Ribbon tabs', action: () => set({ ribbonTabs: !ui.ribbonTabs }) },
    { label: mark(ui.ribbonPinned) + 'Keep the ribbon open', kb: 'Ctrl+F1', action: () => set({ ribbonPinned: !ui.ribbonPinned }) }
  ];
}
export function uiState() { return ui; }
