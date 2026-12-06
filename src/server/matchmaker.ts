// A single global Durable Object holding the random-matchmaking queues.
// Waiting players keep a hibernatable WebSocket open; when a match forms we
// create a Room and tell each player its code.

import { DurableObject } from 'cloudflare:workers';
import {
  MATCH_FILL_MS, type MatchServerMsg, cleanName, isValidPid, randomCode,
} from '../shared/protocol';
import type { PlayerCount } from '../shared/rules';
import type { Env } from './env';
import type { InitBody } from './room';

interface Ticket { pid: string; name: string; size: PlayerCount; since: number }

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
      try { ws.close(4000, 'replaced'); } catch { /* ignore */ }
    }
    const pair = new WebSocketPair();
    const server = pair[1];
    this.ctx.acceptWebSocket(server, [pid, `q${size}`]);
    const ticket: Ticket = {
      pid, name: cleanName(url.searchParams.get('name')), size, since: Date.now(),
    };
    server.serializeAttachment(ticket);
    await this.tryMatch(size);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer) {
    if (msg === 'ping') ws.send('pong');
  }

  async webSocketClose(ws: WebSocket) {
    try { ws.close(1000, 'bye'); } catch { /* ignore */ }
    const t = ws.deserializeAttachment() as Ticket | null;
    if (t) this.announce(t.size, ws);
  }

  async alarm() {
    await this.tryMatch(4);
  }

  private waiting(size: PlayerCount, except?: WebSocket): { ws: WebSocket; t: Ticket }[] {
    const seen = new Set<string>();
    return this.ctx.getWebSockets(`q${size}`)
      .filter((ws) => ws !== except && ws.readyState === WebSocket.OPEN)
      .map((ws) => ({ ws, t: ws.deserializeAttachment() as Ticket }))
      .filter(({ t }) => t && !seen.has(t.pid) && seen.add(t.pid))
      .sort((a, b) => a.t.since - b.t.since);
  }

  private async tryMatch(size: PlayerCount) {
    let queue = this.waiting(size);
    while (queue.length >= size) {
      await this.makeRoom(size, queue.slice(0, size));
      queue = this.waiting(size);
    }
    if (size === 4 && queue.length > 0 && Date.now() - queue[0].t.since >= MATCH_FILL_MS) {
      // Waited long enough: start with whoever is here, bots fill the rest.
      await this.makeRoom(4, queue);
    }
    this.announce(size);
    if (size === 4) {
      const q4 = this.waiting(4);
      // Never in the past: if a room could not be made, a past alarm would re-fire in a tight loop.
      if (q4.length) await this.ctx.storage.setAlarm(Math.max(q4[0].t.since + MATCH_FILL_MS, Date.now() + 1_000));
      else await this.ctx.storage.deleteAlarm();
    }
  }

  private async makeRoom(size: PlayerCount, players: { ws: WebSocket; t: Ticket }[]) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = randomCode();
      const stub = this.env.ROOM.get(this.env.ROOM.idFromName(code));
      const body: InitBody = {
        code, size, matchmade: true,
        reserved: players.map(({ t }) => ({ pid: t.pid, name: t.name })),
      };
      const res = await stub.fetch('https://room/init', {
        method: 'POST', body: JSON.stringify(body),
      });
      if (res.status === 409) continue;
      for (const { ws } of players) {
        this.send(ws, { t: 'matched', code });
        try { ws.close(1000, 'matched'); } catch { /* ignore */ }
      }
      return;
    }
  }

  private announce(size: PlayerCount, except?: WebSocket) {
    const q = this.waiting(size, except);
    for (const { ws } of q) {
      this.send(ws, { t: 'queued', size, waiting: q.length, since: (ws.deserializeAttachment() as Ticket).since });
    }
  }

  private send(ws: WebSocket, m: MatchServerMsg) {
    try { ws.send(JSON.stringify(m)); } catch { /* ignore */ }
  }
}
