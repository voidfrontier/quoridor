// A single global Durable Object holding the random-matchmaking queues.
// Waiting players keep a hibernatable WebSocket open; when a match forms we
// create a Room and tell each player its code.

import { DurableObject } from 'cloudflare:workers';
import { MATCH_FILL_MS, type MatchServerMsg, cleanName, isValidPid, randomCode } from '../shared/protocol';
import type { PlayerCount } from '../shared/rules';
import type { Env } from './env';
import { isGmSecret } from '../shared/gm';
import { QueueNotice, telegramEnabled, type QueuePlayer } from './telegram';
import type { InitBody } from './room';

interface Ticket extends QueuePlayer {
  pid: string;
  size: PlayerCount;
  since: number;
  hunt?: boolean;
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
    const gm = await isGmSecret(url.searchParams.get('gm'));

    // Same player queuing again (new tab, retry): drop the old ticket.
    for (const ws of this.ctx.getWebSockets(pid)) {
      const old = ws.deserializeAttachment() as Ticket | null;
      if (old) this.restoreNotice(old);
      if (old?.hunt) this.huntEnded = true;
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
      gm,
      hunt: gm && size === 2 && url.searchParams.get('hunt') === '1',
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
    this.restoreNotice(t);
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
      this.syncHunt();
      await this.schedule();
    });
    this.tail = work.catch(() => {});
    return work;
  }

  // Serialize best-effort updates separately so Presence cannot delay a match.
  private huntEnded = false;
  private huntUpdates = Promise.resolve();
  private syncHunt() {
    const queue = this.waiting(2);
    const open = queue.length === 1 && queue[0].t.hunt;
    if (!open && !this.huntEnded && !queue.some(e => e.t.hunt)) return;
    this.huntEnded = false;
    this.huntUpdates = this.huntUpdates.then(async () => {
      const ns = this.env.PRESENCE;
      await ns.get(ns.idFromName('global')).fetch('https://presence/hunt', {
        method: 'POST', body: open ? 'on' : 'off', signal: AbortSignal.timeout(3000),
      });
    }).catch(() => { /* A missed update expires after 90 seconds. */ });
    this.ctx.waitUntil(this.huntUpdates);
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
    const queue = this.waiting(2);
    const two = this.deadline(2, queue) ?? (queue.length === 1 && queue[0].t.hunt ? Date.now() + 60000 : null);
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

  private notices = new Map<PlayerCount, QueueNotice>();
  private lastAlert = new Map<PlayerCount, { at: number; pid: string }>();

  private restoreNotice(t: Ticket) {
    if (t.telegramId && !this.notices.has(t.size) && telegramEnabled(this.env)) {
      this.notices.set(t.size, new QueueNotice(this.env, t.telegramId));
    }
  }

  private notify(size: PlayerCount, entries: Entry[], code?: string) {
    if (!telegramEnabled(this.env)) return;
    for (const { t } of entries) this.restoreNotice(t);
    const open = !code && entries.some(({ t }) => !t.gm);
    let notice = this.notices.get(size);
    if (!notice) {
      if (!open || entries.length >= size) return;
      // Bound rapid disconnect/rejoin alerts without a timer or a storage write.
      const now = Date.now();
      const last = this.lastAlert.get(size);
      const pid = entries.find(e => !e.t.gm)!.t.pid;
      if (last && last.pid === pid && now - last.at < 5000) return;
      this.lastAlert.set(size, { at: now, pid });
      notice = new QueueNotice(this.env);
      this.notices.set(size, notice);
    }
    if (!open) {
      this.notices.delete(size);
      if (!code) for (const { ws, t } of entries) {
        delete t.telegramId;
        ws.serializeAttachment(t);
      }
    }
    this.ctx.waitUntil(notice.update(size, entries.map(e => e.t), (id) => {
      for (const { ws } of entries) {
        const ticket = ws.deserializeAttachment() as Ticket | null;
        if (ticket && ticket.telegramId !== id) ws.serializeAttachment({ ...ticket, telegramId: id });
      }
    }, code));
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
        for (const { t } of players) this.restoreNotice(t);
        for (const player of players) this.retire(player.ws, 1013, 'matchmaking unavailable');
        continue;
      }
      this.notify(size, players, code);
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
    this.notify(size, waiting);
    for (const { ws, t } of waiting) {
      this.send(ws, { t: 'queued', size, waiting: waiting.length, since: t.since, retrying });
    }
  }

  private retire(ws: WebSocket, code: number, reason: string) {
    if ((ws.deserializeAttachment() as Ticket | null)?.hunt) this.huntEnded = true;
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
