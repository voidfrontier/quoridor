/* global window */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const output = 'journey-results';
const originOnly = (url, origin) => new URL(url).origin === origin;
const readProgress = () => JSON.parse(window.localStorage.getItem('qp.progress') ?? '{}');

async function noOverflow(page, selectors) {
  for (const selector of selectors) {
    const el = page.locator(selector);
    const size = await el.evaluate(node => ({
      scroll: node.scrollWidth, client: node.clientWidth,
    }));
    assert.ok(size.scroll <= size.client + 1,
      `${selector}: horizontal overflow (${size.scroll} > ${size.client})`);
  }
}

async function openJourney(page) {
  const chip = page.locator('.journey-chip');
  await chip.click();
  await page.getByRole('dialog', { name: /Daily Journey/ }).waitFor();
  assert.equal(await chip.getAttribute('aria-expanded'), 'true');
  assert.equal(await page.locator('#app').evaluate(el => el.inert), true);
  await page.waitForFunction(() => window.document.activeElement?.matches('.journey-close'));
  await noOverflow(page, ['.journey-card', '.journey-collection']);
  const box = await page.locator('.journey-card').boundingBox();
  const viewport = page.viewportSize();
  assert.ok(box && box.x >= -1 && box.x + box.width <= viewport.width + 1,
    `Dialog exceeds viewport: ${JSON.stringify(box)}`);
  assert.ok(box.y >= -1 && box.y + box.height <= viewport.height + 1,
    `Dialog exceeds viewport vertically: ${JSON.stringify(box)}`);
  assert.equal(await page.locator('.journey-milestones .journey-art svg').count(), 3);
  for (const tile of await page.locator('.journey-milestone').all()) {
    const art = await tile.locator('.journey-art svg').boundingBox();
    const label = await tile.locator('strong').boundingBox();
    assert.ok(art && label && art.y + art.height <= label.y + 1, 'Collectible art must not overlap its label');
  }
  assert.equal(await page.locator('.journey-quests .journey-quest').count(), 3);
}

async function closeJourney(page) {
  await page.keyboard.press('Escape');
  await page.locator('.journey-overlay').waitFor({ state: 'detached' });
  assert.equal(await page.locator('.journey-chip').getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator('#app').evaluate(el => el.inert), false);
  await page.waitForFunction(() => window.document.activeElement?.matches('.journey-chip'));
  // Closing the dialog also unwinds the PWA history guard asynchronously.
  // Wait for the traversal before reloading or opening another dialog.
  await page.waitForFunction(() => window.history.state?.qpBack !== true);
}

async function screenshot(page, label) {
  await page.screenshot({ path: `${output}/${label}.png`, animations: 'disabled' });
}

async function visit(page, origin) {
  // Vite serves local modules only. Mock app API requests in-browser, and block
  // all external origins (including remote analytics/fonts) and service workers.
  await page.route('**/*', route => {
    const url = route.request().url();
    if (!originOnly(url, origin)) return route.abort();
    if (new URL(url).pathname.startsWith('/api/')) {
      return route.fulfill({ status: 503, contentType: 'application/json', body: 'null' });
    }
    return route.continue();
  });
  if (page.routeWebSocket) await page.routeWebSocket('**/*', socket => socket.close());
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.locator('.journey-chip').waitFor();
}

