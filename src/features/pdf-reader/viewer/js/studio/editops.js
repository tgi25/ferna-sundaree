// Edit operations on a document's bytes. Each takes the current bytes and returns new bytes.
/* global PDFLib */
import { PageModel, union, blockChars, charsToRuns } from './pageedit.js';
import { FontSet, drawRuns } from './textwriter.js';

const L = () => PDFLib;
const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);

export async function loadDoc(bytes) {
  return L().PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: false });
}
export async function saveDoc(doc) { return doc.save({ useObjectStreams: false }); }

// The block on a page that best matches a box seen earlier (pages are re-analysed for every edit)
export function findBlock(pm, box) {
  let best = null, bestScore = 0;
  for (const b of pm.blocks()) {
    const s = overlap(b.box, box) / Math.max(1, Math.max(area(b.box), area(box)));
    if (s > bestScore) { bestScore = s; best = b; }
  }
  return bestScore > 0.3 ? best : null;
}

export function frameOf(block) {
  return {
    x: block.x, x2: Math.max(block.x2, block.x + block.size * 4), y: block.lines[0].y,
    lead: block.lead, align: block.align, firstIndent: block.firstIndent
  };
}

// Replace the text of a block. runs: [{text, style}] (empty → the block is deleted). frame overrides allowed.
export async function editBlock(bytes, pageIndex, box, runs, { frame = null, findFont = null } = {}) {
  const doc = await loadDoc(bytes);
  const pm = new PageModel(doc, pageIndex);
  const block = findBlock(pm, box);
  if (!block) throw new Error('The text block was not found on the page any more.');
  pm.removeGlyphs(new Set(block.glyphs.map((g) => g.id)));
  pm.commit();
  let outBox = null;
  if (runs.some((r) => r.text.trim())) {
    const fonts = new FontSet(doc, findFont);
    outBox = await drawRuns(pm.page, fonts, runs, { ...frameOf(block), ...(frame || {}) });
  }
  return { bytes: await saveDoc(doc), box: outBox };
}

// New text at a point. frame: {x, x2, y, lead, align}
export async function addText(bytes, pageIndex, runs, frame, { findFont = null } = {}) {
  const doc = await loadDoc(bytes);
  const page = doc.getPages()[pageIndex];
  const fonts = new FontSet(doc, findFont);
  const box = await drawRuns(page, fonts, runs, frame);
  return { bytes: await saveDoc(doc), box };
}

// Images: action 'move' (box), 'delete', 'replace' ({data, type})
export async function imageAction(bytes, pageIndex, imgBox, action, arg = {}) {
  const doc = await loadDoc(bytes);
  const pm = new PageModel(doc, pageIndex);
  let img = null, best = 0;
  for (const im of pm.images) {
    const s = overlap(im.box, imgBox) / Math.max(1, Math.max(area(im.box), area(imgBox)));
    if (s > best) { best = s; img = im; }
  }
  if (!img || best < 0.5) throw new Error('The image was not found on the page any more.');
  if (action === 'delete') pm.removeOp(img.op);
  else if (action === 'move') pm.placeImage(img, arg.box);
  else if (action === 'replace') pm.removeOp(img.op);
  pm.commit();
  if (action === 'replace') {
    const emb = arg.type === 'png' ? await doc.embedPng(arg.data) : await doc.embedJpg(arg.data);
    const [x1, y1, x2, y2] = arg.box || img.box;
    // keep the new picture's proportions inside the old box
    const s = Math.min((x2 - x1) / emb.width, (y2 - y1) / emb.height);
    const w = emb.width * s, h = emb.height * s;
    pm.page.drawImage(emb, { x: x1 + (x2 - x1 - w) / 2, y: y1 + (y2 - y1 - h) / 2, width: w, height: h });
  }
  return { bytes: await saveDoc(doc) };
}

export async function addImage(bytes, pageIndex, data, type, box) {
  const doc = await loadDoc(bytes);
  const page = doc.getPages()[pageIndex];
  const emb = type === 'png' ? await doc.embedPng(data) : await doc.embedJpg(data);
  page.drawImage(emb, { x: box[0], y: box[1], width: box[2] - box[0], height: box[3] - box[1] });
  return { bytes: await saveDoc(doc) };
}

// Redaction: remove every glyph touching the areas, remove images inside them (or black out the part of images
// that overlap, supplied as replacement pictures), and paint black boxes.
// areas: [{page, rect:[x1,y1,x2,y2]}]; imageFix: async (pageIndex, img, rects) → {data,type}|null
export async function redact(bytes, areas, { fill = [0, 0, 0], imageFix = null } = {}) {
  const doc = await loadDoc(bytes);
  const byPage = new Map();
  for (const a of areas) { if (!byPage.has(a.page)) byPage.set(a.page, []); byPage.get(a.page).push(a.rect); }
  let removedGlyphs = 0, removedImages = 0;
  for (const [pi, rects] of byPage) {
    const pm = new PageModel(doc, pi);
    const ids = new Set();
    for (const g of pm.glyphs) {
      const gb = g.box;
      if (rects.some((r) => overlap(gb, r) > area(gb) * 0.2)) ids.add(g.id);
    }
    removedGlyphs += ids.size;
    pm.removeGlyphs(ids);
    const replacements = [];
    for (const im of pm.images) {
      const hit = rects.filter((r) => overlap(im.box, r) > 0);
      if (!hit.length) continue;
      const fully = hit.some((r) => r[0] <= im.box[0] + 0.5 && r[1] <= im.box[1] + 0.5 && r[2] >= im.box[2] - 0.5 && r[3] >= im.box[3] - 0.5);
      let fix = null;
      if (!fully && imageFix) { try { fix = await imageFix(pi, im, hit); } catch (e) { console.warn('image redaction', e); } }
      pm.removeOp(im.op);
      removedImages++;
      if (fix) replacements.push({ im, fix });
    }
    const [r, g, b] = fill;
    const extra = rects.map((x) => `${x[0].toFixed(2)} ${x[1].toFixed(2)} ${(x[2] - x[0]).toFixed(2)} ${(x[3] - x[1]).toFixed(2)} re`).join('\n');
    pm.commit(`q ${r} ${g} ${b} rg\n${extra}\nf\nQ\n`);
    for (const { im, fix } of replacements) {
      const emb = fix.type === 'png' ? await doc.embedPng(fix.data) : await doc.embedJpg(fix.data);
      const [x1, y1, x2, y2] = im.box;
      pm.page.drawImage(emb, { x: x1, y: y1, width: x2 - x1, height: y2 - y1 });
    }
    // draw the boxes again on top of replaced images
    if (replacements.length) for (const x of rects) pm.page.drawRectangle({ x: x[0], y: x[1], width: x[2] - x[0], height: x[3] - x[1], color: L().rgb(r, g, b) });
  }
  return { bytes: await saveDoc(doc), removedGlyphs, removedImages };
}

