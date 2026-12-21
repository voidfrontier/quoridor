// A single global Durable Object holding the random-matchmaking queues.
// Waiting players keep a hibernatable WebSocket open; when a match forms we
// create a Room and tell each player its code.

import { DurableObject } from 'cloudflare:workers';
import { MATCH_FILL_MS, type MatchServerMsg, cleanName, isValidPid, randomCode } from '../shared/protocol';
import type { PlayerCount } from '../shared/rules';
import type { Env } from './env';
import type { InitBody } from './room';

interface Ticket {
  battle?: boolean;
  pid: string;
  name: string;
  size: PlayerCount;
  since: number;
  retry?: { at: number; count: number };
}
type Entry = { ws: WebSocket; t: Ticket };
const RETRY_MS = [1000, 2000, 4000, 8000, 16000];

export class Matchmaker extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') {
      return new Response('expected websocket', { status: 426 });
    }
    const url = new URL(req.url);
    const pid = url.searchParams.get('pid');
    const size: PlayerCount = url.searchParams.get('size') === '4' ? 4 : 2;
    if (!isValidPid(pid)) return new Response('bad pid', { status: 400 });

    // Same player queuing again (new tab, retry): drop the old ticket.
    for (const ws of this.ctx.getWebSockets(pid)) {
      try {
        ws.close(4000, 'replaced');
      } catch {
        /* ignore */
      }
    }
    const pair = new WebSocketPair();
    const server = pair[1];
    this.ctx.acceptWebSocket(server, [pid, `q${size}`]);
    const ticket: Ticket = {
      pid,
      name: cleanName(url.searchParams.get('name')),
      size,
      battle: size === 4 && url.searchParams.get('battle') === '1', since: Date.now(),
    };
    server.serializeAttachment(ticket);
    this.ctx.waitUntil(this.tryMatch(size));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer) {
    if (msg === 'ping') ws.send('pong');
  }

  async webSocketClose(ws: WebSocket) {
    const t = ws.deserializeAttachment() as Ticket | null;
    if (!t) return;
    this.retire(ws, 1000, 'bye');
    await this.tryMatch(t.size);
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }

  async alarm() {
    await this.tryMatch();
  }

  private waiting(size: PlayerCount): Entry[] {
    const seen = new Set<string>();
    return this.ctx
      .getWebSockets(`q${size}`)
      .filter((ws) => ws.readyState === WebSocket.OPEN)
      .map((ws) => ({ ws, t: ws.deserializeAttachment() as Ticket }))
      .filter(({ t }) => t && !seen.has(t.pid) && seen.add(t.pid))
      .sort((a, b) => a.t.since - b.t.since);
  }

  // A room fetch yields to new socket events. Serialize selection through
  // notification, but let sockets join, close or replace one another meanwhile.
  private tail: Promise<void> = Promise.resolve();

  private tryMatch(size?: PlayerCount): Promise<void> {
    const work = this.tail.then(async () => {
      if (!size || size === 2) await this.drain(2);
      if (!size || size === 4) await this.drain(4);
      await this.schedule();
    });
    this.tail = work.catch(() => {});
    return work;
  }

  // Both queues share one alarm. A two-player retry must not erase a pending
  // four-player fill. The oldest socket holds the backoff across hibernation.
  private deadline(size: PlayerCount, queue: Entry[]): number | null {
    if (!queue.length || ((size === 2 || queue[0].t.battle) && queue.length < size)) return null;
    const first = queue[0].t;
    const ready = queue.length >= size ? 0 : first.since + MATCH_FILL_MS;
    return Math.max(ready, first.retry?.at ?? 0);
  }

  private async schedule() {
    const current = await this.ctx.storage.getAlarm();
    const two = this.deadline(2, this.waiting(2));
    const four = this.deadline(4, this.waiting(4));
    if (two === null && four === null) {
      if (current !== null) await this.ctx.storage.deleteAlarm();
      return;
    }
    const now = Date.now();
    const due = Math.min(two ?? Infinity, four ?? Infinity);
    // Keep future deadlines exact, even with less than a second left.
    // Only defer overdue work, without pushing a pending wake-up back.
    if (due <= now && current !== null && current > now && current <= now + 1000) return;
    const next = due > now ? due : now + 1000;
    if (current !== next) await this.ctx.storage.setAlarm(next);
  }

  private async drain(size: PlayerCount) {
    // Limit the work of one event even when a large queue recovers at once.
    for (let batch = 0; batch < 4; batch++) {
      const queue = this.waiting(size);
      const at = this.deadline(size, queue);
      if (at === null || at > Date.now()) break;
      const players = queue.slice(0, size);
      const code = await this.makeRoom(size, players);
      // Never send a stale reservation. An unused room expires via its join alarm.
      if (players.some(({ ws }) => ws.readyState !== WebSocket.OPEN)) continue;
      if (!code) {
        const { ws, t } = players[0];
        const count = t.retry?.count ?? 0;
        if (count < RETRY_MS.length) {
          t.retry = { count: count + 1, at: Date.now() + RETRY_MS[count] };
          ws.serializeAttachment(t);
          break;
        }
        for (const player of players) this.retire(player.ws, 1013, 'matchmaking unavailable');
        continue;
      }
      for (const { ws } of players) {
        this.send(ws, { t: 'matched', code });
        this.retire(ws, 1000, 'matched');
      }
    }
    const waiting = this.waiting(size);
    if (size === 2 && waiting.length === 1 && waiting[0].t.retry) {
      const { ws, t } = waiting[0];
      delete t.retry;
      ws.serializeAttachment(t);
    }
    const retrying = !!waiting[0]?.t.retry;
    for (const { ws, t } of waiting) {
      this.send(ws, { t: 'queued', size, waiting: waiting.length, since: t.since, retrying });
    }
  }

  private retire(ws: WebSocket, code: number, reason: string) {
    ws.serializeAttachment(null);
    try {
      ws.close(code, reason);
    } catch {
      /* already closing */
    }
  }

  private async makeRoom(size: PlayerCount, players: Entry[]): Promise<string | null> {
    const reserved = players.map(({ t }) => ({ pid: t.pid, name: t.name }));
    for (let attempt = 0; attempt < 5; attempt++) {
      if (players.some(({ ws }) => ws.readyState !== WebSocket.OPEN)) return null;
      const code = randomCode();
      const body: InitBody = { code, size, matchmade: true, ...(players[0].t.battle && { battle: true }), reserved };
      try {
        const stub = this.env.ROOM.get(this.env.ROOM.idFromName(code));
        const res = await stub.fetch('https://room/init', {
          method: 'POST',
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(5000),
        });
        if (res.status === 409) continue;
        return res.ok ? code : null;
      } catch {
        return null;
      }
    }
    return null;
  }

  private send(ws: WebSocket, m: MatchServerMsg) {
    try {
      ws.send(JSON.stringify(m));
    } catch {
      /* ignore */
    }
  }
}
