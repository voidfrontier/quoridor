// Worker entry: JSON API + WebSocket routing to Durable Objects. Everything
// else is served from static assets (the Vite build in ./dist).

import { isValidCode, isValidPid, randomCode } from '../shared/protocol';
import { badgeApi, badgePlayer } from './achievements';
import { hallOfFame, leaderboard, profile } from './db';
import type { Env } from './env';
import { community } from './community';
import type { InitBody } from './room';

export { Room } from './room';
export { Matchmaker } from './matchmaker';
export { Presence } from './presence';

export default {
  async scheduled(_controller, env) {
    await env.DB.prepare('DELETE FROM replays WHERE expires <= ?').bind(Date.now()).run();
  },

  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const p = url.pathname;
    try {
      if (p === '/api/achievements') return await badgeApi(req, env.DB);
      if (p === '/api/health') return json({ ok: true });
      if (req.method === 'PUT' && p.startsWith('/api/community/')) {
        const key = req.headers.get('CF-Connecting-IP') ?? 'local';
        if (!(await env.REPLAY_LIMIT.limit({ key })).success) return json({ error: 'rate_limited' }, 429);
      }
      if (p === '/api/community' || p.startsWith('/api/community/')) return await community(req, env.DB);


      if (p === '/api/rooms' && req.method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as { size?: number; battle?: boolean };
        const size = body.size === 4 ? 4 : 2;
        for (let i = 0; i < 6; i++) {
          const code = randomCode();
          const stub = env.ROOM.get(env.ROOM.idFromName(code));
          const init: InitBody = { code, size, matchmade: false, battle: size === 4 && body.battle === true };
          const res = await stub.fetch('https://room/init', { method: 'POST', body: JSON.stringify(init) });
          if (res.ok) return json({ code, size });
        }
        return json({ error: 'busy' }, 503);
      }

      const m = p.match(/^\/api\/rooms\/([A-Za-z0-9]+)(\/ws)?$/);
      if (m) {
        const code = m[1].toUpperCase();
        if (!isValidCode(code)) return json({ error: 'not_found' }, 404);
        const stub = env.ROOM.get(env.ROOM.idFromName(code));
        const target = new URL(m[2] ? '/ws' : '/info', 'https://room');
        target.search = url.search;
        return stub.fetch(new Request(target, req));
      }

      if (p === '/api/match') {
        const stub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName(url.searchParams.get('battle') === '1' && url.searchParams.get('size') === '4' ? 'battle' : 'global'));
        return stub.fetch(new Request(new URL('/ws' + url.search, 'https://mm'), req));
      }

      if (p === '/api/presence') {
        const stub = env.PRESENCE.get(env.PRESENCE.idFromName('global'));
        return stub.fetch(new Request('https://presence/', req));
      }

      if (p === '/api/live') {
        // Read-only from the outside: only Rooms may add or remove games (see Room.syncLive).
        if (req.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
        const stub = env.PRESENCE.get(env.PRESENCE.idFromName('global'));
        return stub.fetch('https://presence/live');
      }

      if (p === '/api/hall-of-fame') {
        if (req.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
        const card = url.searchParams.get('card');
        if (card !== null) {
          const pid = url.searchParams.get('pid');
          if (!isValidPid(pid) || (card !== 'champion' && card !== 'level' && card !== 'streak')) {
            return json({ error: 'bad_card' }, 400);
          }
          const viewer = await badgePlayer(req, pid);
          const now = Date.now();
          const winners = await hallOfFame(env, now, viewer, card, req.headers.get('X-Hall-Proof'));
          return json({ entry: winners[card], now });
        }
        return await publicLeaderboard(url, env, ctx, true);
      }
      if (p === '/api/leaderboard') {
        if (req.method !== 'GET') return json(await leaderboard(env));
        return await publicLeaderboard(url, env, ctx);
      }

      const replay = p.match(/^\/api\/replays\/([a-f0-9-]{36})$/);
      if (replay && req.method === 'GET') {
        const data = await env.DB.prepare('SELECT data FROM replays WHERE code = ? AND expires > ? AND (publish_keys IS NOT NULL OR publisher IS NULL)')
          .bind(replay[1], Date.now()).first<string>('data');
        return data ? json(JSON.parse(data)) : json({ error: 'expired' }, 404);
      }

      const pm = p.match(/^\/api\/profile\/([a-zA-Z0-9-]+)$/);
      if (pm) {
        if (!isValidPid(pm[1])) return json({ error: 'bad_id' }, 400);
        const prof = await profile(env, pm[1]);
        return prof ? json(prof) : json({ error: 'not_found' }, 404);
      }

      if (p.startsWith('/api/')) return json({ error: 'not_found' }, 404);
      return env.ASSETS.fetch(req);
    } catch (e) {
      console.error(e);
      return json({ error: 'server_error' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;

// Share only public rankings at the edge. Only the Hall of Fame can be cached in browsers.
async function publicLeaderboard(url: URL, env: Env, ctx: ExecutionContext, hall = false): Promise<Response> {
  const policy = hall ? 'public, max-age=900' : 'no-store';
  const key = new Request(url.origin + url.pathname);
  const cache = caches.default;
  const hit = await cache.match(key).catch(() => undefined);
  if (hit?.ok) {
    if (hall) return hit;
    return new Response(hit.body, {
      headers: { 'content-type': 'application/json', 'cache-control': policy },
    });
  }

  const now = Date.now();
  const response = json(hall ? await hallOfFame(env, now) : await leaderboard(env));
  if (hall) response.headers.set('X-Hall-At', String(now));
  response.headers.set('cache-control', policy);
  const snapshot = response.clone();
  snapshot.headers.set('cache-control', hall ? policy : 'public, max-age=30');
  ctx.waitUntil(cache.put(key, snapshot).catch(() => {
    // Cache availability must never prevent reading the leaderboard.
  }));
  return response;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
