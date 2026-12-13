// Renders public/og.png, the 1200×630 image chat apps show when someone shares a Recall link.
// Run: node scripts/make-og-image.mjs   (set CHROMIUM_PATH to use a specific Chromium build)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { chromium } from '@playwright/test';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const font = readFileSync(join(root, 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')).toString('base64');

// The app icon, inverted: a white tile with indigo cards, so it reads on the indigo background.
const logo = `<svg viewBox="0 0 64 64" width="60" height="60" aria-hidden="true">
  <rect width="64" height="64" rx="14" fill="#ffffff"/>
  <rect x="14" y="20" width="30" height="22" rx="4" fill="#c6ceff"/>
  <rect x="20" y="14" width="30" height="22" rx="4" fill="#4a49f0"/>
  <path d="M27 25h16M27 30h10" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/>
</svg>`;

const html = `<!doctype html>
<style>
  @font-face { font-family: Inter; src: url(data:font/woff2;base64,${font}) format('woff2'); font-weight: 100 900; }
  html, body { margin: 0; }
  .og { width: 1200px; height: 630px; box-sizing: border-box; padding: 80px 88px; background: #4a49f0; color: #fff;
        font-family: Inter, sans-serif; display: flex; gap: 48px; overflow: hidden; }
  .text { flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 28px; }
  .brand { display: flex; align-items: center; gap: 20px; font-size: 44px; font-weight: 700; }
  h1 { margin: 0; font-size: 68px; line-height: 1.1; font-weight: 800; letter-spacing: -0.02em; }
  p { margin: 0; font-size: 32px; line-height: 1.45; color: #e0e5ff; }
  .stack { width: 380px; position: relative; }
  .back { position: absolute; left: 28px; top: 90px; width: 340px; height: 240px; background: #c6ceff; border-radius: 28px; transform: rotate(-6deg); }
  .front { position: absolute; left: 0; top: 130px; width: 360px; height: 256px; box-sizing: border-box; padding: 36px; background: #fff;
           border-radius: 28px; box-shadow: 0 20px 48px -12px rgb(29 27 79 / 0.45); display: flex; flex-direction: column; justify-content: space-between; }
  .term { font-size: 38px; font-weight: 700; color: #0f172a; }
  .hint { font-size: 26px; font-weight: 500; color: #475569; }
</style>
<div class="og">
  <div class="text">
    <div class="brand">${logo}<span>Recall</span></div>
    <h1>Study what you wrote down.</h1>
    <p>Flashcards, quizzes and streaks from your own notes and PDFs.</p>
  </div>
  <div class="stack">
    <div class="back"></div>
    <div class="front"><span class="term">Photosynthesis</span><span class="hint">Tap to flip</span></div>
  </div>
</div>`;

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
const out = join(root, 'public', 'og.png');
await page.locator('.og').screenshot({ path: out });
await browser.close();
console.log('preview image written to', out);
