// Records a full 4-player game between hard bots as docs/media/gameplay.gif.
// Playwright's fake clock advances the page exactly 1/15 s between screenshots, so the
// clip plays at real speed no matter how slow rendering is. Needs ffmpeg and a running
// server (default http://localhost:8787, override with BASE_URL).
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Playwright is resolved like a CommonJS package so a globally installed copy works too.
const { chromium } = createRequire(import.meta.url)('playwright');
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const BASE = process.env.BASE_URL || 'http://localhost:8787';
const OUT = process.env.OUT_DIR || path.join(__dirname, '../../docs/media');
const FPS = 15;
const W = 1280,
  H = 720;

(async () => {
  const frames = fs.mkdtempSync(path.join(os.tmpdir(), 'qp-frames-'));
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: W, height: H } });
  await ctx.addInitScript(() => {
    localStorage.setItem('qp.whatsnew.seen', '999.0.0');
    localStorage.setItem('qp.sfx', '0');
  });
  const p = await ctx.newPage();
  await p.clock.install();
  await p.goto(BASE + '/');
  await p.click('[data-act=hotseat]');
  await p.click('[data-seg=size] [data-v="4"]');
  for (let i = 0; i < 4; i++) await p.selectOption(`[data-type="${i}"]`, 'hard');
  await p.click('[data-act=go]');

  let t = 0,
    n = 0,
    overAt = 0;
  while (t < 180_000) {
    await p.clock.runFor(1000 / FPS);
    t += 1000 / FPS;
    await p.screenshot({
      path: path.join(frames, `f${String(n++).padStart(5, '0')}.jpg`),
      type: 'jpeg',
      quality: 85,
    });
    if (!overAt && (await p.locator('.overlay').count())) overAt = t;
    if (overAt && t - overAt > 3500) break;
  }
  await b.close();
  console.log(`captured ${n} frames (${(t / 1000).toFixed(1)}s of game time)`);

  // Skip the first frames (canvas warming up), crop the empty control column, and
  // build an optimised palette GIF.
  fs.mkdirSync(OUT, { recursive: true });
  const filter =
    'crop=1000:720:0:0,fps=12,scale=640:-1:flags=lanczos,split[a][b];' +
    '[a]palettegen=max_colors=80:stats_mode=diff[p];' +
    '[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle';
  execFileSync(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-y',
      '-framerate',
      String(FPS),
      '-start_number',
      '4',
      '-i',
      path.join(frames, 'f%05d.jpg'),
      '-vf',
      filter,
      path.join(OUT, 'gameplay.gif'),
    ],
    { stdio: 'inherit' },
  );
  fs.rmSync(frames, { recursive: true, force: true });
  console.log('wrote', path.join(OUT, 'gameplay.gif'));
})();
