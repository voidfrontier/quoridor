import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const output = process.env.TEAM_HINTS_OUTPUT || 'team-hints-results';
const classic = { hat: 'classic', wall: 'classic', dance: 'classic' };
const seat = name => ({
  name, cos: classic, bot: false, connected: true, empty: false, takeover: false, timeouts: 0, undosLeft: 3,
});
const marks = [
  { seat: 0, target: { type: 'wall', x: 3, y: 2, o: 'h' } },
  { seat: 0, target: { type: 'wall', x: 5, y: 4, o: 'v' } },
  { seat: 0, target: { type: 'move', x: 2, y: 5 } },
  { seat: 2, target: { type: 'pawn', seat: 1 } },
  { seat: 2, target: { type: 'wall', x: 3, y: 2, o: 'h' } },
];

let server, browser;
await mkdir(output, { recursive: true });
try {
  server = await createServer({
    server: { host: '127.0.0.1', port: 0, open: false, hmr: false }, logLevel: 'error',
  });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  const { newGame } = await server.ssrLoadModule('/src/shared/rules.ts');
  const game = newGame(4, 'Opposite');
  game.turn = 1;
  const room = {
    code: 'ABCDE', size: 4, phase: 'playing', battle: 'Opposite', matchmade: false,
    seats: ['Ruby', 'Sky', 'Mint', 'Sunny'].map(seat),
    hostSeat: 0, game, roundId: '00000000-0000-4000-8000-000000000001',
    turnDeadline: null, now: Date.now(), rematch: [], spectators: 0,
    undo: null, undoable: null, listed: true,
  };
  browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: ['--enable-unsafe-swiftshader'],
  });
  for (const [name, width, height, reducedMotion] of [
    ['mobile', 390, 844, 'no-preference'],
    ['narrow', 320, 640, 'reduce'],
    ['desktop', 1280, 900, 'no-preference'],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height }, deviceScaleFactor: 1, reducedMotion,
      isMobile: name !== 'desktop', hasTouch: name !== 'desktop', serviceWorkers: 'block',
    });
    const errors = [], sent = [];
    let socket;
    page.on('pageerror', err => errors.push(err.message));
    try {
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 503, contentType: 'application/json', body: 'null' });
        return route.continue();
      });
      await page.routeWebSocket('**/api/rooms/ABCDE/ws?*', ws => {
        socket = ws;
        ws.onMessage(message => sent.push(JSON.parse(String(message))));
        ws.send(JSON.stringify({ t: 'welcome', seat: 2, room }));
      });
      await page.goto(origin + '/?room=ABCDE', { waitUntil: 'domcontentloaded' });
      const prompt = page.locator('dialog.nickname-dialog');
      await prompt.waitFor();
      await prompt.getByRole('textbox').fill('Mint');
      await prompt.getByRole('button', { name: "Let's Play!" }).click();
      await page.locator('.boardwrap canvas').waitFor();
      await page.getByRole('button', { name: 'Ping', exact: true }).waitFor();
      await page.waitForTimeout(750);
      assert.ok(socket, 'Team game must be connected to the mock room');
      const count = sent.filter(m => m.t === 'mark').length;
      socket.send(JSON.stringify({ t: 'marks', marks }));
      await page.waitForTimeout(250);
      await page.screenshot({ path: output + '/' + name + '-arrival.png' });
      await page.waitForTimeout(1800);
      await page.screenshot({ path: output + '/' + name + '-steady.png' });
      socket.send(JSON.stringify({ t: 'marks', marks: [] }));
      await page.waitForTimeout(250);
      await page.screenshot({ path: output + '/' + name + '-cleared.png' });
      assert.equal(sent.filter(m => m.t === 'mark').length, count, 'Rendering marks must not send them again');
      assert.deepEqual(errors, []);
      console.log(name, 'received, rendered and cleared marks without a client error or extra mark message');
    } finally {
      await page.close();
    }
  }
} finally {
  await browser?.close();
  await server?.close();
}
