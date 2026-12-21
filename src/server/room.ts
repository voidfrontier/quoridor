// One Durable Object per room. It is the single source of truth for the game:
// it validates every action with the shared rules engine, runs the turn timer
// and reconnect windows with alarms, and plays for bots.

import { DurableObject } from 'cloudflare:workers';
import { type BotLevel, ONLINE_BOT_LEVELS, bestPawnMove, chooseAction } from '../shared/bot';
import {
  BOT_NAMES, BOT_THINK_MS, type ClientMsg, type Choice, type Mark, ALL_EMOTES, type Emote, MATCH_JOIN_MS, MAX_TIMEOUTS,
  RECONNECT_MS, type RoomPhase, type Sticker, type RoomView, type ServerMsg, SPECTATOR_EMOTE_MS,
  ROOM_KEEPALIVE, SPECTATOR_EMOTE_ROOM_MS, TURN_MS, cleanName, isValidPid,
} from '../shared/protocol';
import { expire, toggle, validTarget } from '../shared/team';
import { LIVE_REFRESH_MS, LIVE_WATCHER_SYNC_MS, type LiveUpdate } from '../shared/live';
import { decodeWear } from '../shared/accessories';
import { type Cosmetics, decodeCosmetics } from '../shared/cosmetics';
import { isGmSecret } from '../shared/gm';
import { EmoteGate, admit } from '../shared/spectate';
import { TAUNT_MIN_STEPS, biggestDetour, isSticker, randomTaunt, wallImpact } from '../shared/taunt';
import { PHRASES, BOT_TALK_ODDS, type BotMoment, botLine, voiceFor } from '../shared/quickchat';
import {
  type Action, type GameState, type PlayerCount, applyAction, cloneState, forfeit, newGame, validate, slots, team, won, setupPawns,
} from '../shared/rules';
import {
  MAX_UNDOS, UNDO_REPLY_MS, type UndoEntry, historyLimit, resumeTurnMs, undoRefusal,
  undoRefusalText, undoSeat, undoTarget, undoVoters,
} from '../shared/undo';
import { append, beginReplay, type Replay } from '../shared/replay';
import { nextAlarmAt } from '../shared/alarm';
import { badgePlayer, verifiedRewards } from './achievements';
import { recordMatch, type MatchRecord } from './db';
import type { Env } from './env';

interface Seat {
  pid: string | null; // null for bots
  badgeKey?: string;
  name: string;
  bot: boolean;
  level: BotLevel;
  takeover: boolean; // human seat currently played by a bot
  connected: boolean;
  timeouts: number;
  disconnectedAt: number | null;
  left: boolean; // human left/forfeited for good
  /** Undos accepted this game. Missing in rooms saved before undo existed. */
  undos?: number;
  /** Ply of the move this seat last asked to take back. */
  undoAsked?: number;
  /** Hat and wall style, from the player's latest connection. Missing in older rooms. */
  cos?: Cosmetics;
  /** Sent the GM secret on their latest connection. */
  gm?: boolean;
}

interface Counters { walls: number; jumps: number }
/** A recent action and the game before it, so it can be taken back. */
interface HistoryEntry extends UndoEntry { before: GameState; counters?: Counters[] }

interface PendingUndo {
  seat: number;
  voters: number[];
  yes: number[];
  deadline: number;
  /** Time the paused human turn had left, or null when a bot was to move. */
  turnLeft: number | null;
}

interface RoomData {
  battle?: Choice;
  marks?: Mark[];
  swap?: { from: number; to: number };
  replay?: Replay;
  code: string;
  size: PlayerCount;
  phase: RoomPhase;
  cup?: string;
  matchmade: boolean;
  reserved: { pid: string; name: string }[];
  seats: (Seat | null)[];
  hostSeat: number;
  game: GameState | null;
  turnDeadline: number | null;
  botAt: number | null;
  joinDeadline: number | null;
  rematch: number[];
  queued?: boolean;
  pending?: PendingResult[];
  lastActive: number;
  gameStartedAt: number;
  round: number;
  /** Recent actions, oldest first (see historyLimit). */
  history?: HistoryEntry[];
  // Snapshot alongside undo history, independent of the public replay size limit.
  counters?: Counters[];
  owners?: (string | null)[];
  undo?: PendingUndo | null;
  /** Room-code game the host chose to show in the public Live Games list. */
  listed?: boolean;
  /** When the game was last sent to the Live Games list (0 or missing: not in it). */
  liveAt?: number;
}

interface PendingResult {
  match?: MatchRecord;
  replay?: { code: string; data: Replay; expires: number; keys?: string[] };
  attempts: number;
  nextAt: number;
}

interface Attachment { badgeKey?: string; pid: string; name: string; spectator?: boolean }

/** WebSocket tag for watchers (guest ids are 8+ characters, so it can't clash with one). */
const SPEC_TAG = '~spec';

export interface InitBody {
  battle?: boolean;
  cup?: string; wait?: number; first?: number;
  code: string;
  size: PlayerCount;
  matchmade: boolean;
  reserved?: { pid: string; name: string }[];
}

