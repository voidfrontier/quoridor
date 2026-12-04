// A single global Durable Object counting who has the game open (see src/shared/presence.ts).
//
// Free-plan budget: each heartbeat is one Worker request, one DO request and at most one
// SQLite row write, all inside their 100k/day limits at ~1 beat per player per minute.
// The object keeps no timers or sockets, so between requests it can hibernate and is not
// billed for duration. Its counts live in memory and are mirrored to SQLite so they survive
// hibernation; the table is only read back when the object wakes up.

import { DurableObject } from 'cloudflare:workers';
import {
  PRESENCE_TTL_MS, PresenceBook, type PresenceCounts, clampPeople, isPresenceState,
} from '../shared/presence';
import { isValidPid } from '../shared/protocol';
import type { Env } from './env';

/** A heartbeat with nothing new skips the SQLite write if the stored row is younger than this. */
const REWRITE_AFTER_MS = 40_000;
const PRUNE_EVERY_MS = 5 * 60_000;

export class Presence extends DurableObject<Env> {
  private book = new PresenceBook();
  private lastPrune = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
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
    this.lastPrune = now;
  }

  async fetch(req: Request): Promise<Response> {
    const now = Date.now();
    if (req.method === 'POST') {
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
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
    if (now - this.lastPrune > PRUNE_EVERY_MS) {
      this.lastPrune = now;
      if (this.book.prune(now).length) {
        this.ctx.storage.sql.exec('DELETE FROM presence WHERE seen < ?', now - PRESENCE_TTL_MS);
      }
    }
    return json(this.book.counts(now));
  }
}

function json(body: PresenceCounts | { error: string }, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
