// Captures README screenshots into docs/media/ with headless Chromium.
// Needs a running server (default http://localhost:8787, override with BASE_URL).
// Usage: node scripts/showcase/stills.mjs [all|desk|online|party]
/* global document */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Playwright is resolved like a CommonJS package so a globally installed copy works too.
const { chromium } = createRequire(import.meta.url)('playwright');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE_URL || 'http://localhost:8787';
const OUT = process.env.OUT_DIR || path.join(__dirname, '../../docs/media');
fs.mkdirSync(OUT, { recursive: true });
const C = 78,
  G = 20,
  PAD = 34,
  STEP = C + G,
  BOARD = 930;

async function ctxFor(b, vp, phone, name) {
  const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: phone, isMobile: phone });
  await ctx.addInitScript((n) => {
    localStorage.setItem('qp.whatsnew.seen', '999.0.0');
    localStorage.setItem('qp.name', n);
    localStorage.setItem('qp.sfx', '0');
  }, name);
  return ctx;
}
const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}.png`, scale: 'css' });
async function geo(p, rot = 0) {
  const box = await p.locator('.boardwrap canvas').boundingBox();
  const s = (Math.min(box.width, box.height) / BOARD) * 0.98;
  const cx = box.x + box.width / 2,
    cy = box.y + box.height / 2;
  return (bx, by) => {
    const dx = bx - BOARD / 2,
      dy = by - BOARD / 2;
    return [
      cx + (dx * Math.cos(rot) - dy * Math.sin(rot)) * s,
      cy + (dx * Math.sin(rot) + dy * Math.cos(rot)) * s,
    ];
  };
}
const cell = (x, y) => [PAD + x * STEP + C / 2, PAD + y * STEP + C / 2];
async function myTurn(p) {
  await p.waitForTimeout(1200);
  await p.waitForFunction(
    () =>
      document.querySelector('.pcard.turn')?.dataset.seat === '0' &&
      !/thinking|Waiting/.test(document.querySelector('.hint')?.textContent || ''),
    null,
    { timeout: 15000 },
  );
  await p.waitForTimeout(900);
}
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const only = process.argv[2] || 'all';

  if (only === 'all' || only === 'desk') {
    const ctx = await ctxFor(b, { width: 1280, height: 800 }, false, 'Alex');
    const p = await ctx.newPage();
    await p.goto(BASE + '/');
    await p.waitForTimeout(1500);
    await shot(p, 'desktop-menu');
    await p.click('[data-act=bot]');
    await p.click('[data-seg=level] [data-v=hard]');
    await p.click('[data-act=go]');
    await p.waitForTimeout(1500);
    let at = await geo(p);
    // my moves: up, wall in front of the bot, up
    await p.mouse.click(...at(...cell(4, 7)));
    await myTurn(p);
    at = await geo(p);
    await p.mouse.click(...at(PAD + 4 * STEP - G / 2 - 30, PAD + 2 * STEP - G / 2));
    await myTurn(p);
    await p.mouse.click(...at(...cell(4, 6)));
    await myTurn(p);
    await p.mouse.click(...at(PAD + 6 * STEP - G / 2, PAD + 4 * STEP + 20));
    await myTurn(p);
    // hover a vertical wall preview
    await p.mouse.move(...at(PAD + 3 * STEP + 30, PAD + 3 * STEP - G / 2));
    await p.waitForTimeout(400);
    await shot(p, 'desktop-game');
    await ctx.close();
  }

  if (only === 'all' || only === 'online') {
    const A = await (await ctxFor(b, { width: 1280, height: 800 }, false, 'Alex')).newPage();
    const B = await (await ctxFor(b, { width: 390, height: 844 }, true, 'Sari')).newPage();
    await A.goto(BASE + '/');
    await A.click('[data-act=friends]');
    await A.click('[data-act=create]');
    await A.waitForSelector('.code-big');
    const code = (await A.locator('.code-big').textContent()).trim();
    await B.goto(BASE + '/?room=' + code);
    await A.waitForFunction(() => document.querySelectorAll('.seat:not(.empty)').length === 2);
    await B.waitForTimeout(800);
    await shot(B, 'phone-lobby');
    await A.click('[data-act=start]');
    await A.waitForSelector('.game');
    await B.waitForSelector('.game');
    await A.waitForTimeout(1500);
    let at = await geo(A);
    await A.mouse.click(...at(...cell(4, 7)));
    await B.waitForTimeout(1600);
    const bt = await geo(B, Math.PI);
    await B.tap('[data-act=wall]');
    await B.touchscreen.tap(...bt(PAD + 4 * STEP + C / 2 + 10, PAD + 6 * STEP + C + G / 2));
    await B.waitForTimeout(300);
    await B.tap('[data-act=place]');
    await A.waitForTimeout(1800);
    at = await geo(A);
    await A.mouse.click(...at(...cell(3, 7)));
    await B.waitForTimeout(1600);
    await B.tap('[data-act=move]');
    await B.touchscreen.tap(...bt(...cell(4, 1)));
    await A.waitForTimeout(1600);
    // Desktop: emotes sit in the always-open side panel.
    await A.click('.emote-tray.docked button.emo >> nth=1');
    await B.waitForTimeout(500);
    await shot(B, 'phone-online');
  }

  if (only === 'all' || only === 'party') {
    const ctx = await ctxFor(b, { width: 390, height: 844 }, true, 'Alex');
    const p = await ctx.newPage();
    await p.goto(BASE + '/');
    await p.click('[data-act=hotseat]');
    await p.click('[data-seg=size] [data-v="4"]');
    for (let i = 0; i < 4; i++) await p.selectOption(`[data-type="${i}"]`, 'hard');
    await p.click('[data-act=go]');
    let danger = false;
    for (let i = 0; i < 800; i++) {
      await p.waitForTimeout(120);
      if (!danger && (await p.locator('.banner').count())) {
        const t = await p
          .locator('.banner')
          .first()
          .textContent()
          .catch(() => '');
        if (/ONE step/.test(t)) {
          await p.waitForTimeout(300); // let the pop-in settle
          if (await p.locator('.banner').count()) {
            await shot(p, 'phone-danger');
            danger = true;
          }
        }
      }
      if (await p.locator('.overlay').count()) break;
    }
    await p.waitForTimeout(650);
    await shot(p, 'phone-confetti');
    await p.waitForTimeout(1500);
    console.log('danger shot', danger);
  }
  await b.close();
})();
