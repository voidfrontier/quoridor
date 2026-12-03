// Same-origin reverse proxy for PostHog, so ad blockers don't drop analytics.
// The client sends to `/qpx/...`; this forwards to PostHog's US cloud, following
// https://posthog.com/docs/advanced/proxy/cloudflare (Option 1: Workers).
//
// Every proxied request counts toward the Workers free plan (100k requests/day,
// shared with the game API). Session replay is the bulk of it; see docs/analytics.md.

export const PROXY_PREFIX = '/qpx';
const API_HOST = 'us.i.posthog.com';
const ASSET_HOST = 'us-assets.i.posthog.com';

export async function posthogProxy(req: Request, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.slice(PROXY_PREFIX.length) || '/';
  if (path.startsWith('/static/') || path.startsWith('/array/')) {
    return asset(req, `https://${ASSET_HOST}${path}${url.search}`, ctx);
  }
  return forward(req, `https://${API_HOST}${path}${url.search}`);
}

async function asset(req: Request, target: string, ctx: ExecutionContext): Promise<Response> {
  const cache = (caches as unknown as { default: Cache }).default;
  const hit = await cache.match(target);
  if (hit) return hit;
  const res = await fetch(target, { headers: { 'user-agent': req.headers.get('user-agent') ?? '' } });
  if (res.ok) ctx.waitUntil(cache.put(target, res.clone()));
  return res;
}

async function forward(req: Request, target: string): Promise<Response> {
  const headers = new Headers(req.headers);
  const ip = req.headers.get('cf-connecting-ip');
  if (ip) headers.set('x-forwarded-for', ip);
  // Never pass our own site's cookies or credentials on to a third party.
  headers.delete('cookie');
  const auth = headers.get('authorization');
  if (auth && !/^Bearer ph[csx]_/.test(auth)) headers.delete('authorization');
  headers.delete('host');
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer();
  return fetch(target, { method: req.method, headers, body, redirect: 'manual' });
}
