import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';
import { purge, verify } from '../scripts/release/check-deploy.mjs';

const site = 'https://game.example';
const html = '<script src="/assets/app-123.js"></script><link href="/assets/style.css">';
const worker = "const VERSION = '1.2.3-abc';";
const response = (type, body = '') => new Response(body, { headers: { 'content-type': type } });
afterEach(() => vi.unstubAllGlobals());

it('purges only the five shell URLs in one request', async () => {
  const request = vi.fn(async () => Response.json({ success: true }));
  vi.stubGlobal('fetch', request);
  await purge(site, 'a'.repeat(32), 'dummy');
  expect(request).toHaveBeenCalledTimes(1);
  const [url, init] = request.mock.calls[0];
  expect(url).toMatch(/\/purge_cache$/);
  expect(init.method).toBe('POST');
  expect(JSON.parse(init.body)).toEqual({
    files: ['/', '/index.html', '/sw.js', '/manifest.webmanifest', '/whatsnew.json'].map(
      (path) => site + path,
    ),
  });
});

it('checks the current HTML, worker and startup MIME types including HTTP 200 fallbacks', async () => {
  const request = vi.fn(async (url) => {
    if (url.endsWith('/')) return response('text/html', html);
    if (url.endsWith('/sw.js')) return response('application/javascript', worker);
    return response(url.endsWith('.css') ? 'text/css' : 'text/javascript; charset=utf-8');
  });
  vi.stubGlobal('fetch', request);
  await verify(site, html, worker);
  expect(request).toHaveBeenCalledTimes(4);
  await expect(verify(site, html.replace('123', '456'), worker)).rejects.toThrow('HTML');
  await expect(verify(site, html, worker.replace('abc', 'xyz'))).rejects.toThrow('version');
  request
    .mockResolvedValueOnce(response('text/html', html))
    .mockResolvedValueOnce(response('text/javascript', worker))
    .mockResolvedValueOnce(response('text/html', html));
  await expect(verify(site, html, worker)).rejects.toThrow('text/html');
});

function loadWorker() {
  const listeners = {};
  const cache = { match: vi.fn(), delete: vi.fn(), put: vi.fn() };
  const fetch = vi.fn();
  const src = readFileSync('src/sw.template.js', 'utf8').replace('__SW_PRECACHE__', '["/assets/a.js"]');
  runInNewContext(src, {
    self: { registration: { active: true }, addEventListener: (name, fn) => (listeners[name] = fn) },
    location: { origin: site },
    URL,
    fetch,
    caches: { open: async () => cache },
  });
  return { listeners, cache, fetch };
}

it('rejects an HTML module during installation before writing the new cache', async () => {
  const { listeners, cache, fetch } = loadWorker();
  fetch.mockResolvedValue(response('text/html', html));
  let install;
  listeners.install({ waitUntil: (promise) => (install = promise) });
  await expect(install).rejects.toThrow('Invalid precache');
  expect(cache.put).not.toHaveBeenCalled();
});

it('evicts poisoned modules, never stores another HTML fallback and reuses valid JS offline', async () => {
  const { listeners, cache, fetch } = loadWorker();
  const request = new Request(site + '/assets/a.js');
  const get = () => new Promise((resolve) => listeners.fetch({ request, respondWith: resolve }));
  cache.match.mockResolvedValueOnce(response('text/html', html));
  fetch.mockResolvedValueOnce(response('text/html', html));
  await get();
  expect(cache.delete).toHaveBeenCalledWith(request);
  expect(cache.put).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce(response('text/javascript', 'ok'));
  await get();
  expect(cache.put).toHaveBeenCalledTimes(1);
  cache.match.mockResolvedValueOnce(response('application/javascript', 'cached'));
  expect(await (await get()).text()).toBe('cached');
  expect(fetch).toHaveBeenCalledTimes(2);
});
