// Run after npm run build with Playwright Chromium installed. No production traffic.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const html = readFileSync('dist/index.html', 'utf8');
const entry = html.match(/src="(\/assets\/index-[^"]+\.js)"/)[1];
const browser = await chromium.launch();
try {
  for (const width of [375, 1280, 768]) {
    const transient = width === 768;
    const page = await browser.newPage({ viewport: { width, height: 760 } });
    page.setDefaultTimeout(8000);
    let loads = 0;
    let bad = true;
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'localhost') return route.abort();
      if (url.pathname === '/setup')
        return route.fulfill({ contentType: 'text/html', body: '<html></html>' });
      if (url.pathname === '/') {
        loads++;
        return route.fulfill({ contentType: 'text/html', body: html });
      }
      if (url.pathname === entry && bad && (!transient || loads === 1))
        return route.fulfill({ contentType: 'text/html', body: html });
      if (url.pathname.startsWith('/assets/')) return route.fulfill({ path: 'dist' + url.pathname });
      return route.abort();
    });
    await page.goto('http://localhost/setup');
    await page.evaluate(async (path) => {
      globalThis.localStorage.setItem('qp.name', 'Test Player');
      const cache = await globalThis.caches.open('qp-test');
      await cache.put(path, new Response('fallback', { headers: { 'content-type': 'text/html' } }));
      await cache.put(
        '/assets/good.js',
        new Response('ok', { headers: { 'content-type': 'text/javascript' } }),
      );
    }, entry);
    await page.goto('http://localhost/?source=test#keep', { waitUntil: 'commit' });
    if (transient) {
      await page.locator('[data-act="friends"]').waitFor();
      assert.equal(loads, 2);
      assert.deepEqual(
        await page.evaluate(async () => ({
          name: globalThis.localStorage.getItem('qp.name'),
          files: (await (await globalThis.caches.open('qp-test')).keys()).map(
            (req) => new URL(req.url).pathname,
          ),
        })),
        { name: 'Test Player', files: ['/assets/good.js'] },
      );
      await page.close();
      continue;
    }
    await page.waitForFunction(
      () =>
        globalThis.performance.getEntriesByType('navigation')[0].type === 'reload' &&
        globalThis.document.querySelector('#boot-error')?.open,
    );
    await page.waitForTimeout(350);
    assert.equal(loads, 2);
    const path = join(tmpdir(), 'qp-retry-' + width + '.png');
    await page.screenshot({ path });
    console.log(path);
    bad = false;
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.locator('[data-act="friends"]').waitFor();
    assert.equal(loads, 3);
    assert.equal(page.url(), 'http://localhost/?source=test#keep');
    await page.close();
  }
} finally {
  await browser.close();
}
