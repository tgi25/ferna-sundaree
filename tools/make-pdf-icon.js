// The Windows Explorer icon for PDF files opened with Ferna Sundaree (as in Ferna PDF Studio 1.3.0):
// a white page with a folded corner and a red "PDF" banner; from 48 px up, the Sundaree icon as a
// badge. Writes build/pdf-file-<size>.png; tools/make-ico.py turns them into build/pdf-file.ico.
// Run: node tools/make-pdf-icon.js   (ICON_CHROME=<chromium> when Playwright has no browser of its own)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'build');
const inner = f => fs.readFileSync(path.join(dir, f), 'utf8').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const page = badge => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="pf-page" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#EEF0F4"/></linearGradient>
    <linearGradient id="pf-red" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F0483E"/><stop offset="1" stop-color="#C62828"/></linearGradient>
    <filter id="pf-sh" x="-10%" y="-10%" width="130%" height="130%"><feDropShadow dx="0" dy="4" stdDeviation="5" flood-opacity=".22"/></filter>
  </defs>
  <path d="M46 14 H168 L214 60 V236 a10 10 0 0 1 -10 10 H46 a10 10 0 0 1 -10 -10 V24 a10 10 0 0 1 10 -10Z" fill="url(#pf-page)" stroke="#C9CED8" stroke-width="3" filter="url(#pf-sh)"/>
  <path d="M168 14 V50 a10 10 0 0 0 10 10 H214Z" fill="#DCE0E8" stroke="#C9CED8" stroke-width="3" stroke-linejoin="round"/>
  <g stroke="#D5D9E2" stroke-width="9" stroke-linecap="round"><path d="M66 46 H140 M66 70 H184"/><path d="M66 170 H184 M66 194 H${badge ? 120 : 184} M66 218 H${badge ? 110 : 160}"/></g>
  <rect x="14" y="86" width="186" height="66" rx="12" fill="url(#pf-red)"/>
  <text x="107" y="134" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="800" font-size="50" letter-spacing="3" fill="#fff">PDF</text>
  ${badge ? `<circle cx="196" cy="196" r="58" fill="#fff" stroke="#D5D9E2" stroke-width="3"/><svg x="144" y="144" width="104" height="104" viewBox="-4 -4 136 136">${inner('icon.svg')}</svg>` : ''}
</svg>`;
const small = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <path d="M6 1.5 H20 L26.5 8 V29.5 a1 1 0 0 1 -1 1 H6 a1 1 0 0 1 -1 -1 V2.5 a1 1 0 0 1 1 -1Z" fill="#fff" stroke="#9AA1AE" stroke-width="1"/>
  <path d="M20 1.5 V8 H26.5" fill="#DCE0E8" stroke="#9AA1AE" stroke-width="1" stroke-linejoin="round"/>
  <rect x="1.5" y="12" width="23" height="10" rx="2" fill="#D32F2F"/>
  <text x="13" y="20.2" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="800" font-size="8.4" fill="#fff">PDF</text>
</svg>`;
(async () => {
  const browser = await chromium.launch(process.env.ICON_CHROME ? { executablePath: process.env.ICON_CHROME } : {});
  const p = await browser.newPage({ deviceScaleFactor: 1 });
  const shot = async (svg, size) => {
    await p.setContent(`<html><head><style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style></head><body>${svg}</body></html>`);
    return p.locator('body > svg').screenshot({ omitBackground: true });
  };
  for (const size of [16, 24, 32, 48, 64, 128, 256]) fs.writeFileSync(path.join(dir, `pdf-file-${size}.png`), await shot(size <= 32 ? small : page(true), size));
  await browser.close();
  console.log('pdf-file icons written');
})();
