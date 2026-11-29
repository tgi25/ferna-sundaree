'use strict';
// 0.9.5: Ferna PDF Studio 1.3.0 in the built-in reader — its menus for PDF tabs and the Explorer
// icon for PDF files.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

test('PDF Studio menus: every Studio menu, commands sent to the PDF tab, browser actions for tabs', () => {
  const { template } = require('../../src/main/pdfmenu');
  const sent = []; const ran = [];
  const win = { ctx: { pdfCommand: (tab, cmd) => sent.push(cmd) }, run: c => ran.push(c), closeTab: () => ran.push('closeTab') };
  const t = template(win, { id: 1 }, { recent: ['/docs/a.pdf'], clearRecent() {}, openFiles() {}, manual() {}, toolbars: () => [] });
  assert.deepStrictEqual(t.map(m => m.label.replace(/&/g, '')), ['File', 'Edit', 'View', 'Comment', 'Review', 'Pages', 'Tools', 'Help']);
  const all = t.flatMap(m => m.submenu).flatMap(i => (i.submenu && Array.isArray(i.submenu) ? i.submenu : [i]));
  const click = label => all.find(i => (i.label || '').replace(/&/g, '') === label).click();
  click('Start reviewing'); click('Edit text and images'); click('Organise pages'); click('Apply redactions…'); click('Highlight');
  assert.deepStrictEqual(sent, ['reviewMode', 'editMode', 'organise', 'applyRedactions', 'tool:highlight']);
  click('All open tabs…'); click('Full screen'); click('Switch to the last tab used'); click('Close tab');
  assert.deepStrictEqual(ran, ['tabsAtPointer', 'fullscreen', 'recentTab', 'closeTab']);
  assert.ok(!all.some(i => /^E?xit$|default PDF app/i.test((i.label || '').replace(/&/g, ''))), 'no app-only items (Exit, default app)');
  assert.ok(all.every(i => i.registerAccelerator === undefined || i.registerAccelerator === false), 'keys are labels only');
});

test('PDF file icon: 16–256 px in build/pdf-file.ico, packaged and registered for .pdf', () => {
  const ico = fs.readFileSync(path.join(__dirname, '../../build/pdf-file.ico'));
  assert.strictEqual(ico.readUInt16LE(2), 1, 'an icon file');
  const n = ico.readUInt16LE(4);
  const sizes = Array.from({ length: n }, (_, i) => ico[6 + i * 16] || 256).sort((a, b) => a - b);
  assert.deepStrictEqual(sizes, [16, 24, 32, 48, 64, 128, 256]);
  const pkg = require('../../package.json');
  assert.ok(pkg.build.win.extraResources.some(r => r.from === 'build/pdf-file.ico'));
  assert.match(fs.readFileSync(path.join(__dirname, '../../tools/make-msi.js'), 'utf8'), /FernaSundareePDF\\\\DefaultIcon', null, '\[INSTALLDIR\]resources\\\\pdf-file\.ico,0'/);
});
