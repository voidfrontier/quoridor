/* global window */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const output = 'wardrobe-equip-results';
const progress = () => JSON.parse(window.localStorage.getItem('qp.progress') ?? '{}');
const locker = () => JSON.parse(window.localStorage.getItem('qp.wardrobe.v1') ?? '{}');
const tile = (page, id) => page.locator(`.wd-grid [data-id="${id}"]`);
const dialog = page => page.getByRole('dialog', { name: /Wardrobe/ });
async function open(page) {
  await page.locator('.xp-chip').click();
  await dialog(page).waitFor();
}
async function expectEquipped(page, id) {
  await tile(page, id).locator('.wd-equipped').waitFor();
  assert.equal(await tile(page, id).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.wd-grid .wd-tile.on').count(), 1);
}
async function shot(page, name) {
  await page.screenshot({ path: `${output}/${name}.png`, animations: 'disabled' });
}
let server, browser;
await mkdir(output, { recursive: true });
try {
  server = await createServer({
    server: { host: '127.0.0.1', port: 0, open: false, hmr: false }, logLevel: 'error',
  });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  const { xpForLevel } = await server.ssrLoadModule('/src/shared/cosmetics.ts');
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  for (const [label, width, height] of [['mobile', 390, 844], ['narrow', 320, 640], ['desktop', 1280, 900]]) {
    const page = await browser.newPage({
      viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: 'reduce',
      isMobile: label !== 'desktop', hasTouch: label !== 'desktop', serviceWorkers: 'block',
    });
    const errors = [], api = [];
    page.on('pageerror', e => errors.push(e.message));
    try {
      await page.addInitScript(xp => {
        if (!window.localStorage.getItem('qp.progress')) window.localStorage.setItem('qp.progress',
          JSON.stringify({ xp, hat: 'classic', wall: 'classic', dance: 'classic', winDay: '', fresh: [] }));
      }, xpForLevel(6));
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.startsWith('/api/')) {
          api.push(url.pathname);
          return route.fulfill({ status: 503, contentType: 'application/json', body: 'null' });
        }
        return route.continue();
      });
      await page.goto(origin, { waitUntil: 'domcontentloaded' });
      await page.locator('.xp-chip').waitFor();
      await open(page);
      await expectEquipped(page, 'classic');
      assert.equal(await page.locator('.wd-actions [data-act=equip]').count(), 0);
      // Ignore the menu's independent presence heartbeat and lazy Hall overview.
      const wardrobeRequests = () => api.filter(path => path !== '/api/presence' && path !== '/api/hall-of-fame').length;
      const count = wardrobeRequests();
      await tile(page, 'yuta-hair').click();
      await expectEquipped(page, 'yuta-hair');
      assert.equal((await page.evaluate(progress)).hat, 'yuta-hair');
      const feedback = page.locator('.wd-feedback');
      await feedback.waitFor();
      assert.match(await feedback.innerText(), /Yuta Hair equipped/);
      assert.equal(await feedback.getByRole('button', { name: 'Undo' }).isVisible(), true);
      const box = await feedback.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1 && box.y + box.height <= height + 1);
      await shot(page, label + '-equipped');
      await feedback.getByRole('button', { name: 'Undo' }).click();
      await expectEquipped(page, 'classic');
      assert.equal((await page.evaluate(progress)).hat, 'classic');
      await tile(page, 'yuta-hair').click();
      await expectEquipped(page, 'yuta-hair');

      await tile(page, 'dragon').click();
      assert.match(await page.locator('.wd-note').innerText(), /Preview only.*Level 30/);
      assert.equal((await page.evaluate(progress)).hat, 'yuta-hair');
      assert.equal(await tile(page, 'dragon').getAttribute('aria-pressed'), 'false');
      assert.equal(await tile(page, 'dragon').locator('.wd-equipped').count(), 0);
      await shot(page, label + '-locked-preview');
      await page.getByRole('button', { name: 'Back to outfit' }).click();
      await expectEquipped(page, 'yuta-hair');

      await page.locator('[data-tab=aura]').click();
      await tile(page, 'orbit-blue').click();
      await expectEquipped(page, 'orbit-blue');
      assert.equal((await page.evaluate(locker)).aura, true);
      await feedback.getByRole('button', { name: 'Undo' }).click();
      await expectEquipped(page, 'none');
      assert.equal((await page.evaluate(locker)).aura, false);
      await tile(page, 'orbit-blue').click();
      await expectEquipped(page, 'orbit-blue');
      await tile(page, 'none').click();
      await expectEquipped(page, 'none');
      await feedback.getByRole('button', { name: 'Undo' }).click();
      await expectEquipped(page, 'orbit-blue');
      assert.equal((await page.evaluate(progress)).aura, 'orbit-blue');

      await page.locator('[data-tab=emote]').click();
      const before = await page.evaluate(progress);
      await page.locator('.wd-grid .wd-tile:not(.locked)').first().click();
      assert.equal(await page.locator('.wd-grid .wd-tile.on').count(), 0);
      const after = await page.evaluate(progress);
      assert.equal(before.hat, after.hat);
      assert.equal(before.aura, after.aura);
      assert.equal(wardrobeRequests(), count, 'wardrobe selection/undo must not create extra API calls');

      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await dialog(page).waitFor({ state: 'detached' });
      // The PWA back guard removes its history entry asynchronously on dialog close.
      // A reload racing that traversal can be aborted even though equip persisted.
      await page.waitForFunction(() => window.history.state?.qpBack !== true);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await open(page);
      await expectEquipped(page, 'yuta-hair');
      assert.equal((await page.evaluate(progress)).aura, 'orbit-blue');
      for (const selector of ['.wardrobe .card', '.wd-grid', '.wd-instruction']) {
        const overflow = await page.locator(selector).evaluate(el => el.scrollWidth - el.clientWidth);
        assert.ok(overflow <= 1, `${selector} overflows horizontally by ${overflow}px`);
      }
      assert.deepEqual(errors, []);
      console.log(label, 'one-tap equip, locked preview, Undo, optional effect and reload passed');
    } finally { await page.close(); }
  }
} finally {
  await browser?.close();
  await server?.close();
}
