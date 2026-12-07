#!/usr/bin/env node
// Renders the link-preview images (public/og/*.jpg) from public/_og/cards.json.
//   node scripts/build.mjs --og      writes cards.json (one HTML card per coin page and share page)
//   node scripts/og-render.mjs       renders them with Playwright, then rebuild: node scripts/build.mjs
// Playwright is a one-off dev tool here, not a site dependency: npx -y playwright@1 install chromium
// Coin images carry the grade in their file name (coin-bitcoin-D.jpg), so a grade change makes the
// build fall back to og-image.png and print a note until the images are re-rendered.
import { readFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PUB = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'public');
const cards = JSON.parse(await readFile(path.join(PUB, '_og', 'cards.json'), 'utf8'));
let chromium;
try { ({ chromium } = await import('playwright')); } catch {
  console.error('Playwright not found. Run: npm i --no-save playwright && npx playwright install chromium');
  process.exit(1);
}
await mkdir(path.join(PUB, 'og'), { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const { name, html } of cards) {
  await page.setContent(`<!doctype html><meta charset="utf-8"><body style="margin:0">${html}</body>`);
  await page.screenshot({ path: path.join(PUB, 'og', `${name}.jpg`), type: 'jpeg', quality: 86, clip: { x: 0, y: 0, width: 1200, height: 630 } });
}
await browser.close();
await rm(path.join(PUB, '_og'), { recursive: true, force: true });
console.log(`Rendered ${cards.length} preview images to public/og/`);
