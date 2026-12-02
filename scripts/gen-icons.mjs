// Renders the app icons from one SVG with Playwright's Chromium (already a dev dependency).
// Run: node scripts/gen-icons.mjs
import { chromium } from '@playwright/test';

// A dumbbell on the app's dark background. `pad` keeps the glyph inside the maskable safe zone.
const svg = (pad) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%">
  <rect width="100" height="100" fill="#09090b"/>
  <g transform="translate(50 50) scale(${1 - pad}) rotate(-35)" fill="#10b981">
    <rect x="-20" y="-4" width="40" height="8" rx="2" fill="#e4e4e7"/>
    <rect x="-34" y="-19" width="11" height="38" rx="4"/>
    <rect x="23" y="-19" width="11" height="38" rx="4"/>
    <rect x="-42" y="-12" width="7" height="24" rx="3"/>
    <rect x="35" y="-12" width="7" height="24" rx="3"/>
  </g>
</svg>`;

const icons = [
  { file: 'pwa-192.png', size: 192, pad: 0.05 },
  { file: 'pwa-512.png', size: 512, pad: 0.05 },
  { file: 'pwa-maskable-512.png', size: 512, pad: 0.3 },
  { file: 'apple-touch-icon.png', size: 180, pad: 0.12 },
  { file: 'favicon.png', size: 48, pad: 0 },
];

const browser = await chromium.launch();
for (const icon of icons) {
  const page = await browser.newPage({ viewport: { width: icon.size, height: icon.size } });
  await page.setContent(`<style>html,body{margin:0;height:100%}</style>${svg(icon.pad)}`);
  await page.screenshot({ path: `public/${icon.file}` });
  await page.close();
  console.log('public/' + icon.file);
}
await browser.close();
