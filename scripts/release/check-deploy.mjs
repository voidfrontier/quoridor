import { appendFileSync, readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const shell = ['/', '/index.html', '/sw.js', '/manifest.webmanifest', '/whatsnew.json'];
const js = /^(text|application)\/(java|ecma)script$/;
const challenged = '⚠️ Unverified (Cloudflare challenge)';
class CloudflareChallenge extends Error {}

export async function purge(site, zone, token) {
  if (!zone || !token) {
    console.warn(
      '::warning::Purge skipped. Configure CLOUDFLARE_ZONE_ID and CLOUDFLARE_PURGE_TOKEN in prod.',
    );
    return '⚠️ Skipped';
  }
  if (!/^[a-f0-9]{32}$/i.test(zone)) throw Error('Invalid Cloudflare zone ID');
  const response = await fetch('https://api.cloudflare.com/client/v4/zones/' + zone + '/purge_cache', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ files: shell.map((path) => site + path) }),
  });
  if (!response.ok || (await response.json()).success !== true)
    throw Error('Purge rejected (HTTP ' + response.status + ')');
  console.log(`✅ Cloudflare accepted the selective cache purge for ${shell.length} URLs.`);
  return `✅ Accepted (${shell.length} URLs)`;
}

async function read(site, path, mime, method = 'GET') {
  const res = await fetch(site + path, { method, redirect: 'error', signal: AbortSignal.timeout(10000) });
  // Only an explicit Cloudflare challenge can downgrade a 403. HTML alone is not evidence.
  if (res.status === 403 && res.headers.get('cf-mitigated') === 'challenge') {
    throw new CloudflareChallenge(path);
  }
  const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (res.status !== 200 || !mime.test(type)) throw Error(path + ' returned ' + res.status + ' ' + type);
  return res.text();
}

export async function verify(site, html, worker, checks = {}) {
  checks.HTML = '❌ Failed';
  const assets = [
    ...new Set(Array.from(html.matchAll(/(?:src|href)="(\/assets\/[\w.-]+\.(?:js|css))"/g), (m) => m[1])),
  ];
  if (!assets.some((path) => path.endsWith('.js'))) throw Error('No entry module in build');
  const live = await read(site, '/', /^text\/html$/);
  if (!assets.every((path) => live.includes('"' + path + '"')))
    throw Error('HTML references a different build');
  checks.HTML = '✅ Passed';
  checks['Service worker'] = '❌ Failed';
  const version = worker.match(/const VERSION = '[^']+';/)?.[0];
  if (!version || !(await read(site, '/sw.js', js)).includes(version))
    throw Error('Service worker version mismatch');
  checks['Service worker'] = '✅ Passed';
  const results = await Promise.allSettled(
    assets.map((path) => read(site, path, path.endsWith('.css') ? /^text\/css$/ : js, 'HEAD')),
  );
  let failure;
  for (const [i, path] of assets.entries()) {
    const key = path.endsWith('.css') ? 'CSS' : 'JavaScript';
    const result = results[i];
    if (result.status === 'fulfilled') {
      if (!checks[key] || checks[key] === 'Not run') checks[key] = '✅ Passed';
    } else if (result.reason instanceof CloudflareChallenge) {
      if (checks[key] !== '❌ Failed') checks[key] = challenged;
      failure ??= result;
    } else {
      checks[key] = '❌ Failed';
      failure = result;
    }
  }
  if (failure) throw failure.reason;
}

export async function checkDeployment(site, html, worker, env) {
  let purgeStatus;
  try {
    purgeStatus = await purge(site, env.CLOUDFLARE_ZONE_ID, env.CLOUDFLARE_PURGE_TOKEN);
  } catch {
    purgeStatus = '❌ Failed';
    console.warn('::warning::Selective purge failed. Check the zone ID and Cache Purge permission.');
  }
  let checks;
  let previousFailure;
  try {
    for (const wait of [0, 5000, 15000]) {
      checks = {
        'Cache purge': purgeStatus,
        HTML: 'Not run',
        'Service worker': 'Not run',
        JavaScript: 'Not run',
        CSS: 'Not run',
      };
      if (wait) await delay(wait);
      try {
        await verify(site, html, worker, checks);
        console.log('✅ Verified deployed HTML, service worker and startup asset types');
        break;
      } catch (error) {
        if (error instanceof CloudflareChallenge) {
          for (const key of ['HTML', 'Service worker']) {
            if (checks[key] === '❌ Failed') checks[key] = challenged;
          }
          console.warn(
            `::warning::Cloudflare challenged ${error.message}. Deployment verification incomplete. Check the site in a browser.`,
          );
          if (previousFailure) throw previousFailure;
          break;
        }
        previousFailure = error;
        if (wait === 15000) throw error;
        console.warn('Retrying deployment check:', error.message);
      }
    }
  } finally {
    if (env.GITHUB_STEP_SUMMARY) {
      const rows = Object.entries(checks).map(([key, value]) => `| ${key} | ${value} |`);
      appendFileSync(
        env.GITHUB_STEP_SUMMARY,
        ['## Deployment checks', '', '| Check | Result |', '| --- | --- |', ...rows, '', ''].join('\n'),
      );
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const site = new URL(process.env.VITE_SITE_URL).origin;
  if (!site.startsWith('https://')) throw Error('Expected HTTPS deployment');
  await checkDeployment(
    site,
    readFileSync('dist/index.html', 'utf8'),
    readFileSync('dist/sw.js', 'utf8'),
    process.env,
  );
}
