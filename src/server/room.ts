// One Durable Object per room. It is the single source of truth for the game:
// it validates every action with the shared rules engine, runs the turn timer
// and reconnect windows with alarms, and plays for bots.

import { DurableObject } from 'cloudflare:workers';
import { type BotLevel, bestPawnMove, chooseAction } from '../shared/bot';
import {
  BOT_NAMES, BOT_THINK_MS, type ClientMsg, EMOTES, type Emote, MATCH_JOIN_MS, MAX_TIMEOUTS,
  RECONNECT_MS, type RoomPhase, type RoomView, type ServerMsg, SPECTATOR_EMOTE_MS,
  SPECTATOR_EMOTE_ROOM_MS, TURN_MS, cleanName, isValidPid,
} from '../shared/protocol';
import { EmoteGate, admit } from '../shared/spectate';
import {
  type Action, type GameState, type PlayerCount, applyAction, forfeit, newGame, validate,
} from '../shared/rules';
import { recordMatch } from './db';
import type { Env } from './env';

interface Seat {
  pid: string | null; // null for bots
  name: string;
  bot: boolean;
  level: BotLevel;
  takeover: boolean; // human seat currently played by a bot
  connected: boolean;
  timeouts: number;
  disconnectedAt: number | null;
  left: boolean; // human left/forfeited for good
}

interface RoomData {
  code: string;
  size: PlayerCount;
  phase: RoomPhase;
  matchmade: boolean;
  reserved: { pid: string; name: string }[];
  seats: (Seat | null)[];
  hostSeat: number;
  game: GameState | null;
  turnDeadline: number | null;
  botAt: number | null;
  joinDeadline: number | null;
  rematch: number[];
  recorded: boolean;
  lastActive: number;
  gameStartedAt: number;
  round: number;
}

interface Attachment { pid: string; name: string; spectator?: boolean }

/** WebSocket tag for watchers (guest ids are 8+ characters, so it can't clash with one). */
const SPEC_TAG = '~spec';

export interface InitBody {
  code: string;
  size: PlayerCount;
  matchmade: boolean;
  reserved?: { pid: string; name: string }[];
}

/** Delete an ended or empty room after this long without players. */
const IDLE_MS = 10 * 60_000;