/** Delete an ended or empty room after this long without players. */
const IDLE_MS = 10 * 60_000;

export class Room extends DurableObject<Env> {
  private data: RoomData | null = null;
  private saving = false;
  private lastEmote = new Map<string, number>();
  /** When a bot last spoke, so bots don't chatter every move. */
  private lastBotTalk = 0;
  private spectatorEmotes = new EmoteGate(SPECTATOR_EMOTE_MS, SPECTATOR_EMOTE_ROOM_MS);

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answer idle keepalives without waking a hibernating Room.
    ctx.setWebSocketAutoResponse?.(new WebSocketRequestResponsePair(
      JSON.stringify(ROOM_KEEPALIVE), JSON.stringify({ t: 'pong' } satisfies ServerMsg),
    ));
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
      code: body.code, battle: body.size === 4 && body.battle ? 'Opposite' : undefined,
      cup: body.cup,
      size: body.size === 4 ? 4 : 2,
      phase: 'lobby',
      matchmade: !!body.matchmade,
      reserved: body.reserved ?? [],
      seats: new Array(body.size === 4 ? 4 : 2).fill(null),
      hostSeat: 0,
      game: null,
      turnDeadline: null,
      botAt: null,
      joinDeadline: body.matchmade ? now + (body.wait ? body.wait * 1000 : MATCH_JOIN_MS) : null,
      rematch: [],
      lastActive: now,
      gameStartedAt: 0,
      round: body.first ?? 0,
    };
    await this.commit();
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
    // Standard unlocks live in the browser. Online rewards require a private claim.
    const cos = { ...decodeCosmetics(url.searchParams.get('cos')), ...decodeWear(url.searchParams.get('wear')) };
    const gm = await isGmSecret(url.searchParams.get('gm'));
    if (!isValidPid(pid)) return new Response('bad pid', { status: 400 });

    const badgeKey = await badgePlayer(req, pid);
    if (d && badgeKey && !watch) {
      Object.assign(cos, await verifiedRewards(this.env.DB, badgeKey, url.searchParams));
    }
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
    const seat = admission === 'seat' ? this.seatFor(pid, name, cos, gm, badgeKey) : -1;
    const spectator = seat < 0;

    this.ctx.acceptWebSocket(server, spectator ? [pid, SPEC_TAG] : [pid]);
    server.serializeAttachment({ pid, name, spectator, badgeKey } satisfies Attachment);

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
      this.syncLiveWatchers();
      return new Response(null, { status: 101, webSocket: client });
    }

    d.lastActive = Date.now();
    this.sendTo(server, { t: 'welcome', seat, room: this.view() });
    if (d.battle && d.game) this.sendMarks(seat);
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
  private seatFor(pid: string, name: string, cos: Cosmetics, gm: boolean, badgeKey?: string): number {
    const d = this.data!;
    const existing = d.seats.findIndex((s) => s?.pid === pid);
    if (existing >= 0) {
      const s = d.seats[existing]!;
      if (s.left) return -1;
      s.connected = true;
      s.disconnectedAt = null;
      s.name = name;
      s.cos = cos;
      // A different browser cannot take credit for an in-progress round.
      if (d.phase === 'playing' && d.owners && d.owners[existing] !== badgeKey) d.owners[existing] = null;
      s.badgeKey = badgeKey;
      s.gm = gm || undefined;
      if (s.takeover) {
        append(d.replay, { t: 'control', seat: existing, bot: false });
        s.takeover = false; s.bot = false;
        if (d.game?.turn === existing) this.scheduleTurn();
      }
      return existing;
    }
    if (d.phase !== 'lobby') return -1;
    if (d.matchmade && !d.reserved.some((r) => r.pid === pid)) return -1;
    const free = d.cup ? d.reserved.findIndex(r => r.pid === pid) : d.seats.findIndex((s) => s === null);
    if (free < 0) return -1;
    d.seats[free] = {
      pid, name, badgeKey, bot: false, level: 'medium', takeover: false, connected: true,
      timeouts: 0, disconnectedAt: null, left: false, cos, gm: gm || undefined,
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
      if (d.cup && msg.t !== 'leave') return;
      // Watchers can only cheer.
      if (msg.t === 'emote') this.onSpectatorEmote(att, msg.e);
      if (msg.t === 'throw') this.onSpectatorThrow(att, msg.s, msg.to);
      if (msg.t === 'leave') { try { ws.close(1000, 'left'); } catch { /* ignore */ } }
      return;
    }
    const seat = d.seats.findIndex((s) => s?.pid === att.pid);
    if (seat < 0) return;
    d.lastActive = Date.now();

    switch (msg.t) {
      case 'mark': {
        if (!d.battle || d.phase !== 'playing' || !d.game || !validTarget(d.game, seat, msg.target)) return;
        const t = msg.target;
        // Only relay known fields, never arbitrary client payloads.
        d.marks = toggle(d.marks ?? [], seat, t.type === 'pawn' ? { type: t.type, seat: t.seat } : t.type === 'wall' ? { type: t.type, x: t.x, y: t.y, o: t.o } : { type: t.type, x: t.x, y: t.y });
        this.sendMarks(seat);
        return this.commit();
      }
      case 'formation': case 'swap': case 'shuffle': case 'answer': {
        if (!d.battle || d.phase !== 'lobby' || d.matchmade) return;
        const host = d.seats[d.hostSeat];
        if (msg.t === 'formation') {
          if (seat !== d.hostSeat || !['Opposite', 'Parallel', 'Adjacent', 'Random'].includes(msg.choice)) return;
          d.battle = msg.choice;
        } else if (msg.t === 'shuffle') {
          if (seat !== d.hostSeat) return;
          for (let i = 3; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [d.seats[i], d.seats[j]] = [d.seats[j], d.seats[i]];
          }
        } else if (msg.t === 'swap') {
          const to = msg.to;
          if (!Number.isInteger(to) || to < 0 || to >= 4 || to === seat || d.swap) return;
          if (d.seats[to]) {
            d.swap = { from: seat, to };
            this.broadcastRoom();
            return this.commit();
          }
          [d.seats[to], d.seats[seat]] = [d.seats[seat], null];
        } else {
          if (!d.swap || (seat !== d.swap.to && seat !== d.swap.from)) return;
          const { from, to } = d.swap;
          if (msg.yes === true && seat === to) [d.seats[from], d.seats[to]] = [d.seats[to], d.seats[from]];
        }
        delete d.swap;
        d.hostSeat = d.seats.indexOf(host);
        this.notifySeats();
        this.broadcastRoom();
        return this.commit();
      }
      case 'action': return this.onAction(ws, seat, msg.a, msg.ply);
      case 'emote': return this.onEmote(att.pid, seat, msg.e);
      case 'throw': return this.onThrow(att.pid, seat, msg.s, msg.to);
      case 'addBot': return this.onAddBot(ws, seat, msg.seat, msg.level);
      case 'kick': if (d.cup) return; return this.onKick(ws, seat, msg.seat);
      case 'start': if (d.cup) return; return this.onStart(ws, seat);
      case 'rematch': if (d.cup) return; return this.onRematch(seat);
      case 'leave': return this.onLeave(ws, seat);
      case 'resign': return this.onResign(seat);
      case 'undo': return this.onUndo(ws, seat);
      case 'undoReply': return this.onUndoReply(seat, msg.yes === true);
      case 'listed': return this.onListed(ws, seat, msg.on === true);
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
    if (att.spectator) { this.broadcastRoom(); this.syncLiveWatchers(); return; }
    const stillOpen = this.ctx.getWebSockets(att.pid).some(
      (o) => o !== ws && o.readyState === WebSocket.OPEN,
    );
    if (stillOpen) return;
    const seat = d.seats.findIndex((s) => s?.pid === att.pid);
    if (seat < 0) return;
    const s = d.seats[seat]!;
    if (d.phase === 'lobby' && !d.matchmade) {
      delete d.swap;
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

  private notifySeats() {
    const d = this.data!;
    d.seats.forEach((s, seat) => {
      if (s?.pid) for (const ws of this.ctx.getWebSockets(s.pid)) this.sendTo(ws, { t: 'welcome', seat, room: this.view() });
    });
  }

  // Pings never enter RoomView, live listings or replay events.
  private sendMarks(sender?: number) {
    const d = this.data!, f = d.game?.formation;
    if (!f) return;
    d.seats.forEach((s, i) => {
      if (!s?.pid || (sender !== undefined && team(f, sender) !== team(f, i))) return;
      const marks = (d.marks ?? []).filter(m => team(f, m.seat) === team(f, i));
      for (const ws of this.ctx.getWebSockets(s.pid)) this.sendTo(ws, { t: 'marks', marks });
    });
  }

  private async onAction(ws: WebSocket, seat: number, a: Action, ply: number) {
    const d = this.data!;
    const g = d.game;
    if (d.phase !== 'playing' || !g) return this.err(ws, 'not_playing', 'No game running.');
    if (ply !== g.ply) return this.err(ws, 'stale', 'That move is out of date.');
    if (d.seats[seat]?.bot) return this.err(ws, 'bot_playing', 'A bot is playing for you.');
    if (d.undo) return this.err(ws, 'undo_pending', 'Waiting for an answer about an undo.');
    const e = validate(g, seat, a);
    if (e) return this.err(ws, e, errorText(e));
    this.applyAndBroadcast(seat, sanitize(a), false);
    await this.commit();
  }

  private async onEmote(pid: string, seat: number, e: string) {
    if (this.data?.battle && (PHRASES as readonly string[]).includes(e)) return;
    if (!(ALL_EMOTES as readonly string[]).includes(e)) return;
    const now = Date.now();
    if (now - (this.lastEmote.get(pid) ?? 0) < 1200) return;
    this.lastEmote.set(pid, now);
    this.broadcast({ t: 'emote', seat, e: e as Emote });
  }

  /** A thrown sticker must hit a real seat that isn't the thrower's, while a game is on. */
  private throwTarget(from: number, s: unknown, to: unknown): to is number {
    const d = this.data!;
    return isSticker(s) && !!d.game && Number.isInteger(to) && (to as number) >= 0
      && (to as number) < d.size && to !== from && !!d.seats[to as number];
  }

  private onThrow(pid: string, seat: number, s: unknown, to: unknown) {
    if (!this.throwTarget(seat, s, to)) return;
    // Shares the emote rate limit: a throw is just a messier emote.
    const now = Date.now();
    if (now - (this.lastEmote.get(pid) ?? 0) < 1200) return;
    this.lastEmote.set(pid, now);
    this.broadcast({ t: 'throw', seat, s: s as Sticker, to });
  }

  private onSpectatorThrow(att: Attachment, s: unknown, to: unknown) {
    if (!this.throwTarget(-1, s, to)) return;
    if (!this.spectatorEmotes.allow(att.pid, Date.now())) return;
    this.broadcast({ t: 'throw', seat: -1, s: s as Sticker, to, name: att.name });
  }

  private onSpectatorEmote(att: Attachment, e: string) {
    if (this.data?.battle && (PHRASES as readonly string[]).includes(e)) return;
    if (!(ALL_EMOTES as readonly string[]).includes(e)) return;
    if (!this.spectatorEmotes.allow(att.pid, Date.now())) return;
    this.broadcast({ t: 'emote', seat: -1, e: e as Emote, name: att.name });
  }

  private async onAddBot(ws: WebSocket, seat: number, target: number, level: BotLevel) {
    const d = this.data!;
    if (d.phase !== 'lobby' || seat !== d.hostSeat || d.matchmade || d.battle) return this.err(ws, 'forbidden', 'Only the host can add bots.');
    if (!Number.isInteger(target) || target < 0 || target >= d.size) return;
    if (!ONLINE_BOT_LEVELS.includes(level)) return;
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
    delete d.swap;
    d.seats[target] = null;
    this.broadcastRoom();
    await this.commit();
  }

  private async onStart(ws: WebSocket, seat: number) {
    const d = this.data!;
    if (d.phase !== 'lobby' || seat !== d.hostSeat) return this.err(ws, 'forbidden', 'Only the host can start.');
    if (d.battle && (d.matchmade || d.seats.some(s => !s?.connected || s.bot || s.left))) return this.err(ws, 'incomplete', 'Team Battle requires four connected players.');
    if (!d.battle) this.fillWithBots();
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
    if (d.battle && d.seats.some(s => !s?.connected || s.bot || s.left)) {
      this.broadcastRoom();
      return this.commit();
    }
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
      delete d.swap;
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

  /** Host of a room-code game shows it in (or hides it from) the public Live Games list. */
  private async onListed(ws: WebSocket, seat: number, on: boolean) {
    const d = this.data!;
    if (d.matchmade || seat !== d.hostSeat || d.phase !== 'lobby') {
      return this.err(ws, 'forbidden', 'Only the host can change that before the game starts.');
    }
    d.listed = on;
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

  // ----------------------------------------------------------------- Undo

  private async onUndo(ws: WebSocket, seat: number) {
    const d = this.data!;
    const g = d.game;
    const s = d.seats[seat]!;
    const history = d.history ?? [];
    const refusal = undoRefusal({
      history, seat,
      over: d.phase !== 'playing' || !g || g.winner !== null || g.out[seat] || s.bot,
      pending: !!d.undo,
      used: s.undos ?? 0,
      asked: s.undoAsked ?? -1,
    });
    if (refusal) return this.err(ws, refusal, undoRefusalText(refusal));
    const voters = undoVoters(
      d.seats.map((x, i) => ({ human: !!x && !x.bot && !x.left, out: g!.out[i] })), seat,
    );
    // Someone who is offline can't answer, so don't freeze the game waiting for them.
    if (voters.some((v) => !d.seats[v]!.connected)) {
      return this.err(ws, 'undo_offline', undoRefusalText('undo_offline'));
    }
    s.undoAsked = history[undoTarget(history, seat)].ply;
    if (voters.length === 0) {
      // Only bots to ask: they always agree.
      this.doUndo(seat);
    } else {
      // Freeze the game while the others decide.
      const now = Date.now();
      d.undo = {
        seat, voters, yes: [], deadline: now + UNDO_REPLY_MS,
        turnLeft: d.turnDeadline ? Math.max(0, d.turnDeadline - now) : null,
      };
      d.turnDeadline = null;
      d.botAt = null;
      this.broadcastRoom();
    }
    await this.commit();
  }

  private async onUndoReply(seat: number, yes: boolean) {
    const d = this.data!;
    const u = d.undo;
    if (!u || !u.voters.includes(seat) || u.yes.includes(seat)) return;
    if (!yes) {
      this.undoFailed(seat, 'declined');
    } else {
      u.yes.push(seat);
      if (u.voters.every((v) => u.yes.includes(v))) this.doUndo(u.seat);
      else this.broadcastRoom();
    }
    await this.commit();
  }

  /** Rewind to just before `seat`'s last move (and any bot moves after it). */
  private doUndo(seat: number) {
    const d = this.data!;
    const history = d.history ?? [];
    const i = undoTarget(history, seat);
    if (i < 0 || !d.game) { this.undoFailed(null, 'cancelled'); return; }
    if (d.marks) { delete d.marks; this.sendMarks(); }
    d.game = history[i].before;
    d.counters = history[i].counters;
    append(d.replay, { t: 'undo', seat, state: cloneState(d.game) });
    d.history = history.slice(0, i);
    d.undo = null;
    const s = d.seats[seat]!;
    s.undos = (s.undos ?? 0) + 1;
    // The same ply comes round again with a new move, which may be asked about afresh.
    s.undoAsked = -1;
    this.scheduleTurn();
    this.broadcast({ t: 'undone', seat, room: this.view() });
  }

  /** The request ends without an undo: the paused turn carries on. */
  private undoFailed(by: number | null, reason: 'declined' | 'timeout' | 'cancelled') {
    const d = this.data!;
    const u = d.undo;
    if (!u) return;
    d.undo = null;
    const g = d.game;
    if (u.turnLeft !== null && g && g.winner === null && !d.seats[g.turn]?.bot) {
      d.turnDeadline = Date.now() + resumeTurnMs(u.turnLeft);
      d.botAt = null;
    } else {
      this.scheduleTurn();
    }
    this.broadcast({ t: 'undoNo', seat: u.seat, by, reason, room: this.view() });
  }

  // ---------------------------------------------------------------- Alarm

  async alarm(): Promise<void> {
    const d = this.data;
    if (!d) return;
    const now = Date.now();

    if (d.phase === 'lobby' && d.joinDeadline && now >= d.joinDeadline) {
      d.joinDeadline = null;
      if (d.battle) {
        this.broadcast({ t: 'error', code: 'kicked', message: 'Not all four players connected. Please queue again.' });
        await this.destroy();
        return;
      }
      if (d.cup) {
        const winner = d.seats.findIndex(s => s?.connected && !s.left);
        d.phase = 'ended';
        d.pending = [{ attempts: 0, nextAt: now, match: {
          resultId: crypto.randomUUID(), endedAt: now, code: d.code, size: 2,
          matchmade: true, seats: d.reserved.map(r => ({ ...r, bot: false })),
          winner: winner < 0 ? null : winner, startedAt: 0, plies: 0,
        } }];
        this.broadcastRoom();
      } else if (d.seats.some((s) => s && !s.bot)) {
        this.fillWithBots();
        this.startGame();
      } else {
        await this.destroy();
        return;
      }
    }

    if (d.phase === 'playing' && d.game) {
      // Reconnect windows: hand the seat to a bot.
      d.seats.forEach((s, seat) => {
        if (s && !s.bot && !s.left && !s.connected && s.disconnectedAt
            && now - s.disconnectedAt >= (d.cup ? 120000 : RECONNECT_MS)) {
          if (d.cup) { this.forfeitSeat(seat); return; }
          append(d.replay, { t: 'control', seat, bot: true });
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

    if (d.undo && now >= d.undo.deadline) this.undoFailed(null, 'timeout');

    if (d.phase === 'playing' && d.game && d.game.winner === null && !d.undo) {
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
      } else if (!s.bot && d.turnDeadline === null) {
        // Recover a missing clock without extending another seat’s turn.
        this.scheduleTurn();
      }
    }

    // Watchers alone don't keep a finished room alive.
    if (!d.pending?.length && d.phase !== 'playing' && !this.hasPlayers()
        && !(d.cup && d.joinDeadline) && now - d.lastActive >= IDLE_MS) {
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
    if (joined >= d.reserved.length && ((!d.battle && !d.cup) || d.seats.every(s => s?.connected && !s.left && !s.bot))) {
      this.fillWithBots();
      this.startGame();
    } else {
      this.broadcastRoom();
    }
  }

  private startGame() {
    const d = this.data!;
    if (d.battle && !d.game) {
      if (d.battle === 'Random') d.battle = (['Opposite', 'Adjacent', 'Parallel'] as const)[Math.floor(Math.random() * 3)];
      const order = slots[d.battle];
      d.seats = order.map(i => d.seats[i]);
      d.hostSeat = order.indexOf(d.hostSeat);
      delete d.swap;
    }
    d.phase = 'playing';
    d.game = newGame(d.size);
    d.counters = d.seats.map(() => ({ walls: 0, jumps: 0 }));
    d.owners = d.seats.map(s => s && !s.bot ? s.badgeKey ?? null : null);
    d.rematch = [];
    if (d.battle && d.battle !== 'Random') setupPawns(d.game, d.battle);
    delete d.marks;
    d.queued = false;
    d.joinDeadline = null;
    d.gameStartedAt = Date.now();
    // A different seat opens each round of rematches.
    d.game.turn = d.round % d.size;
    d.round++;
    d.replay = beginReplay(d.game.turn, d.seats.map(s => s?.name ?? '?'), {
      formation: d.game.formation,
      mode: d.matchmade ? 'quick' : 'friends',
      seats: d.seats.map(s => ({ cos: s?.cos, bot: !!s?.bot })),
    });
    d.history = [];
    d.undo = null;
    this.syncLive(true);
    const now = Date.now();
    d.seats.forEach((s) => {
      if (!s) return;
      s.timeouts = 0;
      s.undos = 0;
      s.undoAsked = -1;
      s.disconnectedAt = !s.bot && !s.connected && !s.left ? now : null;
    });
    this.scheduleTurn();
    if (d.battle && d.round === 1) this.notifySeats();
    this.broadcastRoom();
    const bots = d.seats.map((_, i) => (this.realBot(i) ? i : -1)).filter((i) => i >= 0);
    if (bots.length) this.botSay(bots[Math.floor(Math.random() * bots.length)], 'hello');
  }

  private applyAndBroadcast(seat: number, a: Action, auto: boolean) {
    const d = this.data!;
    const before = cloneState(d.game!);
    append(d.replay, { t: 'play', seat, a, auto });
    const counters = d.counters?.map(c => ({ ...c }));
    if (d.counters && !auto && !d.seats[seat]?.bot) {
      const from = before.pawns[seat];
      if (a.type === 'wall') d.counters[seat].walls++;
      else if (Math.abs(a.x - from.x) + Math.abs(a.y - from.y) > 1) d.counters[seat].jumps++;
    }
    applyAction(d.game!, seat, a);
    if (d.marks?.length) { d.marks = expire(d.game!, d.marks, seat); this.sendMarks(); }
    const history = d.history ?? [];
    history.push({ seat, ply: before.ply, auto, bot: !!d.seats[seat]?.bot, before, counters });
    d.history = history.slice(-historyLimit(d.size));
    if (d.game!.winner !== null) this.endGame();
    else this.scheduleTurn();
    this.broadcast({ t: 'played', seat, a, auto, room: this.view() });
    this.botChatter(seat, a, before);
  }

  /** A real bot (not one standing in for a dropped human) in this seat, or null. */
  private realBot(seat: number) {
    const s = this.data!.seats[seat];
    return s && s.bot && !s.takeover ? s : null;
  }

  /** A bot says a quick-chat line, if its voice's odds allow and no bot spoke just now. */
  private botSay(seat: number, moment: BotMoment, line?: string) {
    const s = this.realBot(seat);
    if (!s) return;
    const voice = voiceFor(s.level);
    const now = Date.now();
    if (now - this.lastBotTalk < 2500 || Math.random() > BOT_TALK_ODDS[voice][moment]) return;
    this.lastBotTalk = now;
    this.broadcast({ t: 'emote', seat, e: line ?? botLine(moment, voice) });
  }

  /** After a move: bots gloat over nasty walls, grumble when walled in, and brag or sulk at the end. */
  private botChatter(seat: number, a: Action, before: GameState) {
    const g = this.data!.game;
    if (!g) return;
    if (g.winner !== null) {
      this.lastBotTalk = 0;
      if (this.realBot(g.winner)) { this.botSay(g.winner, 'win'); return; }
      const losers = this.data!.seats.map((_, i) => (i !== g.winner && this.realBot(i) ? i : -1)).filter((i) => i >= 0);
      if (losers.length) this.botSay(losers[Math.floor(Math.random() * losers.length)], 'lose');
      return;
    }
    if (a.type !== 'wall') return;
    const hits = wallImpact(before, g, seat);
    if (biggestDetour(hits) < TAUNT_MIN_STEPS) return;
    if (this.realBot(seat)) {
      // Half the time a classic preset taunt, otherwise a line in the bot's own voice.
      this.botSay(seat, 'gloat', Math.random() < 0.5 ? randomTaunt() : undefined);
      return;
    }
    const victim = hits.find((h) => h.added >= TAUNT_MIN_STEPS && this.realBot(h.seat));
    if (victim) this.botSay(victim.seat, 'walled');
  }

  private forfeitSeat(seat: number) {
    const d = this.data!;
    // Someone dropping out changes who must agree and what a rewind would bring back.
    if (d.undo) this.undoFailed(null, 'cancelled');
    d.history = [];
    append(d.replay, { t: 'out', seat });
    const wasActive = d.game!.turn === seat;
    forfeit(d.game!, seat);
    if (d.marks?.length) { d.marks = expire(d.game!, d.marks, seat); this.sendMarks(); }
    if (d.game!.winner !== null) this.endGame();
    else if (wasActive) this.scheduleTurn();
    this.broadcastRoom();
  }

  private endGame() {
    const d = this.data!;
    d.phase = 'ended';
    d.undo = null;
    for (const s of d.seats) if (s) s.disconnectedAt = null;
    d.turnDeadline = null;
    d.botAt = null;
    d.lastActive = Date.now();
    this.syncLive();
    if (!d.queued && d.game) {
      d.queued = true;
      const job: PendingResult = { attempts: 0, nextAt: d.lastActive };
      const replay = d.replay;
      delete d.replay;
      if (d.game.winner !== null && replay && !replay.incomplete) {
        const code = d.matchmade ? crypto.randomUUID() : undefined;
        const keys = code ? d.seats.map(() => crypto.randomUUID()) : undefined;
        // Private matches are only delivered to their connected participants.
        for (const ws of this.ctx.getWebSockets()) {
          const att = ws.deserializeAttachment() as Attachment | null;
          if (att && !att.spectator && d.seats.some(s => s?.pid === att.pid)) {
            const publishKey = keys?.[d.seats.findIndex(s => s?.pid === att.pid)];
            this.sendTo(ws, { t: 'replay', replay, code, publishKey });
          }
        }
        if (code) {
          job.replay = { code, data: replay, keys, expires: d.lastActive + 30 * 86400000 };
        }
      }
      const game = d.game;
      const seats = d.seats.map((s, i) => ({
        contribution: game.winner !== null && d.counters && d.owners?.[i] && d.owners[i] === s?.badgeKey
          ? {
            player: d.owners[i]!, ...d.counters[i],
            wallless: game.winner === i && !s.bot && !game.walls.some(w => w.by === i),
          } : undefined,
        pid: s && !s.bot ? s.pid : (s?.takeover ? s.pid : null),
        name: s?.name ?? '?',
        bot: !s || (s.bot && !s.takeover),
      }));
      job.match = {
        resultId: crypto.randomUUID(), endedAt: d.lastActive,
        code: d.code, size: d.size, matchmade: d.matchmade, seats,
        winners: d.battle ? seats.map((_, i) => i).filter(i => won(game, i)) : undefined,
        winner: game.winner, plies: game.ply, startedAt: d.gameStartedAt,
      };
      (d.pending ??= []).push(job);
    }
  }

  private scheduleTurn() {
    const d = this.data!;
    d.turnDeadline = null;
    d.botAt = null;
    // A pending undo request keeps the clock stopped; it restarts when the request ends.
    if (d.phase !== 'playing' || !d.game || d.game.winner !== null || d.undo) return;
    const s = d.seats[d.game.turn]!;
    if (s.bot) d.botAt = Date.now() + BOT_THINK_MS + Math.floor(Math.random() * 600);
    else d.turnDeadline = Date.now() + TURN_MS;
  }

  private hasPlayers(): boolean {
    // A closing socket can still be returned during leave/disconnect.
    const open = this.ctx.getWebSockets().filter(ws => ws.readyState === WebSocket.OPEN);
    return open.length > this.watcherCount();
  }

  private nextAlarm(): number | null {
    const d = this.data;
    if (!d) return null;
    const now = Date.now();
    let at = nextAlarmAt(d, IDLE_MS, now, !!d.pending?.length || !!(d.cup && d.joinDeadline) || (d.phase !== 'playing' && this.hasPlayers()));
    for (const job of d.pending ?? []) {
      // Leave a recovery alarm even if the object is evicted mid-write.
      const retry = job.nextAt > now ? job.nextAt : now + 30_000;
      at = Math.min(at ?? retry, retry);
    }
    return at;
  }

  /** Persist state and make sure the next alarm is set. */
  private async commit() {
    // Fast games can keep pushing the turn alarm back indefinitely.
    if (this.data?.phase === 'playing') this.syncLive();
    const due = this.data?.pending?.find(job => job.nextAt <= Date.now());
    await this.save();
    const at = this.nextAlarm();
    const cur = await this.ctx.storage.getAlarm();
    if (at === null) {
      if (cur !== null) await this.ctx.storage.deleteAlarm();
    } else if (cur !== at) {
      await this.ctx.storage.setAlarm(at);
    }
    // Only dispatch work after the result and recovery alarm are durable.
    // Serialize rounds so a recovered rematch reads the preceding rating change.
    if (due && !this.saving && this.data?.pending?.includes(due)) {
      this.saving = true;
      this.ctx.waitUntil(this.flushResult(due));
    }
  }

  private async flushResult(job: PendingResult) {
    if (job.match) {
      try {
        const cup = this.data?.cup;
        const awards = cup ? [] : await recordMatch(this.env, job.match);
        if (cup) {
          const response = await this.env.CUP.getByName(cup).fetch('https://cup/result', {
            method: 'POST', body: JSON.stringify(job.match),
          });
          if (!response.ok) throw Error('Tournament result pending');
        }
        delete job.match;
        for (const award of awards) {
          for (const ws of this.ctx.getWebSockets(award.pid)) {
            const att = ws.deserializeAttachment() as Attachment | null;
            if (att && !att.spectator && att.badgeKey === award.player) {
              this.sendTo(ws, { t: 'badges', ids: award.ids });
            }
          }
        }
      } catch (err) {
        console.error('Match save failed', err);
      }
    }
    if (job.replay) {
      const { code, expires, data } = job.replay;
      try {
        if (expires > Date.now()) {
          await this.env.DB.prepare(
            'INSERT INTO replays (code, expires, data, publish_keys) VALUES (?, ?, ?, ?) ON CONFLICT(code) DO NOTHING',
          ).bind(code, expires, JSON.stringify(data), JSON.stringify(job.replay.keys ?? [])).run();
        }
        delete job.replay;
      } catch (err) {
        console.error('Replay save failed', err);
      }
    }
    this.saving = false;
    const d = this.data!;
    if (job.match || job.replay) {
      job.nextAt = Date.now() + Math.min(3_600_000, 5000 * 2 ** job.attempts++);
    } else {
      d.pending = d.pending?.filter(other => other !== job);
      if (!d.pending?.length) delete d.pending;
    }
    await this.commit();
  }

  private async save() {
    if (this.data) await this.ctx.storage.put('room', this.data);
  }

  private async destroy() {
    if (this.data?.liveAt) this.sendLive({ op: 'del', code: this.data.code });
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.close(1000, 'closed'); } catch { /* ignore */ }
    }
    this.data = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  // ----------------------------------------------------------- Live list

  /** Quick Match games are always public; room-code games only if the host said so. */
  private isPublic(): boolean {
    const d = this.data!;
    return !d.cup && (d.matchmade || !!d.listed);
  }

  /**
   * Keeps this game's entry in the public Live Games list up to date: added when play starts,
   * refreshed on commits at most once per LIVE_REFRESH_MS, removed when
   * the game ends. `force` sends now even if the entry is still fresh.
   */
  private syncLive(force = false) {
    const d = this.data;
    if (!d) return;
    const g = d.game;
    const want = this.isPublic() && d.phase === 'playing' && !!g && g.winner === null;
    const now = Date.now();
    if (!want) {
      if (d.liveAt) {
        d.liveAt = 0;
        this.sendLive({ op: 'del', code: d.code });
      }
      return;
    }
    if (!force && d.liveAt && now - d.liveAt < LIVE_REFRESH_MS) return;
    d.liveAt = now;
    this.sendLive({
      op: 'put',
      game: {
        code: d.code,
        size: d.size,
        matchmade: d.matchmade,
        players: d.seats.map((s, i) => ({
          name: s?.name ?? '?',
          bot: !s || (s.bot && !s.takeover),
          ...(g!.out[i] || s?.left ? { out: true } : {}),
        })),
        startedAt: d.gameStartedAt,
        ply: g!.ply,
        watchers: this.watcherCount(),
      },
    });
  }

  /** A watcher came or went: update the list's watcher count soon, but not on every blip. */
  private syncLiveWatchers() {
    const d = this.data;
    if (d?.liveAt && Date.now() - d.liveAt >= LIVE_WATCHER_SYNC_MS) this.syncLive(true);
  }

  private sendLive(u: LiveUpdate) {
    const stub = this.env.PRESENCE.get(this.env.PRESENCE.idFromName('global'));
    this.ctx.waitUntil(
      stub.fetch('https://presence/live', { method: 'POST', body: JSON.stringify(u) })
        .then((r) => { if (!r.ok) console.error('live list update failed', r.status); })
        .catch((e) => console.error('live list update failed', e)),
    );
  }

  private view(): RoomView {
    const d = this.data!;
    return {
      code: d.code,
      size: d.size,
      phase: d.phase,
      matchmade: d.matchmade,
      battle: d.battle, swap: d.swap,
      hostSeat: d.hostSeat,
      tournament: d.cup ? { deadline: d.joinDeadline } : undefined,
      seats: d.seats.map((s, i) => s ? {
        name: s.name, bot: s.bot, level: s.bot ? s.level : undefined,
        connected: s.bot ? true : s.connected, takeover: s.takeover,
        timeouts: s.timeouts, empty: false, undosLeft: Math.max(0, MAX_UNDOS - (s.undos ?? 0)),
        cos: s.pid && s.cos ? s.cos : undefined,
        gm: s.gm && !s.bot ? true : undefined,
      } : {
        name: d.matchmade ? (d.reserved[i]?.name ?? 'Waiting…') : 'Open seat',
        bot: false, connected: false, takeover: false, timeouts: 0, empty: true, undosLeft: 0,
      }),
      game: d.game,
      turnDeadline: d.turnDeadline,
      now: Date.now(),
      rematch: d.rematch,
      spectators: this.watcherCount(),
      undo: d.undo ? { seat: d.undo.seat, voters: d.undo.voters, yes: d.undo.yes, deadline: d.undo.deadline } : null,
      undoable: this.undoable(),
      listed: this.isPublic(),
    };
  }

  /** The seat that may ask for an undo right now (shows the Undo button), or null. */
  private undoable(): number | null {
    const d = this.data!;
    const g = d.game;
    const history = d.history ?? [];
    const seat = undoSeat(history);
    if (seat === null || !g) return null;
    const s = d.seats[seat];
    if (!s) return null;
    return undoRefusal({
      history, seat,
      over: d.phase !== 'playing' || g.winner !== null || g.out[seat] || s.bot,
      pending: !!d.undo,
      used: s.undos ?? 0,
      asked: s.undoAsked ?? -1,
    }) ? null : seat;
  }

  private sendTo(ws: WebSocket, m: ServerMsg) {
    try { ws.send(JSON.stringify(m)); } catch { /* socket closing */ }
  }

  private broadcast(m: ServerMsg) {
    if (this.data?.phase === 'playing' && (m.t === 'emote' || m.t === 'throw')) {
      append(this.data.replay, m);
    }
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
