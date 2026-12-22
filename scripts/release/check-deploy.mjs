import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const shell = ['/', '/index.html', '/sw.js', '/manifest.webmanifest', '/whatsnew.json'];
const js = /^(text|application)\/(java|ecma)script$/;

export async function purge(site, zone, token) {
  if (!zone || !token) {
    console.warn(
      '::warning::Purge skipped. Configure CLOUDFLARE_ZONE_ID and CLOUDFLARE_PURGE_TOKEN in prod.',
    );
    return;
  }
  if (!/^[a-f0-9]{32}$/i.test(zone)) throw Error('Invalid Cloudflare zone ID');
  const response = await fetch('https://api.cloudflare.com/client/v4/zones/' + zone + '/purge_cache', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ files: shell.map((path) => site + path) }),
  });
  if (!response.ok || !(await response.json()).success)
    throw Error('Purge rejected (HTTP ' + response.status + ')');
}

async function read(site, path, mime, method = 'GET') {
  const res = await fetch(site + path, { method, redirect: 'error', signal: AbortSignal.timeout(10000) });
  const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (res.status !== 200 || !mime.test(type)) throw Error(path + ' returned ' + res.status + ' ' + type);
  return res.text();
}

export async function verify(site, html, worker) {
  const assets = [
    ...new Set(Array.from(html.matchAll(/(?:src|href)="(\/assets\/[\w.-]+\.(?:js|css))"/g), (m) => m[1])),
  ];
  if (!assets.some((path) => path.endsWith('.js'))) throw Error('No entry module in build');
  const live = await read(site, '/', /^text\/html$/);
  if (!assets.every((path) => live.includes('"' + path + '"')))
    throw Error('HTML references a different build');
  const version = worker.match(/const VERSION = '[^']+';/)?.[0];
  if (!version || !(await read(site, '/sw.js', js)).includes(version))
    throw Error('Service worker version mismatch');
  await Promise.all(
    assets.map((path) => read(site, path, path.endsWith('.css') ? /^text\/css$/ : js, 'HEAD')),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const site = new URL(process.env.VITE_SITE_URL).origin;
  if (!site.startsWith('https://')) throw Error('Expected HTTPS deployment');
  const html = readFileSync('dist/index.html', 'utf8');
  const worker = readFileSync('dist/sw.js', 'utf8');
  try {
    await purge(site, process.env.CLOUDFLARE_ZONE_ID, process.env.CLOUDFLARE_PURGE_TOKEN);
  } catch {
    console.warn('::warning::Selective purge failed. Check the zone ID and Cache Purge permission.');
  }
  for (const wait of [0, 5000, 15000]) {
    await delay(wait);
    try {
      await verify(site, html, worker);
      console.log('Verified deployed HTML, service worker and startup asset types');
      break;
    } catch (error) {
      if (wait === 15000) throw error;
      console.warn('Retrying deployment check:', error.message);
    }
  }
}
