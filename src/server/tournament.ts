import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import { advance, shuffle, result, type Cup, type Duel } from '../shared/tournament';
import { isValidPid, cleanName, randomCode } from '../shared/protocol';
import { recordMatch, type MatchRecord } from './db';

interface State {
  cup: Cup;
  host: string;
  ids: string[];
  tickets: string[];
  created: number;
}
const num = (v: unknown, max: number, min = 0) =>
  Number.isInteger(v) && Number(v) >= min && Number(v) <= max ? Number(v) : min;
const fail = (error: string) => Response.json({ error }, { status: 400 });
export class Tournament extends DurableObject<Env> {
  async fetch(req: Request) {
    const u = new URL(req.url);
    if (req.headers.get('Upgrade') === 'websocket') {
      const s = await this.ctx.storage.get<State>('state');
      if (!s) return fail('Tournament unavailable');
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      server.send(JSON.stringify(s.cup));
      return new Response(null, { status: 101, webSocket: client });
    }
    if (req.method !== 'POST') return fail('POST required');
    const b = (await req.json()) as Record<string, unknown>;
    return this.ctx.blockConcurrencyWhile(async () => {
      let s = await this.ctx.storage.get<State>('state');
      const pid = b.pid;
      if (u.pathname === '/result' && s) return this.report(s, b as unknown as MatchRecord);
      if (!isValidPid(pid)) return fail('Invalid player');
      const now = Date.now();
      if (u.pathname === '/create') {
        if (s) return fail('Retry');
        const id = u.searchParams.get('id')!;
        const cup: Cup = {
          id,
          title: String(b.title || 'Tournament')
            .trim()
            .slice(0, 42),
          access: num(b.access, 3),
          format: num(b.format, 4),
          seed: num(b.seed, 4),
          starter: num(b.starter, 3),
          targets: String(b.targets || 1)
            .split(',')
            .slice(0, 64)
            .map((x) => num(Number(x), 99, 1)),
          wait: num(b.wait, 3600, 30),
          start: num(b.start, now + 31536000000, 0),
          bronze: !!b.bronze,
          phase: 'Open',
          players: [],
          order: [],
          round: 0,
          games: [],
          podium: [],
          stage: 'Registration',
          knockout: false,
        };
        if (cup.start && cup.start < now) return fail('Choose a future date');
        s = { cup, host: pid, ids: [], tickets: [], created: now };
        await this.save(s, true);
      }
      if (!s) return fail('Tournament unavailable');
      const { cup: c, ids } = s,
        host = s.host === pid,
        me = ids.indexOf(pid),
        i = Number(b.i);
      const view = () => Response.json({ cup: c, host, me: s.ids.indexOf(pid) });
      if (b.action === 'view' || u.pathname === '/create') return view();
      if (b.action === 'bracket') {
        if (![0, 1, 4].includes(c.format) || c.round < 2) return Response.json([]);
        const keys = Array.from({ length: Math.min(c.round - 1, 32) }, (_, i) => 'r' + (c.round - i - 1));
        const stored = await this.ctx.storage.get<Duel[]>(keys);
        return Response.json(keys.reverse().map((key) => [Number(key.slice(1)), stored.get(key)]));
      }
      if (b.action === 'history')
        return Response.json((await this.ctx.storage.get('r' + num(i, c.round))) ?? []);
      if (host && b.action === 'retry' && c.phase === 'Live' && c.games[i]?.blocked) {
        delete c.games[i].blocked;
        delete c.games[i].room;
        await this.save(s);
        return view();
      }
      if (host && b.action === 'resolve' && c.phase === 'Live') {
        const g = c.games[i];
        if (!g?.blocked || [g.a, g.b].includes(me)) return fail('Cannot override this match');
        result(c, g, b.side === 1 ? g.b : g.a, true);
        await this.progress(s, g);
        return view();
      }
      if (c.phase !== 'Open' || (c.start && now >= c.start)) return fail('Registration closed');
      if (b.action === 'join' && me < 0) {
        if (c.access === 3 && !host) {
          const pos = s.tickets.indexOf(String(b.ticket));
          if (pos < 0) return fail('Invitation required');
          s.tickets.splice(pos, 1);
        }
        const rating = await this.env.DB.prepare('SELECT rating FROM players WHERE id=?')
          .bind(pid)
          .first<number>('rating');
        ids.push(pid);
        c.players.push({
          key: randomCode(12),
          name: cleanName(String(b.name)),
          rating: rating ?? 1000,
          club: String(b.club || '').slice(0, 24),
          pending: c.access === 2 && !host,
          checked: !c.start || now >= c.start - 900000,
          wins: 0,
          losses: 0,
          points: 0,
          byes: 0,
          opponents: [],
        });
      } else if (b.action === 'check' && me >= 0 && !c.players[me].checked && now >= c.start - 900000)
        c.players[me].checked = true;
      else if (b.action === 'leave' && me >= 0) {
        ids.splice(me, 1);
        c.players.splice(me, 1);
      } else if (!host) return fail('Host only');
      else if (b.action === 'invite' && c.access === 3) {
        const ticket = randomCode(16);
        s.tickets.push(ticket);
        await this.ctx.storage.put('state', s);
        return Response.json({ ticket });
      } else if (b.action === 'cancel') c.phase = 'Cancelled';
      else if (b.action === 'start' && !c.start) {
        if (!this.start(s)) return fail('At least two approved players required');
      } else if (b.action === 'approve' && c.players[i]) c.players[i].pending = false;
      else if (b.action === 'remove' && c.players[i]) {
        ids.splice(i, 1);
        c.players.splice(i, 1);
      } else if (b.action === 'lock' && c.players[i]) {
        c.players[i].locked = !c.players[i].locked;
      } else if (b.action === 'shuffle') {
        const free = shuffle(ids.map((_, i) => i).filter((i) => !c.players[i].locked));
        const order = ids.map((_, i) => (c.players[i].locked ? i : free.pop()!));
        s.ids = order.map((i) => ids[i]);
        c.players = order.map((i) => c.players[i]);
        c.seed = 1;
      } else if (b.action === 'up' && i > 0 && c.players[i]) {
        ids.splice(i - 1, 0, ...ids.splice(i, 1));
        c.players.splice(i - 1, 0, ...c.players.splice(i, 1));
        c.seed = 1;
      } else return fail('Action unavailable');
      await this.save(s, c.phase !== 'Open');
      return view();
    });
  }
  private start(s: State) {
    const c = s.cup;
    const accepted = c.players.map((_, i) => i).filter((i) => c.players[i].checked && !c.players[i].pending);
    if (accepted.length < 2) return false;
    s.ids = accepted.map((i) => s.ids[i]);
    c.players = accepted.map((i) => c.players[i]);
    c.order = c.players.map((_, i) => i);
    const movable = c.order.filter((i) => !c.players[i].locked);
    if (c.seed === 0 || c.seed === 4) shuffle(movable);
    if (c.seed === 2 || c.seed === 3) movable.sort((a, b) => c.players[b].rating - c.players[a].rating);
    if (c.seed === 3) movable.splice(2, movable.length, ...shuffle(movable.slice(2)));
    let cursor = 0;
    c.order = c.order.map((i) => (c.players[i].locked ? i : movable[cursor++]));
    c.phase = 'Live';
    advance(c);
    return true;
  }
  private async report(s: State, m: MatchRecord) {
    const c = s.cup,
      g = c.games.find((x) => x.room === m.code);
    if (!g || c.phase !== 'Live') return Response.json({ ok: true });
    if (m.winner === null) g.blocked = true;
    else {
      const id = s.ids.indexOf(m.seats[m.winner].pid!);
      const done = result(c, g, id, !m.startedAt);
      if (done && m.startedAt) {
        const pair = [s.ids[g.a], s.ids[g.b]].sort().join(':');
        if (g.factor > 1) {
          const row = await this.env.DB.prepare(
            'INSERT INTO cup_bonus(day,pair,receipt) VALUES(?,?,?) ON CONFLICT(day,pair) DO UPDATE SET receipt=receipt RETURNING receipt',
          )
            .bind(Math.floor(m.endedAt / 86400000), pair, m.resultId)
            .first<string>('receipt');
          if (row === m.resultId) m.multiplier = g.factor;
        }
        await recordMatch(this.env, m);
      }
    }
    await this.progress(s, g);
    return Response.json({ ok: true });
  }
  private async progress(s: State, g: Duel) {
    const c = s.cup;
    if (c.games.every((g) => g.winner !== undefined)) {
      await this.ctx.storage.put('r' + c.round, c.games);
      advance(c);
    }
    const index = c.phase === 'Finished' ? -1 : c.games.indexOf(g);
    await this.save(
      s,
      c.phase === 'Finished',
      index < 0 ? undefined : { index, game: g, a: c.players[g.a], b: c.players[g.b] },
    );
  }
  private async save(s: State, index = false, patch?: unknown) {
    const c = s.cup,
      st = this.ctx.storage;
    if (index) {
      const publicCup = c.access === 0 || c.access === 2;
      const ended = c.phase === 'Finished';
      await this.env.DB.prepare(
        'INSERT INTO cups(id,title,format,phase,start,champion,ended) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET phase=excluded.phase,champion=excluded.champion,ended=excluded.ended',
      )
        .bind(
          c.id,
          c.title,
          c.format,
          publicCup ? c.phase : 'Hidden',
          c.start,
          ended ? s.ids[c.podium[0]] : null,
          ended ? Date.now() : null,
        )
        .run();
    }
    await st.put('state', s);
    const due =
      c.phase === 'Open'
        ? c.start || s.created + 86400000
        : c.games.some((g) => !g.room && g.winner === undefined && !g.blocked)
          ? Date.now() + 1000
          : 0;
    const alarm = await st.getAlarm();
    if (due && (!alarm || alarm > due)) await st.setAlarm(due);
    else if (!due && alarm) await st.deleteAlarm();
    const data = JSON.stringify(patch ?? c);
    for (const ws of this.ctx.getWebSockets())
      try {
        ws.send(data);
      } catch {
        /* closed */
      }
  }
  async alarm() {
    await this.ctx.blockConcurrencyWhile(async () => {
      const s = await this.ctx.storage.get<State>('state');
      if (!s) return;
      const c = s.cup;
      if (c.phase === 'Open') {
        if ((c.start || s.created + 86400000) > Date.now()) return this.save(s);
        if (!c.start || !this.start(s)) c.phase = 'Cancelled';
        return this.save(s, true);
      }
      if (c.phase !== 'Live') return;
      const games = c.games.filter((g) => !g.room && !g.blocked && g.winner === undefined).slice(0, 8);
      await Promise.all(
        games.map(async (g) => {
          const code = randomCode();
          const reserved = [g.a, g.b].map((i) => ({ pid: s.ids[i], name: c.players[i].name }));
          const res = await this.env.ROOM.getByName(code).fetch('https://room/init', {
            method: 'POST',
            body: JSON.stringify({
              code,
              size: 2,
              reserved,
              matchmade: true,
              cup: c.id,
              wait: c.wait,
              first: g.first,
            }),
          });
          if (res.ok) g.room = code;
        }),
      );
      await this.save(s);
    });
  }
  webSocketMessage(ws: WebSocket) {
    ws.close(1008, 'Read only');
  }
  webSocketClose(ws: WebSocket) {
    ws.close();
  }
}
