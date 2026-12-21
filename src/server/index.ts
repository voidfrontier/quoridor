// Worker entry: JSON API + WebSocket routing to Durable Objects. Everything
// else is served from static assets (the Vite build in ./dist).

import { isValidCode, isValidPid, randomCode } from '../shared/protocol';
import { badgeApi } from './achievements';
import { leaderboard, profile } from './db';
import type { Env } from './env';
import { community } from './community';
import type { InitBody } from './room';

export { Tournament } from './tournament';
export { Room } from './room';
export { Matchmaker } from './matchmaker';
export { Presence } from './presence';

export default {
  async scheduled(_controller, env) {
    await env.DB.prepare('DELETE FROM cup_bonus WHERE day < ?').bind(Math.floor(Date.now()/86400000)-2).run();
    await env.DB.prepare('DELETE FROM replays WHERE expires <= ?').bind(Date.now()).run();
  },

  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const p = url.pathname;
    try {
      if (p === '/api/achievements') return await badgeApi(req, env.DB);
      if (p === '/api/cups' && req.method === 'GET') {
        const phase = url.searchParams.get('phase') === 'Live' ? 'Live' : 'Open';
        const key = new Request(url.origin + p + '?phase=' + phase);
        const hit = await caches.default.match(key).catch(() => undefined);
        if (hit) return hit;
        const rows = await env.DB.prepare(
          'SELECT id,title,format,start FROM cups WHERE phase=? ORDER BY start LIMIT 40',
        ).bind(phase).all();
        const response = Response.json(rows.results, { headers: { 'Cache-Control': 'public, max-age=10' } });
        ctx.waitUntil(caches.default.put(key, response.clone()).catch(() => undefined));
        return response;
      }
      if (p === '/api/cups' && req.method === 'POST') {
        const id = randomCode(10);
        return env.CUP.getByName(id).fetch(new Request('https://cup/create?id='+id, req));
      }
      const cup = p.match(/^\/api\/cups\/([A-Z0-9]{10})$/);
      if (cup) return env.CUP.getByName(cup[1]).fetch(new Request('https://cup/user'+url.search, req));
      if (p === '/api/health') return json({ ok: true });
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

      if (p === '/api/leaderboard') {
        if (req.method !== 'GET') return json(await leaderboard(env));
        return await publicLeaderboard(url, env, ctx);
      }

      const replay = p.match(/^\/api\/replays\/([a-f0-9-]{36})$/);
      if (replay && req.method === 'GET') {
        const data = await env.DB.prepare('SELECT data FROM replays WHERE code = ? AND expires > ?')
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

// Share only public rankings at the edge. Browser responses remain no-store.
async function publicLeaderboard(url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const key = new Request(url.origin + url.pathname);
  const cache = caches.default;
  const hit = await cache.match(key).catch(() => undefined);
  if (hit?.ok) {
    return new Response(hit.body, {
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  }

  const response = json(await leaderboard(env));
  const snapshot = response.clone();
  snapshot.headers.set('cache-control', 'public, max-age=30');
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
