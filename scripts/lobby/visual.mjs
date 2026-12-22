/* global window */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const output = 'lobby-results';
const listEntries = [
  {id: 'a', published: 1, names: ['GSP', 'Starlight'], moves: 44, ms: 116000, mode: 'quick', portraits: ['||140000', 'starlight-crown|1..starlight-wings..starlight-pal|']},
  {id: 'b', published: 2, names: ['Legacy', 'Classic'], moves: 22, ms: 76000, mode: 'friends'},
];
const classic = { hat: 'classic', wall: 'classic', dance: 'classic' };
const seat = (name, cos, empty = false) => ({
  name, cos, empty, bot: false, connected: !empty, takeover: false, timeouts: 0, undosLeft: 3,
});
const room = (seats) => ({
  code: 'ABCDE', size: seats.length, phase: 'lobby', matchmade: false, seats, hostSeat: 0,
  game: null, turnDeadline: null, now: Date.now(), rematch: [], spectators: 0,
  undo: null, undoable: null, listed: true,
});

let server, browser;
await mkdir(output, { recursive: true });
try {
  server = await createServer({
    server: { host: '127.0.0.1', port: 0, open: false, hmr: false }, logLevel: 'error',
  });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  for (const [label, width, height] of [['mobile', 390, 844], ['narrow', 320, 640], ['desktop', 1280, 900]]) {
    // Test with normal motion enabled: static avatars must never animate even here.
    const page = await browser.newPage({
      viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: 'no-preference',
      isMobile: label !== 'desktop', hasTouch: label !== 'desktop', serviceWorkers: 'block',
    });
    page.setDefaultTimeout(12000);
    const errors = [], apiRequests = [], sent = [];
    let sockets = 0, socket;
    page.on('pageerror', err => errors.push(err.message));
    try {
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.startsWith('/api/')) {
          apiRequests.push(url.pathname);
          if (url.pathname === '/api/community') return route.fulfill({json: {entries: listEntries, more: false}});
          return route.fulfill({ status: 503, contentType: 'application/json', body: 'null' });
        }
        return route.continue();
      });
      const seats = [
        seat('GSP', { ...classic, skin: 'gojo' }),
        seat('Starlight', { ...classic, hat: 'starlight-crown', wings: 'starlight-wings', pet: 'starlight-pal' }),
        seat('Orbit', { ...classic, aura: 'orbit-blue' }),
        seat('Open seat', undefined, true),
      ];
      await page.routeWebSocket('**/api/rooms/ABCDE/ws?*', ws => {
        socket = ws;
        sockets++;
        ws.onMessage(msg => sent.push(msg));
        ws.send(JSON.stringify({ t: 'welcome', seat: 0, room: room(seats) }));
      });
      await page.goto(origin + '/?room=ABCDE', { waitUntil: 'domcontentloaded' });
      const prompt = page.locator('dialog.nickname-dialog');
      await prompt.waitFor();
      assert.equal(sockets, 0);
      await prompt.getByRole('textbox').fill('GSP');
      await prompt.getByRole('button', { name: "Let's Play!" }).click();
      await page.locator('.seat').first().waitFor();
      const portraits = page.locator('.seat .static-avatar');
      assert.equal(await portraits.count(), 3);
      assert.equal(await portraits.nth(0).locator('svg').getAttribute('data-skin'), 'gojo');
      assert.equal(await portraits.nth(1).locator('svg').getAttribute('data-hat'), 'starlight-crown');
      assert.equal(await portraits.nth(1).locator('.wd-pet').count(), 1);
      assert.equal(await portraits.nth(1).locator('.wd-wings').count(), 1);
      assert.equal(await portraits.nth(2).locator('.jfx-spin').count(), 1);
      assert.equal(await page.locator('.seat.empty .avatar.c3').count(), 1);
      const expectedSize = width <= 420 ? 34 : 40;
      for (const portrait of await portraits.all()) {
        const metrics = await portrait.evaluate(node => ({
          width: node.clientWidth, height: node.clientHeight,
          static: [node, ...node.querySelectorAll('*')].every(el => window.getComputedStyle(el).animationName === 'none'),
          image: !!node.querySelector('img, image'),
          overflow: window.getComputedStyle(node).overflow,
        }));
        assert.deepEqual(metrics, { width: expectedSize, height: expectedSize, static: true, image: false, overflow: 'hidden' });
      }
      const overflow = await page.locator('.seats').evaluate(node => node.scrollWidth - node.clientWidth);
      assert.ok(overflow <= 1, 'Seats must fit the viewport');
      await page.screenshot({ path: output + '/' + label + '-four.png', animations: 'disabled' });
      // An ordinary room broadcast updates the portrait; no extra messages or API calls from rendering.
      const requestCount = apiRequests.length;
      const sentCount = sent.length;
      socket.send(JSON.stringify({ t: 'room', room: room([seat('GSP', { ...classic, skin: 'lava' }), seat('Open seat', undefined, true)]) }));
      await page.waitForFunction(() => window.document.querySelectorAll('.seat').length === 2);
      assert.equal(await page.locator('.static-avatar svg').getAttribute('data-skin'), 'lava');
      assert.equal(await page.locator('.seat.empty .avatar.c1').count(), 1);
      await page.screenshot({ path: output + '/' + label + '-two.png', animations: 'disabled' });
      socket.send(JSON.stringify({ t: 'room', room: room([seat('Classic', classic), seat('Legacy', undefined)]) }));
      await page.waitForFunction(() => window.document.querySelector('.seat .name')?.textContent.includes('Classic'));
      assert.equal(await portraits.count(), 0);
      assert.equal(await page.locator('.seat .avatar').count(), 2);
      assert.equal(sockets, 1);
      assert.equal(apiRequests.length, requestCount);
      assert.equal(sent.length, sentCount);
      await page.locator('.toprow [data-act=back]').click();
      await page.locator('[data-act=replays]').waitFor();
      await page.waitForFunction(() => window.history.state?.qpBack !== true);
      await page.locator('[data-act=replays]').click();
      await page.getByRole('button', {name: 'Community Replays'}).click();
      await page.locator('.replay-list article').first().waitFor();
      assert.equal(await page.locator('.replay-list article').count(), 2);
      assert.equal(await page.locator('.lineup .static-avatar').count(), 2);
      assert.equal(await page.locator('.lineup .static-avatar svg').first().getAttribute('data-skin'), 'gojo');
      assert.equal(await page.locator('.lineup .static-avatar svg').nth(1).getAttribute('data-hat'), 'starlight-crown');
      assert.equal(await page.locator('.replay-list article').nth(1).locator('.avatar').count(), 2);
      assert.equal(apiRequests.filter(p => p.startsWith('/api/community')).length, 1);
      assert.ok(await page.locator('.lineup .static-avatar').first().evaluate(node =>
        [node, ...node.querySelectorAll('*')].every(el => window.getComputedStyle(el).animationName === 'none')));
      await page.screenshot({ path: output + '/' + label + '-community.png', animations: 'disabled' });
      assert.equal(apiRequests.filter(p => p.startsWith('/api/community')).length, 1);
      assert.deepEqual(errors, [], 'Uncaught browser errors');
      console.log('Lobby static cosmetics ' + label + ': passed');
    } catch (error) {
      await page.screenshot({ path: output + '/' + label + '-failure.png' }).catch(() => {});
      throw new Error('Lobby ' + label + ': ' + error.message + '; browser errors: ' + errors.join('; '), { cause: error });
    } finally { await page.close(); }
  }
} finally {
  await browser?.close();
  await server?.close();
}
