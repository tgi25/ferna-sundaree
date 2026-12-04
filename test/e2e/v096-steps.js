'use strict';
// End-to-end steps for 0.9.6: Ferna PDF Studio 1.4.0 in the built-in reader — Lock zoom, and
// saving password-protected PDFs (Studio 1.3.1–1.3.2: decrypted copies load for saving, comment
// text and other strings are encrypted like the rest of the file).

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

module.exports = async function v096({ step, assert, main, H, shot, profile, app }) {
  // The tab first shows the file's address, then the reader: take the reader's page once it lives.
  const pdfPage = async needle => H.until(async () => {
    for (const p of app.windows()) {
      if (p.isClosed() || !p.url().startsWith('ferna://pdf/') || !p.url().includes(needle)) continue;
      if (await p.evaluate(() => !!window.fernaPdf).catch(() => false)) return p;
    }
    return null;
  }, 15000, `PDF tab ${needle}`);
  const waitDoc = pv => H.until(() => pv.evaluate(() => !!(window.fernaPdf && window.fernaPdf.state.doc && document.querySelector('.page canvas'))), 20000, 'document shown');
  const openLocal = p => main((_, u) => { const w = global.__ferna.windows[0]; w.switchWorkspace(null); w.newTab(u); }, require('url').pathToFileURL(p).toString());
  const closeAllPdf = () => main(() => { const w = global.__ferna.windows[0]; for (const t of w.tabs.filter(x => /ferna:\/\/pdf\//.test(x.url))) { t.pdfDirty = false; w.closeTab(t, { force: true }); } });
  const tabDirty = needle => main((_, n) => { const t = global.__ferna.windows[0].tabs.find(x => decodeURIComponent(x.url || '').includes(n)); return t ? !!t.pdfDirty : null; }, needle);

  await step('0.9.6 Lock zoom (Studio 1.4.0): Ctrl+Alt+Z locks; keys, Ctrl+wheel, ribbon and menu zoom do nothing; scrolling still works; kept after reopening', async () => {
    const f = path.join(profile, 'zoomlock.pdf');
    fs.copyFileSync(path.join(H.FIX, 'studio-si.pdf'), f); H.own(f);
    await openLocal(f);
    let pv = await pdfPage('zoomlock.pdf');
    await waitDoc(pv);
    const z = () => pv.evaluate(() => Math.round(window.fernaPdf.viewer.currentZoom * 1000) / 10);
    await pv.evaluate(() => window.fernaPdf.viewer.setZoom(1));
    await H.sleep(300);
    const z0 = await z();
    await pv.keyboard.press('Control+Equal'); await H.sleep(300);
    assert((await z()) !== z0, 'unlocked: Ctrl+= zooms (the key reaches the PDF, not the browser)');
    // Locked at 200 %, so the one-page document is taller than the window and can still scroll.
    await pv.evaluate(() => { window.fernaPdf.viewer.setZoom(2); window.fernaPdf.viewer.container.scrollTop = 0; });
    await H.sleep(500);
    await pv.keyboard.press('Control+Alt+KeyZ'); await H.sleep(400);
    const zl = await z();
    const st = await pv.evaluate(() => ({ locked: window.fernaPdf.viewer.zoomLocked, btn: document.querySelector('#btnZoomLock').classList.contains('on'), zin: document.querySelector('#btnZoomIn').disabled, body: document.body.classList.contains('zoom-locked') }));
    assert(st.locked && st.btn && st.zin && st.body, `locked: ${JSON.stringify(st)}`);
    const tries = [];
    for (const k of ['Control+Equal', 'Control+Minus', 'Control+Digit0', 'KeyP']) { await pv.keyboard.press(k); await H.sleep(200); tries.push([k, await z()]); }
    const box = await pv.evaluate(() => { const r = window.fernaPdf.viewer.container.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await pv.mouse.move(box.x, box.y); await pv.keyboard.down('Control'); await pv.mouse.wheel(0, -300); await pv.keyboard.up('Control'); await H.sleep(300);
    tries.push(['Ctrl+wheel', await z()]);
    await pv.evaluate(() => window.__studio.run('zoomIn')); await H.sleep(200); tries.push(['ribbon/menu Zoom in', await z()]);
    await pv.evaluate(() => window.__studio.run('fitPage')); await H.sleep(200); tries.push(['Fit page', await z()]);
    assert(tries.every(([, v]) => v === zl), `zoom stays at ${zl}: ${JSON.stringify(tries)}`);
    // Plain scrolling is not taken by the lock: a wheel without Ctrl goes through untouched
    // (only Ctrl+wheel, the touchpad pinch, is held back).
    const wheel = await pv.evaluate(() => {
      const c = window.fernaPdf.viewer.container;
      const plain = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true, clientX: 300, clientY: 300 });
      const pinch = new WheelEvent('wheel', { deltaY: -3, ctrlKey: true, bubbles: true, cancelable: true, clientX: 300, clientY: 300 });
      c.dispatchEvent(plain); c.dispatchEvent(pinch);
      const before = c.scrollTop; c.scrollTop += 200;
      return { plainPrevented: plain.defaultPrevented, pinchPrevented: pinch.defaultPrevented, scrolls: c.scrollTop !== before };
    });
    assert(!wheel.plainPrevented && wheel.pinchPrevented && wheel.scrolls, `plain scrolling still works: ${JSON.stringify(wheel)}`);
    const toast = await pv.evaluate(() => [...document.querySelectorAll('.toast, #toast')].map(t => t.textContent).join(' | '));
    assert(/locked/i.test(toast), `a notice says the zoom is locked: ${toast.slice(0, 120)}`);
    assert((await pv.evaluate(() => [...document.querySelectorAll('#ribbon .rb-btn, #ribbon button')].some(b => /Lock zoom/.test(b.textContent) && (b.classList.contains('on') || b.getAttribute('aria-pressed') === 'true')))), 'ribbon "Lock zoom" shows on');
    await shot('v096-01-zoom-locked');
    // kept for every document, after reopening
    await closeAllPdf();
    await openLocal(f);
    pv = await pdfPage('zoomlock.pdf');
    await waitDoc(pv);
    await H.until(() => pv.evaluate(() => window.fernaPdf.viewer.zoomLocked === true), 4000, 'still locked after reopening');
    await pv.keyboard.press('Control+Alt+KeyZ'); await H.sleep(300);
    const before = await pv.evaluate(() => window.fernaPdf.viewer.currentZoom);
    await pv.keyboard.press('Control+Equal'); await H.sleep(300);
    assert((await pv.evaluate(() => window.fernaPdf.viewer.currentZoom)) !== before, 'unlocked again: zooms');
    await closeAllPdf();
  });

  // Protected PDFs made with qpdf: an owner password only with object streams (as Word and
  // Acrobat write them), and one that needs a password to open.
  const cases = [
    { name: 'owner password with print and edit restrictions, AES-256, object streams', file: 'prot-owner.pdf', args: ['--encrypt', '', 'ownerpw', '256', '--print=none', '--modify=none', '--', '--object-streams=generate'], open: '' },
    { name: 'open password AES-128', file: 'prot-user.pdf', args: ['--encrypt', 'userpw', 'ownerpw', '128', '--use-aes=y', '--'], open: 'userpw' },
  ];
  for (const c of cases) {
    await step(`0.9.6 save a password-protected PDF (${c.name}): a Sinhala note survives, the file stays protected, other readers show it correctly`, async () => {
      const f = path.join(profile, c.file);
      execFileSync('qpdf', [...c.args, path.join(H.FIX, 'studio-en.pdf'), f]);
      H.own(f);
      await openLocal(f);
      const pv = await pdfPage(c.file);
      if (c.open) {
        await H.until(() => pv.evaluate(() => !!document.querySelector('.dialog input[type=password]')), 10000, 'asks for the password');
        await pv.fill('.dialog input[type=password]', c.open);
        await pv.click('.dialog .btn.primary');
      }
      await waitDoc(pv);
      const note = 'සටහන: ප්‍රශ්නය පැහැදිලි කරන්න';
      await pv.evaluate(n => window.fernaPdf.store.add({ id: 'enc1', page: 0, type: 'note', color: '#ffd400', rect: [100, 100, 120, 120], contents: n, author: 'TGI', opacity: 1 }), note);
      await H.until(() => tabDirty(c.file), 4000, 'unsaved');
      await pv.keyboard.press('Control+s');
      await H.until(async () => !(await tabDirty(c.file)), 15000, 'saved without an error');
      const bytes = fs.readFileSync(f);
      assert(/\/Encrypt\b/.test(bytes.toString('latin1')), 'still protected');
      // another reader (pypdf) opens it and reads the note and its author as written
      const py = `import sys,pypdf\nr=pypdf.PdfReader(sys.argv[1])\nif r.is_encrypted: r.decrypt(sys.argv[2])\nfor a in r.pages[0].get('/Annots') or []:\n  a=a.get_object()\n  if a.get('/Subtype')=='/Text': print(a.get('/Contents'),'|',a.get('/T'))\n`;
      const out = execFileSync('python3', ['-c', py, f, c.open || ''], { encoding: 'utf8' });
      assert(out.includes(note) && out.includes('TGI'), `pypdf reads: ${out.slice(0, 200)}`);
      // and Sundaree reads it back after reopening
      await closeAllPdf();
      await openLocal(f);
      const p2 = await pdfPage(c.file);
      if (c.open) { await H.until(() => p2.evaluate(() => !!document.querySelector('.dialog input[type=password]')), 10000, 'password'); await p2.fill('.dialog input[type=password]', c.open); await p2.click('.dialog .btn.primary'); }
      await waitDoc(p2);
      await H.until(() => p2.evaluate(n => window.fernaPdf.store.all().some(a => a.contents === n), note), 6000, 'note read back');
      await closeAllPdf();
    });
  }
};