export class Room extends DurableObject<Env> {
  private data: RoomData | null = null;
  private lastEmote = new Map<string, number>();
  private spectatorEmotes = new EmoteGate(SPECTATOR_EMOTE_MS, SPECTATOR_EMOTE_ROOM_MS);

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.data = (await ctx.storage.get<RoomData>('room')) ?? null;
    });
  }

  // ---------------------------------------------------------------- HTTP

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/init' && req.method === 'POST') {
      return this.init((await req.json()) as InitBody);
    }
    if (url.pathname === '/info') {
      if (!this.data) return json({ error: 'not_found' }, 404);
      const d = this.data;
      return json({
        code: d.code, size: d.size, phase: d.phase,
        players: d.seats.filter(Boolean).length,
        spectators: this.watcherCount(),
      });
    }
    if (url.pathname === '/ws') return this.handleSocket(req, url);
    return new Response('not found', { status: 404 });
  }

  private async init(body: InitBody): Promise<Response> {
    if (this.data) return json({ error: 'exists' }, 409);
    const now = Date.now();
    this.data = {
      code: body.code,
      size: body.size === 4 ? 4 : 2,
      phase: 'lobby',
      matchmade: !!body.matchmade,
      reserved: body.reserved ?? [],
      seats: new Array(body.size === 4 ? 4 : 2).fill(null),
      hostSeat: 0,
      game: null,
      turnDeadline: null,
      botAt: null,
      joinDeadline: body.matchmade ? now + MATCH_JOIN_MS : null,
      rematch: [],
      recorded: false,
      lastActive: now,
      gameStartedAt: 0,
      round: 0,
    };
    await this.save();
    return json({ ok: true });
  }

  private async handleSocket(req: Request, url: URL): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') {
      return new Response('expected websocket', { status: 426 });
    }
    const d = this.data;
    const pid = url.searchParams.get('pid');
    const name = cleanName(url.searchParams.get('name'));
    const watch = url.searchParams.get('watch') === '1';
    if (!isValidPid(pid)) return new Response('bad pid', { status: 400 });

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];

    if (!d) {
      this.ctx.acceptWebSocket(server, [pid]);
      server.serializeAttachment({ pid, name } satisfies Attachment);
      this.sendTo(server, { t: 'error', code: 'not_found', message: 'Room not found.' });
      server.close(4004, 'not_found');
      return new Response(null, { status: 101, webSocket: client });
    }

    // One socket per guest: close older tabs.
    for (const ws of this.ctx.getWebSockets(pid)) {
      this.sendTo(ws, { t: 'error', code: 'replaced', message: 'Opened in another tab.' });
      try { ws.close(4000, 'replaced'); } catch { /* already closed */ }
    }

    const seated = d.seats.some((s) => s?.pid === pid && !s.left);
    const canSeat = d.phase === 'lobby' && d.seats.includes(null)
      && (!d.matchmade || d.reserved.some((r) => r.pid === pid));
    const admission = admit({ seated, canSeat, watch, watchers: this.watcherCount() });
    const seat = admission === 'seat' ? this.seatFor(pid, name) : -1;
    const spectator = seat < 0;

    this.ctx.acceptWebSocket(server, spectator ? [pid, SPEC_TAG] : [pid]);
    server.serializeAttachment({ pid, name, spectator } satisfies Attachment);

    if (admission === 'watch_full') {
      this.sendTo(server, {
        t: 'error', code: 'watch_full', message: 'This game already has the most watchers it can take.',
      });
      server.close(4003, 'watch_full');
      return new Response(null, { status: 101, webSocket: client });
    }

    if (spectator) {
      // Watchers change nothing the room stores: no seat, no timers, no idle clock.
      this.sendTo(server, { t: 'welcome', seat: -1, spectator: true, room: this.view() });
      this.broadcastRoom();
      return new Response(null, { status: 101, webSocket: client });
    }

    d.lastActive = Date.now();
    this.sendTo(server, { t: 'welcome', seat, room: this.view() });
    if (d.matchmade && d.phase === 'lobby') this.maybeStartMatchmade();
    else this.broadcastRoom();
    await this.commit();
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Guests watching right now (one socket each). */
  private watcherCount(): number {
    return this.ctx.getWebSockets(SPEC_TAG).filter((ws) => ws.readyState === WebSocket.OPEN).length;
  }

  /** Finds or assigns a seat for this player. Returns -1 if none. */
  private seatFor(pid: string, name: string): number {
    const d = this.data!;
    const existing = d.seats.findIndex((s) => s?.pid === pid);
    if (existing >= 0) {
      const s = d.seats[existing]!;
      if (s.left) return -1;
      s.connected = true;
      s.disconnectedAt = null;
      s.name = name;
      if (s.takeover) { s.takeover = false; s.bot = false; this.scheduleTurn(); }
      return existing;
    }
    if (d.phase !== 'lobby') return -1;
    if (d.matchmade && !d.reserved.some((r) => r.pid === pid)) return -1;
    const free = d.seats.findIndex((s) => s === null);
    if (free < 0) return -1;
    d.seats[free] = {
      pid, name, bot: false, level: 'medium', takeover: false, connected: true,
      timeouts: 0, disconnectedAt: null, left: false,
    };
    if (!d.seats.some((s, i) => i !== free && s && !s.bot)) d.hostSeat = free;
    return free;
  }

  // ----------------------------------------------------------- WebSockets

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const d = this.data;
    if (!d || typeof raw !== 'string' || raw.length > 2000) return;
    let msg: ClientMsg;
    try { msg = JSON.parse(raw); } catch { return; }
    const att = ws.deserializeAttachment() as Attachment | null;
    if (!att) return;
    if (msg.t === 'ping') { this.sendTo(ws, { t: 'pong', now: Date.now() }); return; }
    if (att.spectator) {
      // Watchers can only cheer.
      if (msg.t === 'emote') this.onSpectatorEmote(att, msg.e);
      if (msg.t === 'leave') { try { ws.close(1000, 'left'); } catch { /* ignore */ } }
      return;
    }
    const seat = d.seats.findIndex((s) => s?.pid === att.pid);
    if (seat < 0) return;
    d.lastActive = Date.now();

    switch (msg.t) {
      case 'action': return this.onAction(ws, seat, msg.a, msg.ply);
      case 'emote': return this.onEmote(att.pid, seat, msg.e);
      case 'addBot': return this.onAddBot(ws, seat, msg.seat, msg.level);
      case 'kick': return this.onKick(ws, seat, msg.seat);
      case 'start': return this.onStart(ws, seat);
      case 'rematch': return this.onRematch(seat);
      case 'leave': return this.onLeave(ws, seat);
      case 'resign': return this.onResign(seat);
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.onSocketGone(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.onSocketGone(ws);
  }

  private async onSocketGone(ws: WebSocket): Promise<void> {
    const d = this.data;
    const att = ws.deserializeAttachment() as Attachment | null;
    if (!d || !att) return;
    try { ws.close(1000, 'bye'); } catch { /* already closed */ }
    if (att.spectator) { this.broadcastRoom(); return; }
    const stillOpen = this.ctx.getWebSockets(att.pid).some(
      (o) => o !== ws && o.readyState === WebSocket.OPEN,
    );
    if (stillOpen) return;
    const seat = d.seats.findIndex((s) => s?.pid === att.pid);
    if (seat < 0) return;
    const s = d.seats[seat]!;
    if (d.phase === 'lobby' && !d.matchmade) {
      d.seats[seat] = null;
      this.fixHost();
    } else {
      s.connected = false;
      if (d.phase === 'playing' && !s.left) s.disconnectedAt = Date.now();
      d.rematch = d.rematch.filter((r) => r !== seat);
    }
    this.broadcastRoom();
    await this.commit();
  }

  // -------------------------------------------------------------- Actions

  private async onAction(ws: WebSocket, seat: number, a: Action, ply: number) {
    const d = this.data!;
    const g = d.game;
    if (d.phase !== 'playing' || !g) return this.err(ws, 'not_playing', 'No game running.');
    if (ply !== g.ply) return this.err(ws, 'stale', 'That move is out of date.');
    if (d.seats[seat]?.bot) return this.err(ws, 'bot_playing', 'A bot is playing for you.');
    const e = validate(g, seat, a);
    if (e) return this.err(ws, e, errorText(e));
    this.applyAndBroadcast(seat, sanitize(a), false);
    await this.commit();
  }

  private async onEmote(pid: string, seat: number, e: string) {
    if (!(EMOTES as readonly string[]).includes(e)) return;
    const now = Date.now();
    if (now - (this.lastEmote.get(pid) ?? 0) < 1200) return;
    this.lastEmote.set(pid, now);
    this.broadcast({ t: 'emote', seat, e: e as (typeof EMOTES)[number] });
  }

  private onSpectatorEmote(att: Attachment, e: string) {
    if (!(EMOTES as readonly string[]).includes(e)) return;
    if (!this.spectatorEmotes.allow(att.pid, Date.now())) return;
    this.broadcast({ t: 'emote', seat: -1, e: e as Emote, name: att.name });
  }

  private async onAddBot(ws: WebSocket, seat: number, target: number, level: BotLevel) {
    const d = this.data!;
    if (d.phase !== 'lobby' || seat !== d.hostSeat || d.matchmade) return this.err(ws, 'forbidden', 'Only the host can add bots.');
    if (!Number.isInteger(target) || target < 0 || target >= d.size) return;
    if (!['easy', 'medium', 'hard'].includes(level)) return;
    const cur = d.seats[target];
    if (cur && !cur.bot) return;
    d.seats[target] = this.makeBot(level);
    this.broadcastRoom();
    await this.commit();
  }

  private async onKick(ws: WebSocket, seat: number, target: number) {
    const d = this.data!;
    if (d.phase !== 'lobby' || seat !== d.hostSeat || target === seat) return this.err(ws, 'forbidden', 'Only the host can do that.');
    const t = d.seats[target];
    if (!t) return;
    if (t.pid) {
      for (const s of this.ctx.getWebSockets(t.pid)) {
        this.sendTo(s, { t: 'error', code: 'kicked', message: 'The host removed you from the room.' });
        try { s.close(4001, 'kicked'); } catch { /* ignore */ }
      }
    }
    d.seats[target] = null;
    this.broadcastRoom();
    await this.commit();
  }

  private async onStart(ws: WebSocket, seat: number) {
    const d = this.data!;
    if (d.phase !== 'lobby' || seat !== d.hostSeat) return this.err(ws, 'forbidden', 'Only the host can start.');
    this.fillWithBots();
    this.startGame();
    await this.commit();
  }

  private async onRematch(seat: number) {
    const d = this.data!;
    if (d.phase !== 'ended') return;
    if (!d.rematch.includes(seat)) d.rematch.push(seat);
    const humansWaiting = d.seats.every((s, i) =>
      !s || s.bot || s.left || !s.connected || d.rematch.includes(i));
    const anyHuman = d.seats.some((s) => s && !s.bot && !s.left && s.connected);
    if (humansWaiting && anyHuman) {
      // Players who are gone get replaced with bots.
      d.seats.forEach((s, i) => {
        if (!s || (!s.bot && (s.left || !s.connected))) { d.seats[i] = null; return; }
        if (s.takeover) { s.takeover = false; s.bot = false; }
      });
      this.fillWithBots();
      this.fixHost();
      this.startGame();
    } else {
      this.broadcastRoom();
    }
    await this.commit();
  }

  private async onLeave(ws: WebSocket, seat: number) {
    const d = this.data!;
    const s = d.seats[seat]!;
    if (d.phase === 'lobby' && !d.matchmade) {
      d.seats[seat] = null;
      this.fixHost();
    } else if (d.phase === 'playing' && d.game && d.game.winner === null) {
      s.left = true;
      s.connected = false;
      this.forfeitSeat(seat);
    } else {
      s.left = true;
      s.connected = false;
      d.rematch = d.rematch.filter((r) => r !== seat);
    }
    try { ws.close(1000, 'left'); } catch { /* ignore */ }
    this.broadcastRoom();
    await this.commit();
  }

  /** Give up but keep the socket open to watch the rest of the game. */
  private async onResign(seat: number) {
    const d = this.data!;
    if (d.phase !== 'playing' || !d.game || d.game.winner !== null || d.game.out[seat]) return;
    this.forfeitSeat(seat);
    await this.commit();
  }

  // ---------------------------------------------------------------- Alarm

  async alarm(): Promise<void> {
    const d = this.data;
    if (!d) return;
    const now = Date.now();

    if (d.phase === 'lobby' && d.joinDeadline && now >= d.joinDeadline) {
      d.joinDeadline = null;
      if (d.seats.some((s) => s && !s.bot)) {
        this.fillWithBots();
        this.startGame();
      } else {
        await this.destroy();
        return;
      }
    }

    if (d.phase === 'playing' && d.game) {
      // Reconnect windows: hand the seat to a bot.
      d.seats.forEach((s) => {
        if (s && !s.bot && !s.left && !s.connected && s.disconnectedAt
            && now - s.disconnectedAt >= RECONNECT_MS) {
          s.takeover = true;
          s.bot = true;
          s.disconnectedAt = null;
        }
      });
      // Nobody human left watching: stop burning requests on a bot-only game.
      if (!d.seats.some((s) => s && !s.bot && s.connected)
          && !d.seats.some((s) => s && !s.bot && !s.left && s.disconnectedAt)) {
        this.endGame();
      }
    }

    if (d.phase === 'playing' && d.game && d.game.winner === null) {
      const seat = d.game.turn;
      const s = d.seats[seat]!;
      if (s.bot && (d.botAt === null || now >= d.botAt)) {
        const a = chooseAction(d.game, s.level);
        this.applyAndBroadcast(seat, a, false);
      } else if (!s.bot && d.turnDeadline && now >= d.turnDeadline) {
        s.timeouts++;
        if (s.timeouts >= MAX_TIMEOUTS) {
          this.forfeitSeat(seat);
        } else {
          this.applyAndBroadcast(seat, bestPawnMove(d.game, seat), true);
        }
      } else {
        this.scheduleTurn();
      }
    }

    // Watchers alone don't keep a finished room alive.
    const playerSockets = this.ctx.getWebSockets().length - this.ctx.getWebSockets(SPEC_TAG).length;
    if (d.phase !== 'playing' && playerSockets === 0
        && now - d.lastActive >= IDLE_MS) {
      await this.destroy();
      return;
    }
    this.broadcastRoom();
    await this.commit();
  }

  // ------------------------------------------------------------- Helpers

  private makeBot(level: BotLevel): Seat {
    const used = new Set(this.data!.seats.map((s) => s?.name));
    const pool = BOT_NAMES.filter((n) => !used.has(`${n} (bot)`));
    const name = pool[Math.floor(Math.random() * pool.length)] ?? 'Bot';
    return {
      pid: null, name: `${name} (bot)`, bot: true, level, takeover: false, connected: true,
      timeouts: 0, disconnectedAt: null, left: false,
    };
  }

  private fillWithBots() {
    const d = this.data!;
    // Matchmade seats reserved for players who never showed up become bots too.
    for (let i = 0; i < d.seats.length; i++) if (!d.seats[i]) d.seats[i] = this.makeBot('medium');
  }

  private fixHost() {
    const d = this.data!;
    const h = d.seats.findIndex((s) => s && !s.bot && !s.left);
    d.hostSeat = h >= 0 ? h : 0;
  }

  private maybeStartMatchmade() {
    const d = this.data!;
    if (!d.matchmade || d.phase !== 'lobby') return;
    const joined = d.seats.filter((s) => s && !s.bot).length;
    if (joined >= d.reserved.length) {
      this.fillWithBots();
      this.startGame();
    } else {
      this.broadcastRoom();
    }
  }

  private startGame() {
    const d = this.data!;
    d.phase = 'playing';
    d.game = newGame(d.size);
    d.rematch = [];
    d.recorded = false;
    d.joinDeadline = null;
    d.gameStartedAt = Date.now();
    // A different seat opens each round of rematches.
    d.game.turn = d.round % d.size;
    d.round++;
    const now = Date.now();
    d.seats.forEach((s) => {
      if (!s) return;
      s.timeouts = 0;
      s.disconnectedAt = !s.bot && !s.connected && !s.left ? now : null;
    });
    this.scheduleTurn();
    this.broadcastRoom();
  }

  private applyAndBroadcast(seat: number, a: Action, auto: boolean) {
    const d = this.data!;
    applyAction(d.game!, seat, a);
    if (d.game!.winner !== null) this.endGame();
    else this.scheduleTurn();
    this.broadcast({ t: 'played', seat, a, auto, room: this.view() });
  }

  private forfeitSeat(seat: number) {
    const d = this.data!;
    forfeit(d.game!, seat);
    if (d.game!.winner !== null) this.endGame();
    else this.scheduleTurn();
    this.broadcastRoom();
  }

  private endGame() {
    const d = this.data!;
    d.phase = 'ended';
    d.turnDeadline = null;
    d.botAt = null;
    d.lastActive = Date.now();
    if (!d.recorded && d.game) {
      d.recorded = true;
      const game = d.game;
      const seats = d.seats.map((s) => ({
        pid: s && !s.bot ? s.pid : (s?.takeover ? s.pid : null),
        name: s?.name ?? '?',
        bot: !s || (s.bot && !s.takeover),
      }));
      this.ctx.waitUntil(
        recordMatch(this.env, {
          code: d.code, size: d.size, matchmade: d.matchmade, seats,
          winner: game.winner, plies: game.ply, startedAt: d.gameStartedAt,
        }).catch((e) => console.error('recordMatch failed', e)),
      );
    }
  }

  private scheduleTurn() {
    const d = this.data!;
    d.turnDeadline = null;
    d.botAt = null;
    if (d.phase !== 'playing' || !d.game || d.game.winner !== null) return;
    const s = d.seats[d.game.turn]!;
    if (s.bot) d.botAt = Date.now() + BOT_THINK_MS + Math.floor(Math.random() * 600);
    else d.turnDeadline = Date.now() + TURN_MS;
  }

  private nextAlarm(): number | null {
    const d = this.data;
    if (!d) return null;
    const times: number[] = [];
    if (d.joinDeadline) times.push(d.joinDeadline);
    if (d.turnDeadline) times.push(d.turnDeadline);
    if (d.botAt) times.push(d.botAt);
    for (const s of d.seats) if (s?.disconnectedAt) times.push(s.disconnectedAt + RECONNECT_MS);
    if (d.phase !== 'playing') times.push(d.lastActive + IDLE_MS + 1000);
    return times.length ? Math.min(...times) : null;
  }

  /** Persist state and make sure the next alarm is set. */
  private async commit() {
    await this.save();
    const at = this.nextAlarm();
    const cur = await this.ctx.storage.getAlarm();
    if (at === null) {
      if (cur !== null) await this.ctx.storage.deleteAlarm();
    } else if (cur !== at) {
      await this.ctx.storage.setAlarm(at);
    }
  }

  private async save() {
    if (this.data) await this.ctx.storage.put('room', this.data);
  }

  private async destroy() {
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.close(1000, 'closed'); } catch { /* ignore */ }
    }
    this.data = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  private view(): RoomView {
    const d = this.data!;
    return {
      code: d.code,
      size: d.size,
      phase: d.phase,
      matchmade: d.matchmade,
      hostSeat: d.hostSeat,
      seats: d.seats.map((s, i) => s ? {
        name: s.name, bot: s.bot, level: s.bot ? s.level : undefined,
        connected: s.bot ? true : s.connected, takeover: s.takeover,
        timeouts: s.timeouts, empty: false,
      } : {
        name: d.matchmade ? (d.reserved[i]?.name ?? 'Waiting…') : 'Open seat',
        bot: false, connected: false, takeover: false, timeouts: 0, empty: true,
      }),
      game: d.game,
      turnDeadline: d.turnDeadline,
      now: Date.now(),
      rematch: d.rematch,
      spectators: this.watcherCount(),
    };
  }

  private sendTo(ws: WebSocket, m: ServerMsg) {
    try { ws.send(JSON.stringify(m)); } catch { /* socket closing */ }
  }

  private broadcast(m: ServerMsg) {
    const s = JSON.stringify(m);
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(s); } catch { /* ignore */ }
    }
  }

  private broadcastRoom() {
    if (this.data) this.broadcast({ t: 'room', room: this.view() });
  }

  private err(ws: WebSocket, code: string, message: string) {
    this.sendTo(ws, { t: 'error', code, message });
  }
}

function sanitize(a: Action): Action {
  return a.type === 'move'
    ? { type: 'move', x: a.x, y: a.y }
    : { type: 'wall', x: a.x, y: a.y, o: a.o };
}

function errorText(code: string): string {
  switch (code) {
    case 'not_your_turn': return "It's not your turn.";
    case 'illegal_move': return "You can't move there.";
    case 'illegal_wall': return "A wall can't go there.";
    case 'no_walls_left': return 'You have no walls left.';
    case 'game_over': return 'The game is over.';
    default: return 'Invalid action.';
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json' },
  });
}
