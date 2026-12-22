import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';
import { checkDeployment, purge, verify } from '../scripts/release/check-deploy.mjs';

vi.mock('node:timers/promises', () => ({ setTimeout: async () => {} }));

const site = 'https://game.example';
const html = '<script src="/assets/app-123.js"></script><link href="/assets/style.css">';
const worker = "const VERSION = '1.2.3-abc';";
const response = (type, body = '') => new Response(body, { headers: { 'content-type': type } });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each(['Accepted', 'Skipped', 'Failed', 'Bad JS'])(
  'reports purge and verification independently: %s',
  async (scenario) => {
    const dir = mkdtempSync(join(tmpdir(), 'qp-summary-'));
    const summary = join(dir, 'summary.md');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const request = vi.fn(async (url) => {
      if (url.endsWith('/purge_cache')) return Response.json({ success: scenario !== 'Failed' });
      if (url.endsWith('/')) return response('text/html', html);
      if (url.endsWith('/sw.js')) return response('text/javascript', worker);
      if (url.endsWith('.css')) return response('text/css');
      return response(scenario === 'Bad JS' ? 'text/html' : 'text/javascript');
    });
    vi.stubGlobal('fetch', request);
    try {
      const run = checkDeployment(site, html, worker, {
        CLOUDFLARE_ZONE_ID: 'a'.repeat(32),
        CLOUDFLARE_PURGE_TOKEN: scenario === 'Skipped' ? '' : 'secret-token',
        GITHUB_STEP_SUMMARY: summary,
      });
      if (scenario === 'Bad JS') await expect(run).rejects.toThrow('text/html');
      else await run;
      const report = readFileSync(summary, 'utf8');
      const accepted = scenario === 'Accepted' || scenario === 'Bad JS';
      expect(report).toContain(
        accepted ? '✅ Accepted (5 URLs)' : scenario === 'Skipped' ? '⚠️ Skipped' : '❌ Failed',
      );
      expect(log.mock.calls.some(([line]) => line.includes('Cloudflare accepted'))).toBe(accepted);
      expect(report).toContain('| JavaScript | ' + (scenario === 'Bad JS' ? '❌ Failed' : '✅ Passed'));
      for (const name of ['HTML', 'Service worker', 'CSS'])
        expect(report).toContain('| ' + name + ' | ✅ Passed');
      expect(report + JSON.stringify([log.mock.calls, warn.mock.calls])).not.toContain('secret-token');
      expect(request).toHaveBeenCalledTimes(scenario === 'Bad JS' ? 13 : scenario === 'Skipped' ? 4 : 5);
    } finally {
      rmSync(dir, { recursive: true });
    }
  },
);

it.each([
  ['/', 'challenge', false, false, 1],
  ['/sw.js', 'challenge', false, false, 2],
  ['/assets/app-123.js', 'challenge', false, false, 4],
  ['/', '', false, true, 3],
  ['/', 'other', false, true, 3],
  ['/assets/app-123.js', 'challenge', true, true, 12],
])('handles 403 at %s (marker %s, bad CSS %s)', async (path, marker, badCss, fatal, calls) => {
  const dir = mkdtempSync(join(tmpdir(), 'qp-challenge-'));
  const summary = join(dir, 'summary.md');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const request = vi.fn(async (url) => {
    if (url === site + path)
      return new Response(html, {
        status: 403,
        headers: { 'Content-Type': 'text/html', 'Cf-Mitigated': marker },
      });
    if (url.endsWith('/')) return response('text/html', html);
    if (url.endsWith('/sw.js')) return response('text/javascript', worker);
    return response(badCss ? 'text/html' : 'text/css');
  });
  vi.stubGlobal('fetch', request);
  try {
    const run = checkDeployment(site, html, worker, { GITHUB_STEP_SUMMARY: summary });
    if (fatal) await expect(run).rejects.toThrow(badCss ? 'style.css' : '403');
    else await run;
    const report = readFileSync(summary, 'utf8');
    expect(log).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(calls);
    if (fatal) expect(report).toContain('❌ Failed');
    else {
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('verification incomplete'));
      expect(report).toContain('Unverified (Cloudflare challenge)');
      expect(report).not.toContain('❌ Failed');
      expect(report).toContain(path === '/' ? '| Service worker | Not run' : '| HTML | ✅ Passed');
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
});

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
