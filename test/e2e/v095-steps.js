'use strict';
// End-to-end steps for 0.9.5: Ferna PDF Studio 1.3.0's features in the built-in PDF reader —
// the ribbon, editing text in place, reviewing, saving over the file, unsaved-changes questions,
// the Studio menus and toolbars in a browser tab, Sinhala word selection, new documents in tabs.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

module.exports = async function v095({ step, assert, main, page, H, shot, profile, app }) {
  const pdfPage = async needle => H.until(() => app.windows().find(p => p.url().startsWith('ferna://pdf/') && p.url().includes(needle)), 10000, `PDF tab ${needle}`);
  const waitDoc = pv => H.until(() => pv.evaluate(() => !!(window.fernaPdf && window.fernaPdf.state.doc && document.querySelector('.page canvas'))), 20000, 'document shown');
  const pageText = pv => pv.evaluate(async () => { const pg = await window.fernaPdf.state.doc.getPage(1); const tc = await pg.getTextContent(); return tc.items.map(i => i.str).join(' '); });
  const copyFixture = name => { const p = path.join(profile, name); fs.copyFileSync(path.join(H.FIX, name), p); H.own(p); return p; };
  const openLocal = p => main((_, u) => { const w = global.__ferna.windows[0]; w.switchWorkspace(null); w.newTab(u); }, require('url').pathToFileURL(p).toString());
  const tabOf = needle => main((_, n) => { const t = global.__ferna.windows[0].tabs.find(x => decodeURIComponent(x.url || '').includes(n)); return t ? { id: t.id, title: t.title, dirty: !!t.pdfDirty } : null; }, needle);
  const stripTitle = needle => main((_, n) => { const w = global.__ferna.windows[0]; const s = w.state(); const t = s.tabs.find(x => decodeURIComponent(x.url || '').includes(n)); return t ? t.title : null; }, needle);
  const wordRect = (pv, word) => pv.evaluate(w => {
    for (const s of document.querySelectorAll('.textLayer span')) {
      const t = s.firstChild; if (!t || t.nodeType !== 3) continue;
      const i = t.textContent.indexOf(w); if (i < 0) continue;
      const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + w.length);
      const b = r.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom];
    }
    return null;
  }, word);
  const selectWord = async (pv, word) => {
    const r = await H.until(() => wordRect(pv, word), 5000, `word ${word}`);
    const y = (r[1] + r[3]) / 2;
    await pv.mouse.move(r[0] + 1, y); await pv.mouse.down(); await pv.mouse.move(r[2] - 1, y, { steps: 6 }); await pv.mouse.up();
    await H.sleep(300);
  };
  const errorsOf = pv => { const list = []; pv.on('pageerror', e => list.push(String(e))); pv.on('console', m => { if (m.type() === 'error' && !/favicon|ERR_FILE_NOT_FOUND/.test(m.text())) list.push(m.text()); }); return list; };
  let enFile, en, enErrors;

  await step('0.9.5 PDF Studio in the reader: ribbon, Studio commands, no errors; the reader knows it is in the browser', async () => {
    enFile = copyFixture('studio-en.pdf');
    await openLocal(enFile);
    en = await pdfPage('studio-en.pdf');
    enErrors = errorsOf(en);
    await waitDoc(en);
    const r = await en.evaluate(() => ({
      studio: document.documentElement.classList.contains('studio'), browser: !!(window.__studioHost && window.__studioHost.browser),
      ribbon: [...document.querySelectorAll('#ribbon .rb-tab')].map(b => b.textContent), sundareeIpc: typeof window.ferna.cmd,
    }));
    assert(r.studio && r.browser && r.sundareeIpc === 'function', JSON.stringify(r));
    for (const t of ['Home', 'Comment', 'Edit', 'Review', 'Pages', 'Forms & Sign', 'Protect']) assert(r.ribbon.includes(t), `ribbon tab ${t}: ${r.ribbon}`);
    const font = await en.evaluate(() => window.__studioHost.call('findFont', { family: 'Noto Serif Sinhala' }));
    assert(font && /NotoSerifSinhala/i.test(JSON.stringify(font)), `installed font found: ${JSON.stringify(font).slice(0, 200)}`);
    const refused = await en.evaluate(() => window.__studioHost.call('listTabs').then(() => 'ran', e => String(e.message)));
    assert(/Not available/.test(refused), `only the browser's own host commands: ${refused}`);
    await shot('v095-01-studio-ribbon');
  });

  await step('0.9.5 edit text in place (Ctrl+E), the tab shows it is unsaved, Ctrl+S saves over the file', async () => {
    await en.bringToFront();
    await en.keyboard.press('Control+e');
    await H.until(() => en.evaluate(() => document.querySelectorAll('.ed-block').length > 1), 8000, 'edit blocks');
    const blocks = await en.$$('.ed-block');
    let opened = false;
    for (const b of blocks) {
      await b.click(); await H.sleep(400);
      if (await en.evaluate(() => /clarity/.test(document.querySelector('.ed-text')?.textContent || ''))) { opened = true; break; }
      await en.keyboard.press('Escape'); await H.sleep(200);
    }
    assert(opened, 'paragraph with "clarity" opened for editing');
    await en.evaluate(() => {
      const ed = document.querySelector('.ed-text');
      const w = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
      for (let t; (t = w.nextNode());) { const i = t.textContent.indexOf('clarity'); if (i >= 0) { const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 7); const s = getSelection(); s.removeAllRanges(); s.addRange(r); break; } }
    });
    await en.keyboard.type('accuracy');
    await en.click('.ed-tbar .btn.primary');
    await H.until(async () => /accuracy/.test(await pageText(en)), 10000, 'text rewritten in the page');
    assert(!/clarity/.test(await pageText(en)), 'old word gone');
    await H.until(async () => (await tabOf('studio-en.pdf')).dirty, 4000, 'browser knows it is unsaved');
    assert(/^• /.test(await stripTitle('studio-en.pdf')), `dot in the tab: ${await stripTitle('studio-en.pdf')}`);
    await en.keyboard.press('Escape');
    await shot('v095-02-edited');
    // Ctrl+S is the document's (not "save page as")
    await en.keyboard.press('Control+s');
    await H.until(async () => !(await tabOf('studio-en.pdf')).dirty, 10000, 'saved');
    const txt = execFileSync('pdftotext', [enFile, '-']).toString();
    assert(/with accuracy, so that/.test(txt) && !/clarity/.test(txt), `file on disk rewritten: ${txt.slice(0, 160)}`);
    assert(!/^• /.test(await stripTitle('studio-en.pdf')), 'dot gone after saving');
  });

  await step('0.9.5 review: reviewer name, a comment and a suggested deletion; saved in the PDF; read back after reopening', async () => {
    await en.evaluate(() => { window.fernaPdf.state.settings.reviewer = { name: 'Prof. TGI Fernando', initials: 'TF', color: '#16a34a' }; });
    await en.keyboard.press('Control+Shift+E');
    await H.until(() => en.evaluate(() => document.body.classList.contains('review-mode') && !document.querySelector('#reviewPane').hidden), 4000, 'review mode');
    await selectWord(en, 'recall');
    await en.click('.rv-pop .pop-btn:has-text("Comment")');
    await H.sleep(400);
    await en.keyboard.type('Give one example question here.');
    await en.keyboard.press('Enter');
    await selectWord(en, 'eight');
    await en.click('.rv-pop .pop-btn:has-text("Delete")');
    await H.until(() => en.evaluate(() => document.querySelectorAll('.rv-card').length >= 2), 4000, 'two review cards');
    const cards = await en.$$eval('.rv-card', c => c.map(x => x.textContent));
    assert(cards.some(c => /Prof\. TGI Fernando/.test(c) && /example question/.test(c)), `comment card with the reviewer: ${cards.join(' | ').slice(0, 300)}`);
    await en.keyboard.press('Control+s');
    await H.until(async () => !(await tabOf('studio-en.pdf')).dirty, 10000, 'review saved');
    // Reopen in a new tab: the review is read back from the file
    const old = en;
    await main(() => { const w = global.__ferna.windows[0]; const t = w.tabs.find(x => /studio-en\.pdf/.test(decodeURIComponent(x.url))); w.closeTab(t); });
    await H.until(() => old.isClosed() || !app.windows().includes(old), 8000, 'old tab gone');
    await openLocal(enFile);
    en = await pdfPage('studio-en.pdf');
    await waitDoc(en);
    await en.keyboard.press('Control+Alt+c');
    await H.until(() => en.evaluate(() => [...document.querySelectorAll('.rv-card')].some(c => /example question/.test(c.textContent) && /Prof\. TGI Fernando/.test(c.textContent))), 8000, 'comment read back with its reviewer');
    await shot('v095-03-review');
  });

  await step('0.9.5 closing an edited PDF asks first: Cancel keeps it, Don\'t save closes it', async () => {
    await en.evaluate(() => window.fernaPdf.store.touch());
    await H.until(async () => (await tabOf('studio-en.pdf')).dirty, 4000, 'unsaved');
    await main(({ dialog }) => { global.__answers = [2, 1]; global.__asked = []; global.__origBox = dialog.showMessageBox; dialog.showMessageBox = async (w, o) => { global.__asked.push(o.message); return { response: global.__answers.shift() }; }; });
    try {
      await main(() => { const w = global.__ferna.windows[0]; w.closeTab(w.tabs.find(x => /studio-en\.pdf/.test(decodeURIComponent(x.url)))); });
      await H.sleep(500);
      assert(await tabOf('studio-en.pdf'), 'Cancel: the tab stays');
      await main(() => { const w = global.__ferna.windows[0]; w.closeTab(w.tabs.find(x => /studio-en\.pdf/.test(decodeURIComponent(x.url)))); });
      await H.until(async () => !(await tabOf('studio-en.pdf')), 4000, "Don't save: closed");
      const asked = await main(() => global.__asked);
      assert(asked.length === 2 && /Save the changes to/.test(asked[0]), JSON.stringify(asked));
    } finally { await main(({ dialog }) => { dialog.showMessageBox = global.__origBox; }); }
    assert(!enErrors.filter(e => !/net::|Failed to load resource/.test(e)).length, `no page errors: ${enErrors.slice(0, 3).join(' | ')}`);
  });

  await step('0.9.5 Studio menus (Alt+F … Alt+H) and toolbars (Ctrl+Shift+F) in a PDF tab', async () => {
    const f = copyFixture('studio-si.pdf');
    await openLocal(f);
    const si = await pdfPage('studio-si.pdf');
    await waitDoc(si);
    const labels = await main(({ Menu }) => { global.__menus = []; global.__origPopup = Menu.prototype.popup; Menu.prototype.popup = function () { global.__menus.push(this.items.map(i => i.label)); }; });
    void labels;
    try {
      await si.keyboard.press('Alt+f'); await H.sleep(300);
      await si.keyboard.press('Alt+r'); await H.sleep(300);
      const menus = (await main(() => global.__menus)).map(m => m.map(l => l.replace(/&/g, '')));
      assert(menus.length === 2 && menus[0].includes('Save As…') && menus[1].includes('Start reviewing'), JSON.stringify(menus).slice(0, 300));
    } finally { await main(({ Menu }) => { Menu.prototype.popup = global.__origPopup; }); }
    await si.keyboard.press('Control+Shift+f');
    await H.until(() => si.evaluate(() => document.body.classList.contains('no-ribbon') && document.body.classList.contains('no-quickbar')), 4000, 'toolbars hidden');
    await si.keyboard.press('Control+Shift+f');
    await H.until(() => si.evaluate(() => !document.body.classList.contains('no-ribbon')), 4000, 'toolbars back');
  });

  await step('0.9.5 Sinhala (XeLaTeX, visual order): double-click selects exactly the word, highlight on the word', async () => {
    const si = await pdfPage('studio-si.pdf');
    await si.evaluate(() => window.__studio.run('fitWidth'));
    await H.sleep(1500);
    const out = [];
    for (const word of ['ආරම්භ', 'සිසුන්', 'පරිපාලනය', 'දැනුම']) {
      const box = await H.until(() => si.evaluate(w => {
        for (const s of document.querySelectorAll('.textLayer span')) if (s.textContent === w) { const b = s.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }
        return null;
      }, word), 6000, `span for ${word}`);
      await si.mouse.dblclick((box[0] + box[2]) / 2, (box[1] + box[3]) / 2);
      await H.sleep(250);
      const sel = await si.evaluate(() => { const s = getSelection(); const r = s.rangeCount ? s.getRangeAt(0).getBoundingClientRect() : null; return { text: s.toString(), r: r && [r.left, r.right] }; });
      out.push(`${word}→${sel.text}`);
      assert(sel.text.trim() === word, `double-click on ${word} selected “${sel.text}”`);
      const overlap = Math.min(sel.r[1], box[2]) - Math.max(sel.r[0], box[0]);
      assert(overlap > 0.8 * (box[2] - box[0]), `highlight on the word ${word}: ${JSON.stringify(sel.r)} vs ${box[0]}–${box[2]}`);
      await si.evaluate(() => getSelection().removeAllRanges());
    }
    console.log('    sinhala', out.join(', '));
    await shot('v095-04-sinhala');
  });

  await step('0.9.5 a late listener from an extension that was just unloaded is ignored (no error box blocking the browser)', async () => {
    const r = await main(() => {
      const router = global.__ferna.ext.lib.ctx.router;
      try { router.addListener({ type: 'service-worker', extensionId: 'aaaabbbbccccddddeeeeffffgggghhhh' }, 'aaaabbbbccccddddeeeeffffgggghhhh', 'runtime.onMessage'); return 'ignored'; } catch (e) { return String(e.message); }
    });
    assert(r === 'ignored', r);
  });

  await step('0.9.5 a new document (extracted pages) opens in its own tab, unsaved; recent files list', async () => {
    const si = await pdfPage('studio-si.pdf');
    const before = await main(() => global.__ferna.windows[0].tabs.length);
    await si.evaluate(async () => { const b = new Uint8Array(window.fernaPdf.state.baseBytes); await window.__studioHost.call('openBytesInNewTab', 'Extract.pdf', b); });
    await H.until(async () => (await main(() => global.__ferna.windows[0].tabs.length)) === before + 1, 5000, 'new tab');
    const nt = await H.until(() => app.windows().find(p => p.url() === 'ferna://pdf/viewer/viewer.html'), 8000, 'blank reader tab');
    await waitDoc(nt);
    assert(await nt.evaluate(() => window.fernaPdf.state.fileName === 'Extract.pdf' && window.fernaPdf.store.dirty), 'opened as an unsaved document');
    const recent = await si.evaluate(() => window.__studioHost.call('recent'));
    assert(recent.some(p => /studio-en\.pdf$/.test(p)) && recent.some(p => /studio-si\.pdf$/.test(p)), `recent: ${JSON.stringify(recent)}`);
    await main(() => { const w = global.__ferna.windows[0]; for (const t of w.tabs.filter(x => /ferna:\/\/pdf\//.test(x.url))) { t.pdfDirty = false; w.closeTab(t, { force: true }); } });
  });

  await step('0.9.5 no errors in the browser\'s own code during the whole run (errors.log, which replaced the blocking error box)', async () => {
    const f = path.join(profile, 'errors.log');
    const text = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim() : '';
    assert(!text, `errors.log:\n${text.slice(0, 1500)}`);
  });
};