// Text matches on a page (for find & replace): [{block, start, end, box}]
export function analyse(doc, pageIndex) { return new PageModel(doc, pageIndex); }
export { PageModel, union };

const inside = (g, r, pad = 0.5) => { const cx = (g.box[0] + g.box[2]) / 2, cy = (g.box[1] + g.box[3]) / 2; return cx >= r[0] - pad && cx <= r[2] + pad && cy >= r[1] - pad && cy <= r[3] + pad; };

// Apply review changes to the text of a page. changes: [{kind:'delete'|'replace'|'insert', rects?, point?:[x,y], text?}]
// Each change is applied inside the paragraph it touches; the paragraph is then written again.
// Returns {bytes, applied:[index of change…], failed:[…]}
export async function applyTextChanges(bytes, pageIndex, changes, { findFont = null } = {}) {

  const doc = await loadDoc(bytes);
  const pm = new PageModel(doc, pageIndex);
  const blocks = pm.blocks();
  const work = new Map();   // block → {chars, inserts: Map(index → [chars])}
  const applied = [], failed = [];
  changes.forEach((c, k) => {
    let block = null;
    if (c.rects?.length) {
      const r0 = c.rects[0];
      block = blocks.find((b) => b.glyphs.some((g) => inside(g, r0)));
    } else if (c.point) {
      const [x, y] = c.point;
      block = blocks.find((b) => x >= b.box[0] - 4 && x <= b.box[2] + 4 && y >= b.box[1] - 4 && y <= b.box[3] + 4);
    }
    if (!block) { failed.push(k); return; }
    if (!work.has(block)) work.set(block, { chars: blockChars(block), removed: new Set(), inserts: [] });
    const w = work.get(block);
    if (c.kind === 'delete' || c.kind === 'replace') {
      const idx = [];
      w.chars.forEach((ch, i) => { if (ch.g && c.rects.some((r) => inside(ch.g, r))) idx.push(i); });
      if (!idx.length) { failed.push(k); return; }
      idx.forEach((i) => w.removed.add(i));
      // a space left doubled by a deleted word goes too
      const after = idx[idx.length - 1] + 1, before = idx[0] - 1;
      if (c.kind === 'delete' && w.chars[after]?.ch === ' ' && (before < 0 || w.chars[before]?.ch === ' ')) w.removed.add(after);
      if (c.kind === 'replace') w.inserts.push({ at: idx[0], text: c.text || '', style: w.chars[idx[0]].style });
    } else if (c.kind === 'insert') {
      // nearest character boundary on the caret's line
      const [x, y] = c.point;
      let best = -1, bd = Infinity;
      w.chars.forEach((ch, i) => {
        if (!ch.g) return;
        const g = ch.g;
        if (y < g.box[1] - 3 || y > g.box[3] + 3) return;
        const d0 = Math.abs(g.x - x), d1 = Math.abs(g.x2 - x);
        if (d0 < bd) { bd = d0; best = i; }
        if (d1 < bd) { bd = d1; best = i + 1; }
      });
      if (best < 0) { failed.push(k); return; }
      const st = (w.chars[Math.max(0, best - 1)] || w.chars[0]).style;
      w.inserts.push({ at: best, text: c.text || '', style: st });
    }
    applied.push(k);
  });
  if (!work.size) return { bytes, applied, failed };
  const fonts = new FontSet(doc, findFont);
  const allIds = new Set();
  for (const [block] of work) for (const g of block.glyphs) allIds.add(g.id);
  pm.removeGlyphs(allIds);
  pm.commit();
  for (const [block, w] of work) {
    const out = [];
    w.chars.forEach((ch, i) => {
      for (const ins of w.inserts.filter((x) => x.at === i)) for (const c of Array.from(ins.text)) out.push({ ch: c, style: ins.style });
      if (!w.removed.has(i)) out.push(ch);
    });
    for (const ins of w.inserts.filter((x) => x.at >= w.chars.length)) for (const c of Array.from(ins.text)) out.push({ ch: c, style: ins.style });
    const runs = charsToRuns(out.map((c) => ({ ch: c.ch, style: c.style })));
    await drawRuns(pm.page, fonts, runs, frameOf(block));
  }
  return { bytes: await saveDoc(doc), applied, failed };
}
