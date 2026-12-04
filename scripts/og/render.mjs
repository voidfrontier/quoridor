// Renders the social share image and the favicon set into public/ with headless Chromium.
//   public/og-image.jpg          1200x630 Open Graph / Twitter card (from scripts/og/share-card.html)
//   public/apple-touch-icon.png  180x180 (from public/icon.svg)
//   public/favicon-32.png        32x32
//   public/favicon.ico           16 + 32 + 48 (PNG-in-ICO)
// Usage: node scripts/og/render.mjs   (needs network for the Fredoka web font)
/* global document */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Playwright is resolved like a CommonJS package so a globally installed copy works too.
const { chromium } = createRequire(import.meta.url)('playwright');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, '../../public');
const iconSvg = fs.readFileSync(path.join(PUBLIC, 'icon.svg'), 'utf8');

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.goto(pathToFileURL(path.join(__dirname, 'share-card.html')).href, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(PUBLIC, 'og-image.jpg'), type: 'jpeg', quality: 90 });

  const iconPng = async (size) => {
    const p = await browser.newPage({ viewport: { width: size, height: size } });
    await p.setContent(
      `<html><body style="margin:0;background:transparent">${iconSvg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`,
    );
    const buf = await p.screenshot({ omitBackground: true });
    await p.close();
    return buf;
  };

  // Apple ignores transparency and adds its own rounding, so give it a full-bleed tile.
  const apple = await browser.newPage({ viewport: { width: 180, height: 180 } });
  await apple.setContent(
    `<html><body style="margin:0;background:#6c3cff">${iconSvg
      .replace('<svg ', '<svg width="180" height="180" ')
      .replace('rx="112"', 'rx="0"')}</body></html>`,
  );
  await apple.screenshot({ path: path.join(PUBLIC, 'apple-touch-icon.png') });

  const sizes = [16, 32, 48];
  const pngs = [];
  for (const s of sizes) pngs.push(await iconPng(s));
  fs.writeFileSync(path.join(PUBLIC, 'favicon-32.png'), pngs[1]);
  fs.writeFileSync(path.join(PUBLIC, 'favicon.ico'), toIco(sizes, pngs));
} finally {
  await browser.close();
}
console.log('Wrote og-image.jpg, apple-touch-icon.png, favicon-32.png, favicon.ico to public/');

function toIco(sizes, pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach((png, i) => {
    const o = i * 16;
    dir.writeUInt8(sizes[i] % 256, o);
    dir.writeUInt8(sizes[i] % 256, o + 1);
    dir.writeUInt16LE(1, o + 4); // planes
    dir.writeUInt16LE(32, o + 6); // bpp
    dir.writeUInt32LE(png.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([header, dir, ...pngs]);
}
