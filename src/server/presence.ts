// A single global Durable Object counting who has the game open (see src/shared/presence.ts).
//
// Free-plan budget: each heartbeat is one Worker request, one DO request and at most one
// SQLite row write, all inside their 100k/day limits at ~1 beat per player per minute.
// The object keeps no timers or sockets, so between requests it can hibernate and is not
// billed for duration. Its counts live in memory and are mirrored to SQLite so they survive
// hibernation; the table is only read back when the object wakes up.

import { active, editBroadcast, type Bulletin } from '../shared/broadcast';
import { isGmSecret } from '../shared/gm';
import { DurableObject } from 'cloudflare:workers';
import {
  PRESENCE_TTL_MS, PresenceBook, clampPeople, isPresenceState,
} from '../shared/presence';
import { LIVE_TTL_MS, LiveBook, type LiveList, cleanLiveGame } from '../shared/live';
import { MAX_SPECTATORS, isValidPid } from '../shared/protocol';
import type { Env } from './env';

/** A heartbeat with nothing new skips the SQLite write if the stored row is younger than this. */
const REWRITE_AFTER_MS = 40_000;
const PRUNE_EVERY_MS = 5 * 60_000;

export class Presence extends DurableObject<Env> {
  private bulletin: Bulletin;
  private book = new PresenceBook();
  /** Public games anyone can watch (see src/shared/live.ts). */
  private live = new LiveBook();
  private lastPrune = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.bulletin = ctx.storage.kv.get<Bulletin>('bulletin') ?? {};
    const sql = ctx.storage.sql;
    sql.exec(`CREATE TABLE IF NOT EXISTS presence (
      pid TEXT PRIMARY KEY, state TEXT NOT NULL, people INTEGER NOT NULL, seen INTEGER NOT NULL)`);
    const now = Date.now();
    sql.exec('DELETE FROM presence WHERE seen < ?', now - PRESENCE_TTL_MS);
    for (const r of sql.exec<{ pid: string; state: string; people: number; seen: number }>(
      'SELECT pid, state, people, seen FROM presence',
    )) {
      if (isPresenceState(r.state)) this.book.beat(r.pid, r.state, clampPeople(r.people), r.seen);
    }
    sql.exec(`CREATE TABLE IF NOT EXISTS live (
      code TEXT PRIMARY KEY, game TEXT NOT NULL, seen INTEGER NOT NULL)`);
    sql.exec('DELETE FROM live WHERE seen < ?', now - LIVE_TTL_MS);
    for (const r of sql.exec<{ game: string; seen: number }>('SELECT game, seen FROM live')) {
      const g = cleanLiveGame(safeParse(r.game));
      if (g) this.live.put(g, r.seen);
    }
    this.lastPrune = now;
  }

  async fetch(req: Request): Promise<Response> {
    const now = Date.now();
    if (new URL(req.url).pathname === '/live') return this.onLive(req, now);
    // Only Matchmaker can reach this path. The public Worker rewrites /api/presence to /.
    if (new URL(req.url).pathname === '/hunt' && req.method === 'POST') {
      const enabled = await req.text() === 'on';
      const next = active(this.bulletin, now);
      if (enabled) next.huntUntil = now + 90_000;
      else delete next.huntUntil;
      this.save(next);
      return json({ ok: true });
    }
    if (req.method === 'POST') {
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      if (body?.action === 'broadcast') {
        if (!await isGmSecret(req.headers.get('X-GM-Key'))) return json({ error: 'forbidden' }, 403);
        const next = editBroadcast(this.bulletin, body, Date.now());
        if (!next) return json({ error: 'invalid_broadcast' }, 400);
        this.save(next);
        return this.summary(Date.now());
      }
      const pid = body?.pid;
      const state = body?.state;
      if (!isValidPid(pid) || !isPresenceState(state)) return json({ error: 'bad_request' }, 400);
      const people = state === 'local' ? clampPeople(body?.people) : 1;
      const before = this.book.get(pid);
      if (this.book.beat(pid, state, people, now)) {
        const fresh = before && before.state === state && before.people === people
          && now - before.seen < REWRITE_AFTER_MS;
        if (!fresh) {
          this.ctx.storage.sql.exec(
            `INSERT INTO presence (pid, state, people, seen) VALUES (?, ?, ?, ?)
             ON CONFLICT(pid) DO UPDATE SET state = excluded.state, people = excluded.people, seen = excluded.seen`,
            pid, state, people, now,
          );
        } else {
          // Keep the in-memory "seen" from the stored row so a write is due again soon.
          this.book.beat(pid, state, people, before.seen);
        }
      }
    } else if (req.method !== 'GET') {
      return json({ error: 'method_not_allowed' }, 405);
    }
    return this.summary(now);
  }

  private summary(now: number) {
    this.maybePrune(now);
    return json({ ...this.book.counts(now), games: this.live.count(now), bulletin: active(this.bulletin, now) });
  }

  private save(next: Bulletin) {
    this.ctx.storage.kv.put('bulletin', next);
    this.bulletin = next;
  }

  /**
   * GET: the public list. POST: a Room adding, refreshing or removing its game. The Worker only
   * routes GET here from the outside, so only Rooms (via their binding) can change the list.
   */
  private async onLive(req: Request, now: number): Promise<Response> {
    if (req.method === 'POST') {
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      const sql = this.ctx.storage.sql;
      if (body?.op === 'put') {
        const g = cleanLiveGame(body.game);
        if (!g) return json({ error: 'bad_request' }, 400);
        if (this.live.put(g, now)) {
          sql.exec(
            `INSERT INTO live (code, game, seen) VALUES (?, ?, ?)
             ON CONFLICT(code) DO UPDATE SET game = excluded.game, seen = excluded.seen`,
            g.code, JSON.stringify(g), now,
          );
        }
      } else if (body?.op === 'del' && typeof body.code === 'string') {
        if (this.live.del(body.code)) sql.exec('DELETE FROM live WHERE code = ?', body.code);
      } else {
        return json({ error: 'bad_request' }, 400);
      }
      return json({ ok: true });
    }
    if (req.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    this.maybePrune(now);
    return json({ games: this.live.list(now, MAX_SPECTATORS), now } satisfies LiveList);
  }

  private maybePrune(now: number) {
    if (now - this.lastPrune <= PRUNE_EVERY_MS) return;
    this.lastPrune = now;
    if (this.book.prune(now).length) {
      this.ctx.storage.sql.exec('DELETE FROM presence WHERE seen < ?', now - PRESENCE_TTL_MS);
    }
    if (this.live.prune(now).length) {
      this.ctx.storage.sql.exec('DELETE FROM live WHERE seen < ?', now - LIVE_TTL_MS);
    }
  }
}

function safeParse(s: string): unknown {
  try { return JSON.parse(s); } catch { return null; }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