async function freshCheckin(page) {
  await page.waitForFunction(() => {
    const saved = JSON.parse(window.localStorage.getItem('qp.progress') ?? '{}');
    return saved.xp === 5 && !!saved.journey?.day;
  });
  await openJourney(page);
  assert.match(await page.locator('.journey-extra').innerText(), /Daily check-in[\s\S]*\+5 XP earned/);
  const reveal = page.locator('.journey-reveal-btn');
  await reveal.click();
  await page.locator('.journey-revealed').waitFor();
  assert.match(await page.locator('.journey-revealed').innerText(), /already added to your progress/);
  const first = await page.evaluate(readProgress);
  assert.equal(first.xp, 5);
  assert.equal(first.journey.pendingRewards.length, 0);
  await closeJourney(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('.journey-chip').waitFor();
  await openJourney(page);
  assert.equal(await page.locator('.journey-reveal-btn').isVisible(), false);
  assert.equal((await page.evaluate(readProgress)).xp, 5);
  await closeJourney(page);
}

async function seedJourney(page) {
  // Generate the fixture using the real engine rather than hardcoding quest
  // progress, so the rotation/date rules remain represented correctly.
  return page.evaluate(async () => {
    const { checkIn, cleanJourney, localDayKey, recordJourneyMatch } = await import('/src/shared/daily-journey.ts');
    const now = new Date();
    let state = cleanJourney(null);
    let xp = 0;
    for (let offset = 7; offset >= 0; offset--) {
      const day = localDayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset));
      const check = checkIn(state, day);
      state = check.state;
      xp += check.rewards.reduce((total, r) => total + r.xp, 0);
      for (let i = 0; i < 3; i++) {
        const update = recordJourneyMatch(state, day, {
          id: `fixture:${day}:${i}`, mode: 'bot', won: true, players: 4, botLevel: 'champion', rounds: 12,
        });
        state = update.state;
        xp += update.rewards.reduce((total, r) => total + r.xp, 0);
      }
    }
    window.localStorage.setItem('qp.progress', JSON.stringify({
      ...JSON.parse(window.localStorage.getItem('qp.progress') ?? '{}'),
      xp, winDay: localDayKey(now), journey: state,
    }));
    return { xp, journeyDays: state.journeyDays };
  });
}

let server;
let browser;
await mkdir(output, { recursive: true });
try {
  server = await createServer({
    server: { host: '127.0.0.1', port: 0, open: false, hmr: false },
    logLevel: 'error',
  });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });

  for (const [name, width, height] of [['mobile', 390, 844], ['narrow', 320, 640], ['desktop', 1280, 900]]) {
    const page = await browser.newPage({
      viewport: { width, height }, deviceScaleFactor: 1,
      reducedMotion: 'reduce', isMobile: name !== 'desktop', hasTouch: name !== 'desktop',
      serviceWorkers: 'block',
    });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.setDefaultTimeout(12000);
    try {
      await visit(page, origin);
      await page.waitForFunction(() => JSON.parse(window.localStorage.getItem('qp.progress') ?? '{}').xp === 5);
      if (name === 'mobile') await freshCheckin(page);
      const fixture = await seedJourney(page);
      assert.equal(fixture.journeyDays, 8);
      await page.reload({ waitUntil: 'domcontentloaded' });
      const chip = page.locator('.journey-chip');
      await chip.waitFor();
      await page.waitForFunction(() => /3\/3 quests/.test(window.document.querySelector('.journey-chip')?.textContent ?? ''));
      assert.equal((await page.evaluate(readProgress)).xp, fixture.xp);
      await chip.scrollIntoViewIfNeeded();
      await noOverflow(page, ['.screen.menu', '.journey-chip']);
      await screenshot(page, `${name}-home`);
      await openJourney(page);
      assert.equal(await page.locator('.journey-milestone.unlocked').count(), 1);
      assert.match(await page.locator('.journey-collection').innerText(), /Starlight Pal[\s\S]*Unlocked/);
      await screenshot(page, `${name}-dialog`);
      await page.locator('.journey-collection').scrollIntoViewIfNeeded();
      await screenshot(page, `${name}-collection`);
      // Keyboard trap wraps from header close to footer Done and back.
      await page.locator('.journey-close').focus();
      await page.keyboard.press('Shift+Tab');
      await page.waitForFunction(() => window.document.activeElement?.textContent?.trim() === 'Done');
      await page.keyboard.press('Tab');
      await page.waitForFunction(() => window.document.activeElement?.matches('.journey-close'));
      await closeJourney(page);
      assert.deepEqual(errors, [], 'Uncaught browser errors');
      console.log(`Daily Journey ${name} ${width}x${height}: passed`);
    } catch (error) {
      await screenshot(page, `${name}-failure`).catch(() => {});
      throw new Error(`Daily Journey ${name}: ${error.message}; browser errors: ${errors.join('; ')}`, { cause: error });
    } finally {
      await page.close();
    }
  }
} finally {
  await browser?.close();
  await server?.close();
}
