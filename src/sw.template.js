// Service worker. scripts/build/sw-plugin.mjs fills in VERSION and PRECACHE at build time
// and writes the result to dist/sw.js, so every deploy ships a byte-different worker.
//
// Freshness rules (the What's New popup and version label rely on these):
// - Pages are network first: an online player always gets the newest index.html.
// - Hashed /assets/* files are cache first; their names change on every build.
// - Each build gets its own cache. A new worker waits until the page says it's safe
//   (not mid-game), then takes over, deletes the old cache and the page reloads.
// - /sw.js, /api and /whatsnew.json are never cached.
/* eslint-disable */
const VERSION = '__SW_VERSION__';
const PRECACHE = __SW_PRECACHE__;
const CACHE = 'qp-' + VERSION;
const FONT_CACHE = 'qp-fonts';
const NAV_TIMEOUT_MS = 4000;

function validAsset(path, response) {
  if (!response.ok || response.redirected) return false;
  const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (/\.m?js$/i.test(path)) return /^(text|application)\/(java|ecma)script$/.test(type);
  if (path.endsWith('.css')) return type === 'text/css';
  return path === '/' ? type === 'text/html' : type !== 'text/html';
}

async function precache() {
  // addAll accepts 200 HTML fallbacks for missing modules. Check before writing.
  const entries = await Promise.all(PRECACHE.map(async (path) => {
    const response = await fetch(path, { cache: 'reload' });
    if (!validAsset(path, response)) throw new Error('Invalid precache response: ' + path);
    return [path, response];
  }));
  const cache = await caches.open(CACHE);
  await Promise.all(entries.map(([path, response]) => cache.put(path, response)));
}

self.addEventListener('install', (e) => {
  e.waitUntil(precache());
  // The first install has nothing to replace, so it can start right away.
  if (!self.registration.active) self.skipWaiting();
});

self.addEventListener('message', (e) => {
  if (e.data === 'qp:skip-waiting') self.skipWaiting();
  if (e.data === 'qp:version' && e.ports[0]) e.ports[0].postMessage(VERSION);
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('qp-') && k !== CACHE && k !== FONT_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function neverCache(url) {
  const p = url.pathname;
  return p === '/sw.js' || p === '/whatsnew.json' || p.startsWith('/api/');
}

async function navigate(req) {
  const cache = await caches.open(CACHE);
  try {
    const net = fetch(req, { cache: 'no-cache' });
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), NAV_TIMEOUT_MS));
    const res = await Promise.race([net, timeout]);
    if (validAsset('/', res)) cache.put('/', res.clone());
    return res;
  } catch {
    // Offline or a very slow connection: the cached shell still runs Vs Bot and Pass & Play.
    const hit = (await cache.match('/')) || (await cache.match('/index.html'));
    return hit || fetch(req);
  }
}

async function cacheFirst(req, cacheName, store) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit && store(hit)) return hit;
  if (hit) await cache.delete(req);
  const res = await fetch(req, hit ? { cache: 'reload' } : undefined);
  if (store(res)) cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(cacheFirst(req, FONT_CACHE, (r) => r.ok || r.type === 'opaque'));
    return;
  }
  if (url.origin !== location.origin || neverCache(url)) return;

  if (req.mode === 'navigate') {
    e.respondWith(navigate(req));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(cacheFirst(req, CACHE, (r) => validAsset(url.pathname, r)));
  } else {
    e.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(req)) || fetch(req)));
  }
});
