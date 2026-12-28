/* global document, requestAnimationFrame, window */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import { createServer } from 'vite';

const update = process.argv.includes('--update');
if (update && process.env.CI) throw Error('Baseline updates are local only');
const baseline = 'test/wardrobe-images';
const results = 'wardrobe-results';
const failures = [];
const candidates = new Map();
const scenes = [
  ['classic', '', 0, ['classic', '', '', '', '', '', '']],
  ['yuta', '', 0, ['yuta-hair', 'yuta-uniform', 'yuta-katana', 'yuta-eyes', '', '', '']],
  ['dragon', 'wiggle', 0, ['dragon', 'scarf', 'feather', 'blush', 'jellypal', 'galaxy-skin', 'cosmic']],
  ['melt', 'meltdown', 315, ['prism-tiara', '', '', '', '', 'lava', 'flame']],
  ['deku', '', 0, ['classic', '', '', '', '', 'deku', '']],
  ['bakugo', '', 0, ['classic', '', '', '', '', 'bakugo', '']],
  ['all-might', '', 0, ['classic', '', '', '', '', 'all-might', '']],
  ['geto', '', 0, ['classic', '', '', '', '', 'geto', '']],
  ['gojo', 'levitate', 450, ['classic', '', '', '', '', 'gojo', 'orbit-blue']],
  ['sukuna', 'crosscut', 220, ['classic', '', '', '', '', 'sukuna', 'rift-red']],
];
async function compare(id, bytes) {
  const path = baseline + '/' + id + '.png';
  const actual = PNG.sync.read(bytes);
  if (!actual.data.some((v, i) => i % 4 !== 3 && v < 170)) throw Error('Empty renderer: ' + id);
  if (update) {
    candidates.set(path, bytes);
    return;
  }
  const reference = await readFile(path).catch((err) => {
    if (err.code !== 'ENOENT') throw err;
  });
  const expected = reference && PNG.sync.read(reference);
  const { width, height } = actual;
  const diff = new PNG({ width, height });
  let changed = 0;
  if (expected?.width === width && expected.height === height) {
    for (let i = 0; i < actual.data.length; i += 4) {
      const mismatch = [0, 1, 2, 3].some((c) => Math.abs(actual.data[i + c] - expected.data[i + c]) > 24);
      if (mismatch) changed++;
      diff.data.set(mismatch ? [255, 0, 80, 255] : [240, 240, 240, 255], i);
    }
    if (changed <= width * height * 0.002) return;
    await writeFile(results + '/' + id + '.diff.png', PNG.sync.write(diff));
  }
  await writeFile(results + '/' + id + '.actual.png', bytes);
  failures.push(id + ' ' + (changed ? changed + ' pixels' : 'missing or resized baseline'));
}
await mkdir(update ? baseline : results, { recursive: true });
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, open: false, hmr: false },
  logLevel: 'error',
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({
    viewport: { width: 1100, height: 850 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  });
  page.on('pageerror', (e) => failures.push(e.message));
  await page.goto(server.resolvedUrls.local[0] + 'review/');
  await page.waitForSelector('#svg svg');
  const frame = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
    );
  await frame();
  if (
    (await page.locator('#pause').innerText()) !== 'Putar' ||
    (await page.locator('#seek').inputValue()) !== '0'
  )
    throw Error('Reduced motion should start paused');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addStyleTag({
    content:
      '#pixi,#svg{width:184px!important;height:248px!important;background:white} #svg * {animation:none!important}',
  });
  for (const [name, dance, t, items] of scenes) {
    await page.evaluate(
      ({ dance, t, items }) => {
        const set = (select, value) => {
          select.value = value;
          if (select.selectedIndex < 0) throw Error('Missing review option ' + value);
        };
        const selects = document.querySelectorAll('form select');
        [0, 2, 3, 4, 5, 6, 7].forEach((index, i) => set(selects[index], items[i]));
        set(document.querySelector('#dance'), dance);
        // Fix only the pawn's random starting phase while the review rebuilds it.
        const random = Math.random;
        try {
          Math.random = () => 0.25;
          document.querySelector('form').dispatchEvent(new window.Event('change'));
        } finally {
          Math.random = random;
        }
        const seek = document.querySelector('#seek');
        seek.value = String(t);
        seek.dispatchEvent(new window.Event('input'));
      },
      { dance, t, items },
    );
    await frame();
    for (const renderer of ['pixi', 'svg']) {
      const bytes = await page.locator('#' + renderer).screenshot();
      await compare(name + '-' + renderer, bytes);
    }
  }
  // Exercise the real board caps and reduced-motion gates independently of screenshots.
  await page.evaluate(async () => {
    const { BoardView } = await import('/src/client/game/board.ts');
    const { newGame } = await import('/src/shared/rules.ts');
    window.localStorage.setItem('qp.wardrobe.v1', JSON.stringify({ aura: true, trails: true }));
    const host = document.body.appendChild(document.createElement('div'));
    host.style.cssText = 'width:600px;height:600px';
    const board = new BoardView(host, {});
    try {
      board.setLooks(
        Array.from({ length: 4 }, (_, i) => ({
          hat: ['classic', 'mochi-crown', 'moon-bunny', 'strawberry'][i],
          wall: 'classic',
          dance: 'levitate',
          aura: ['cosmic', 'ribbon', 'love', 'cosmic'][i],
          trail: ['rainbow', 'paws', 'cotton', 'rainbow'][i],
          victory: 'hearts',
        })),
      );
      await board.sync(newGame(4));
      for (let i = 0; i < 32; i++) {
        for (const pawn of board.pawns) {
          pawn.moving = true;
          pawn.nextTrail = 0;
        }
        board.tick(16);
      }
      if (board.trails.layer.children.length !== 16) throw Error('Expected a full 16-particle trail pool');
      for (const pawn of board.pawns) pawn.moving = false;
      for (let i = 0; i < 80; i++) board.tick(16);
      if (board.trails.layer.children.length) throw Error('Trail leak');
      board.celebrate(0);
      if (!board.fx.live.some(p => p.shape === 'heart')) throw Error('Missing victory hearts');
      window.checkBoard = board;
    } catch (e) {
      board.destroy();
      throw e;
    }
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await frame();
  await page.evaluate(() => {
    const board = window.checkBoard;
    try {
      if (!board.reducedMotion.matches) throw Error('Missing reduced motion preference');
      for (const pawn of board.pawns) {
        pawn.moving = true;
        pawn.nextTrail = 0;
      }
      board.tick(16);
      if (board.trails.layer.children.length) throw Error('Reduced motion emitted trails');
    } finally {
      board.destroy();
      delete window.checkBoard;
    }
  });
  if (failures.length) throw Error(failures.join('\n') + '\nInspect ' + results);
  for (const [path, bytes] of candidates) await writeFile(path, bytes);
  console.log(
    (update ? 'Updated ' : 'Verified ') +
      scenes.length * 2 +
      ' images, four-player trails and reduced motion',
  );
} finally {
  await browser?.close();
  await server.close();
}
