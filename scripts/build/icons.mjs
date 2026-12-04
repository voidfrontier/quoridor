// Renders the PNG app icons from public/icon.svg with headless Chromium.
// Usage: node scripts/build/icons.mjs   (re-run after changing icon.svg)
import { createRequire } from 'node:module';
import fs from 'node:fs';

const { chromium } = createRequire(import.meta.url)('playwright');
const svg = fs.readFileSync('public/icon.svg', 'utf8');
const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
// Drop the rounded background; the full-bleed variants draw their own square one.
const art = inner.replace(/<rect width="512" height="512"[^>]*\/>/, '');
const bg =
  '<linearGradient id="bgg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6c3cff"/><stop offset="1" stop-color="#ff6fb5"/></linearGradient>';

// "full": square, edge to edge (Android crops maskable icons to its own shape). "round": the original rounded icon.
// Maskable icons keep the art inside the central 80% safe zone.
const variants = [
  { file: 'icon-192.png', size: 192, mode: 'round' },
  { file: 'icon-512.png', size: 512, mode: 'round' },
  { file: 'icon-maskable-192.png', size: 192, mode: 'full', scale: 0.8 },
  { file: 'icon-maskable-512.png', size: 512, mode: 'full', scale: 0.8 },
];

function markup({ mode, scale = 1 }) {
  if (mode === 'round') return svg;
  const off = (512 * (1 - scale)) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs>${bg}</defs>
    <rect width="512" height="512" fill="url(#bgg)"/>
    <g transform="translate(${off} ${off}) scale(${scale})">${art}</g></svg>`;
}

const b = await chromium.launch();
const p = await b.newPage();
for (const v of variants) {
  await p.setViewportSize({ width: v.size, height: v.size });
  await p.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${v.size}px;height:${v.size}px}</style>${markup(v)}`,
  );
  await p.screenshot({ path: `public/${v.file}`, omitBackground: true });
  console.log('wrote', v.file);
}
await b.close();
