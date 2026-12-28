/* global document, window, requestAnimationFrame, cancelAnimationFrame */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const output = process.env.BOARD_LAYOUT_OUTPUT || 'board-layout-results';
const classic = { hat: 'classic', wall: 'classic', dance: 'classic' };
const seat = name => ({
  name, cos: classic, bot: false, connected: true, empty: false, takeover: false, timeouts: 0, undosLeft: 3,
});

let server, browser;
await mkdir(output, { recursive: true });
try {
  server = await createServer({
    server: { host: '127.0.0.1', port: 0, open: false, hmr: false }, logLevel: 'error',
  });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  const { newGame, pawnMoves, play } = await server.ssrLoadModule('/src/shared/rules.ts');
  browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: ['--enable-unsafe-swiftshader'],
  });

  for (const [name, width, height, n, premoves] of [
    ['mobile', 390, 844, 2, true],
    ['narrow', 320, 640, 4, true],
    ['no-premove', 320, 568, 2, false],
    ['desktop', 1280, 900, 2, true],
  ]) {
    const game = newGame(n, n === 4 ? 'Opposite' : undefined);
    const room = {
      code: 'ABCDE', size: n, phase: 'playing', battle: game.formation, matchmade: false,
      seats: ['Ruby', 'LongOpponentName', 'Mint', 'Sunny'].slice(0, n).map(seat),
      hostSeat: 0, game, roundId: '00000000-0000-4000-8000-000000000001',
      turnDeadline: null, now: Date.now(), rematch: [], spectators: 0,
      undo: null, undoable: null, listed: true,
    };
    const page = await browser.newPage({
      viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: 'no-preference',
      isMobile: name !== 'desktop', hasTouch: name !== 'desktop', serviceWorkers: 'block',
    });
    const errors = [], sent = [];
    let socket;
    page.on('pageerror', err => errors.push(err.message));
    try {
      await page.addInitScript(enabled => localStorage.setItem('qp.premoves', String(enabled)), premoves);
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 503, contentType: 'application/json', body: 'null' });
        return route.continue();
      });
      await page.routeWebSocket('**/api/rooms/ABCDE/ws?*', ws => {
        socket = ws;
        ws.onMessage(message => sent.push(JSON.parse(String(message))));
        ws.send(JSON.stringify({ t: 'welcome', seat: 0, room }));
      });
      await page.goto(origin + '/?room=ABCDE', { waitUntil: 'domcontentloaded' });
      const prompt = page.locator('dialog.nickname-dialog');
      await prompt.waitFor();
      await prompt.getByRole('textbox').fill('Ruby');
      await prompt.getByRole('button', { name: "Let's Play!" }).click();
      await page.locator('.boardwrap canvas').waitFor();
      await page.locator('.controls .seg').waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(750);
      assert.ok(socket);
      assert.equal(await page.locator('.planbar').isVisible(), premoves);

      // Sample the actual Pixi host AND backing canvas on every animation frame.
      // The host's changing height previously moved/resized the centered board.
      await page.evaluate(() => {
        const host = document.querySelector('.boardwrap');
        const canvas = host.querySelector('canvas');
        const samples = [];
        const measure = () => {
          const r = host.getBoundingClientRect();
          const c = canvas.getBoundingClientRect();
          samples.push([r.x, r.y, r.width, r.height, c.x, c.y, c.width, c.height, canvas.width, canvas.height]);
        };
        measure();
        let raf;
        const sample = () => { measure(); raf = requestAnimationFrame(sample); };
        raf = requestAnimationFrame(sample);
        window.stopBoardSamples = () => { cancelAnimationFrame(raf); measure(); return samples; };
      });
      await page.screenshot({ path: output + '/' + name + '-my-turn.png' });
      await page.locator('[data-act=wall]').click();
      await page.getByRole('button', { name: 'Rotate wall' }).waitFor();
      await page.locator('[data-act=move]').click();

      async function accepted(action = { type: 'move', ...pawnMoves(game, game.turn)[0] }) {
        const by = game.turn;
        assert.equal(play(game, by, action), null);
        room.undoable = by === 0 ? 0 : null;
        socket.send(JSON.stringify({ t: 'played', seat: by, a: action, auto: false, room }));
        await page.locator(`.pcard.turn[data-seat="${game.turn}"]`).waitFor();
        await page.waitForTimeout(160);
      }

      await accepted();
      await page.screenshot({ path: output + '/' + name + '-opponent-turn.png' });
      // While waiting there is a plan button; after starting a plan, exiting it
      // without a move must be possible and leave the board unchanged.
      if (premoves) {
        await page.getByRole('button', { name: 'Plan Next Moves' }).click();
        await page.getByRole('button', { name: 'Cancel', exact: true }).waitFor();
        // Add a legal premove through the actual touch/canvas entry point (seat 0,
        // unrotated board). The existing constants define the board geometry.
        if (name === 'mobile') {
          const projected = { ...game, turn: 0 };
          const next = pawnMoves(projected, 0)[0];
          const rect = await page.locator('.boardwrap canvas').boundingBox();
          const board = 34 * 2 + 9 * 78 + 8 * 20;
          const scale = Math.min(rect.width, rect.height) * .98 / board;
          await page.touchscreen.tap(
            rect.x + rect.width / 2 + (34 + 39 + next.x * 98 - board / 2) * scale,
            rect.y + rect.height / 2 + (34 + 39 + next.y * 98 - board / 2) * scale,
          );
          await page.getByRole('button', { name: 'Done Planning' }).waitFor();
          await page.screenshot({ path: output + '/' + name + '-editing.png' });
          await page.getByRole('button', { name: 'Done Planning' }).click();
          await page.getByRole('button', { name: 'Edit', exact: true }).waitFor();
          await page.getByRole('button', { name: 'Clear premoves' }).click();
        } else {
          await page.getByRole('button', { name: 'Cancel', exact: true }).click();
        }
      }
      for (let i = 1; i <= n; i++) await accepted();
      const samples = await page.evaluate(() => window.stopBoardSamples());
      assert.ok(samples.length >= 10, 'must sample board during animation');
      const drift = Math.max(...samples.map(sample => Math.max(...sample.map((value, i) => Math.abs(value - samples[0][i])))));
      console.log(name, samples.length, 'frames; maximum board/canvas drift:', drift, 'px');
      assert.ok(drift <= 1, `${name} board moved/resized by ${drift}px`);
      assert.deepEqual(errors, []);
      assert.equal(sent.filter(m => m.t === 'action').length, 0, 'editing/cancelling a premove must not submit an action');
    } finally {
      await page.close();
    }
  }
} finally {
  await browser?.close();
  await server?.close();
}
