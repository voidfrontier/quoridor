// A Session is what the game screen plays against: either a local game
// (hotseat and/or bots, all in the browser) or an online room.

import { type BotLevel, chooseAction } from '../shared/bot';
import { append, beginReplay } from '../shared/replay';
import { saveRecording, type Recording } from './recordings';
import { uuid } from './guest';
import { championMove, type ChampionTiming } from './champion';
import { perfEnabled, perfEpoch, recordPerfOperation } from './performance/telemetry';
import type { Emote, RoomView, ServerMsg } from '../shared/protocol';
import {
  type Action, type GameState, type PlayerCount, applyAction, cloneState, distances, newGame, validate,
} from '../shared/rules';
import {
  type UndoEntry, MAX_UNDOS, historyLimit, undoRefusal, undoSeat, undoTarget, undoVoters,
} from '../shared/undo';
import type { RoomConnection } from './net';
import { DEFAULT_COSMETICS, type Cosmetics } from '../shared/cosmetics';
import {
  type Sticker, TAUNT_EMOTES, TAUNT_MIN_STEPS, biggestDetour, randomTaunt, wallImpact,
} from '../shared/taunt';
import { BOT_TALK_ODDS, type BotMoment, botLine, botReply, isPhrase, voiceFor } from '../shared/quickchat';

export interface SeatInfo {
  name: string;
  /** 'local' = a human on this device, 'remote' = a human elsewhere. */
  kind: 'local' | 'remote' | 'bot';
  level?: BotLevel;
  connected: boolean;
  takeover: boolean;
  timeouts: number;
  /** Hat and wall style (undefined: classic). */
  cos?: Cosmetics;
  /** Game master: gets a GM tag. */
  gm?: boolean;
}

import type { Mark, Target } from '../shared/protocol';
export type SessionEvent =
  | { k: 'marks'; marks: Mark[] }
  | { k: 'sync' }
  | { k: 'played'; seat: number; a: Action; auto: boolean; before: GameState }
  /** seat -1: a watcher sent it, name says who. */
  | { k: 'emote'; seat: number; e: Emote; name?: string }
  /** seat threw a sticker at `to` (seat -1: a watcher, name says who). */
  | { k: 'throw'; seat: number; s: Sticker; to: number; name?: string }
  | { k: 'error'; code: string; message: string }
  | { k: 'room' }
  /** Someone asked to take back their last move; see session.undo. */
  | { k: 'undoAsk'; seat: number }
  /** The board went back to before `seat`'s move. voters: who had to agree (empty: only bots). */
  | { k: 'undone'; seat: number; before: GameState; voters: number[] }
  /** An undo request failed. by: who said no (null: time ran out or called off). */
  | { k: 'undoNo'; seat: number; by: number | null; reason: 'declined' | 'timeout' | 'cancelled' };

export interface UndoPending {
  seat: number;
  voters: number[];
  yes: number[];
  /** Local-clock ms when the request runs out, or null (pass & play waits). */
  deadline: number | null;
}

export interface Session {
  mark?(target: Target): void;
  recording?: Recording;
  readonly mode: 'local' | 'online';
  /** Local or server-issued opaque identity, stable across sync and through results. */
  readonly roundId: string | null;
  state: GameState;
  seats: SeatInfo[];
  /** Seat whose view is "mine" (board rotation, win/lose sounds). null for hotseat and watchers. */
  viewSeat: number | null;
  /** This device watches an online room without a seat. */
  watching: boolean;
  /** How many people are watching without a seat (online only). */
  spectators: number;
  /** Local-clock ms when the current turn times out, or null. */
  turnDeadline: number | null;
  ended: boolean;
  canAct(seat: number): boolean;
  act(a: Action): void;
  /** Undo request waiting for answers, or null. */
  undo: UndoPending | null;
  /** The seat that may ask to take back its last move from this device now, or null. */
  undoSeat(): number | null;
  undosLeft(seat: number): number;
  requestUndo(): void;
  /** Seats whose answer this device gives for the pending request. */
  undoVotersHere(): number[];
  replyUndo(yes: boolean): void;
  /** Send an emote. `as` picks the sender on a shared device (pass & play). */
  emote(e: Emote, as?: number): void;
  /** Throw a sticker at seat `to`. `as` picks the thrower on a shared device. */
  throwAt(s: Sticker, to: number, as?: number): void;
  /** Who sends emotes and throws from this device right now (-1: a watcher). */
  sender(): number;
  rematch(): void;
  rematchVotes(): number[];
  /** Give up but stay to watch (online only). */
  resign(): void;
  leave(): void;
  on(cb: (e: SessionEvent) => void): () => void;
}

abstract class Base {
  recording?: Recording;
  private cbs = new Set<(e: SessionEvent) => void>();
  on(cb: (e: SessionEvent) => void) { this.cbs.add(cb); return () => { this.cbs.delete(cb); }; }
  protected emit(e: SessionEvent) { for (const cb of this.cbs) cb(e); }
}

export interface LocalSeatConfig { kind: 'local' | 'bot'; level?: BotLevel; name: string; cos?: Cosmetics; gm?: boolean }

export class LocalSession extends Base implements Session {
  readonly mode = 'local' as const;
  state: GameState;
  seats: SeatInfo[];
  viewSeat: number | null;
  turnDeadline = null;
  ended = false;
  readonly watching = false;
  readonly spectators = 0;
  private botTimer: number | null = null;
  /** Bumped to drop a champion move still being worked out. */
  private champJob = 0;
  private round = 0;
  private currentRoundId = uuid();
  get roundId() { return this.currentRoundId; }
  private alive = true;
  undo: UndoPending | null = null;
  private history: Array<UndoEntry & { before: GameState }> = [];
  private undosUsed: number[];
  private undoAsked: number[];
  private lastBotTalk = 0;

  constructor(readonly n: PlayerCount, cfg: LocalSeatConfig[], private readonly localMode: 'bot' | 'hotseat') {
    super();
    this.seats = cfg.map((c) => ({
      name: c.name, kind: c.kind, level: c.level, connected: true, takeover: false, timeouts: 0, gm: c.gm,
      cos: c.kind === 'bot' && c.level === 'champion'
        ? { ...DEFAULT_COSMETICS, ...c.cos, skin: 'gojo' } : c.cos,
    }));
    const humans = cfg.map((c, i) => (c.kind === 'local' ? i : -1)).filter((i) => i >= 0);
    this.viewSeat = humans.length === 1 ? humans[0] : null;
    this.state = newGame(n);
    this.undosUsed = new Array(n).fill(0);
    this.undoAsked = new Array(n).fill(-1);
    const start = () => beginReplay(this.state.turn, this.seats.map(s => s.name), {
      mode: this.localMode, champion: (this.localMode === 'bot' && cfg[1]?.level === 'champion') || undefined, seats: this.seats.map(s => ({ cos: s.cos, bot: s.kind === 'bot' })),
    });
    let replay = start();
    this.on(e => {
      if (e.k === 'sync') {
        this.recording = undefined;
        replay = start();
      } else if (e.k === 'played') {
        append(replay, { t: 'play', seat: e.seat, a: e.a, auto: e.auto });
        if (this.ended && !replay.incomplete) {
          const access = replay.info?.champion ? {
            // Separate local uploads from server-issued UUIDv4 codes.
            code: uuid().replace(/^(.{14})4/, '$1b'),
            publishKey: uuid(),
            expires: replay.started + 30 * 86400000,
          } : {};
          this.recording = saveRecording({ replay, seat: this.viewSeat, ...access });
        }
      } else if (e.k === 'undone') {
        append(replay, { t: 'undo', seat: e.seat, state: cloneState(this.state) });
      } else if (!this.ended && (e.k === 'throw' || e.k === 'emote')) {
        if (e.k === 'throw') append(replay, { ...e, t: 'throw' });
        else append(replay, { ...e, t: 'emote' });
      }
    });
    queueMicrotask(() => this.pump());
    this.botHello();
  }

  /** One bot says hi when a round starts (now and then). */
  private botHello() {
    const bots = this.seats.map((x, i) => (x.kind === 'bot' ? i : -1)).filter((i) => i >= 0);
    if (bots.length) this.botSay(bots[Math.floor(Math.random() * bots.length)], 'hello', 1200);
  }

  /**
   * A bot says a quick-chat line for a moment, if its voice's odds allow and it hasn't
   * just spoken. Returns whether it will talk.
   */
  botSay(seat: number, moment: BotMoment, delay = 700): boolean {
    const s = this.seats[seat];
    if (s?.kind !== 'bot') return false;
    const voice = voiceFor(s.level);
    const now = Date.now();
    if (now - this.lastBotTalk < 2500 || Math.random() > BOT_TALK_ODDS[voice][moment]) return false;
    this.lastBotTalk = now;
    const line = botLine(moment, voice);
    window.setTimeout(() => { if (this.alive) this.emit({ k: 'emote', seat, e: line }); }, delay);
    return true;
  }

  canAct(seat: number) {
    return !this.ended && !this.undo && this.seats[seat]?.kind === 'local' && this.state.turn === seat;
  }

  undoSeat(): number | null {
    const seat = undoSeat(this.history);
    if (seat === null || this.seats[seat]?.kind !== 'local') return null;
    return undoRefusal({
      history: this.history, seat, over: this.ended || this.state.out[seat], pending: !!this.undo,
      used: this.undosUsed[seat], asked: this.undoAsked[seat],
    }) ? null : seat;
  }

  undosLeft(seat: number) { return Math.max(0, MAX_UNDOS - (this.undosUsed[seat] ?? 0)); }

  requestUndo() {
    const seat = this.undoSeat();
    if (seat === null) return;
    this.undoAsked[seat] = this.history[undoTarget(this.history, seat)].ply;
    const voters = undoVoters(this.seats.map((x, i) => ({ human: x.kind === 'local', out: this.state.out[i] })), seat);
    this.stopBot();
    if (voters.length === 0) { this.doUndo(seat, voters); return; }
    // Pass & play: the others answer on this device.
    this.undo = { seat, voters, yes: [], deadline: null };
    this.emit({ k: 'undoAsk', seat });
  }

  undoVotersHere() { return this.undo ? this.undo.voters.filter((v) => !this.undo!.yes.includes(v)) : []; }

  replyUndo(yes: boolean) {
    const u = this.undo;
    if (!u) return;
    if (yes) { this.doUndo(u.seat, u.voters); return; }
    this.undo = null;
    this.emit({ k: 'undoNo', seat: u.seat, by: u.voters[0] ?? null, reason: 'declined' });
    this.pump();
  }

  private doUndo(seat: number, voters: number[]) {
    const i = undoTarget(this.history, seat);
    this.undo = null;
    if (i < 0) { this.emit({ k: 'undoNo', seat, by: null, reason: 'cancelled' }); this.pump(); return; }
    const before = this.state;
    this.state = cloneState(this.history[i].before);
    this.history = this.history.slice(0, i);
    this.undosUsed[seat]++;
    this.undoAsked[seat] = -1;
    this.ended = false;
    this.emit({ k: 'undone', seat, before, voters });
    this.pump();
  }

  private stopBot() {
    if (this.botTimer !== null) clearTimeout(this.botTimer);
    this.botTimer = null;
    this.champJob++;
  }

  act(a: Action) {
    const seat = this.state.turn;
    if (!this.canAct(seat)) return;
    const err = validate(this.state, seat, a);
    if (err) { this.emit({ k: 'error', code: err, message: err }); return; }
    this.apply(seat, a);
  }

  private apply(seat: number, a: Action) {
    const before = cloneState(this.state);
    this.history.push({ seat, ply: before.ply, auto: false, bot: this.seats[seat].kind === 'bot', before });
    this.history = this.history.slice(-historyLimit(this.n));
    applyAction(this.state, seat, a);
    if (this.state.winner !== null) this.ended = true;
    this.emit({ k: 'played', seat, a, auto: false, before });
    if (this.state.winner !== null) this.botGameOver();
    else if (a.type === 'wall') this.botWallTalk(seat, before);
    this.pump();
  }

  /** After a wall: a bot that placed a nasty one gloats, a bot that got hit grumbles. */
  private botWallTalk(by: number, before: GameState) {
    const hits = wallImpact(before, this.state, by);
    // The champion brags about smaller detours too.
    const champ = this.seats[by].level === 'champion';
    if (biggestDetour(hits) < (champ ? 2 : TAUNT_MIN_STEPS)) return;
    if (this.seats[by].kind === 'bot') {
      // Half the time a classic preset taunt, otherwise a line in the bot's own voice.
      const voice = voiceFor(this.seats[by].level);
      if (Date.now() - this.lastBotTalk < 2500 || Math.random() > BOT_TALK_ODDS[voice].gloat) return;
      this.lastBotTalk = Date.now();
      this.emit({ k: 'emote', seat: by, e: !champ && Math.random() < 0.5 ? randomTaunt() : botLine('gloat', voice) });
      return;
    }
    const victim = hits.find((h) => h.added >= TAUNT_MIN_STEPS && this.seats[h.seat].kind === 'bot');
    if (victim) this.botSay(victim.seat, 'walled', 900);
  }

  /** The champion likes to remind everyone when it has pulled ahead of the humans. */
  private champBanter(seat: number) {
    if (this.ended) return;
    const d = distances(this.state);
    const humans = this.seats.map((x, i) => (x.kind === 'local' && !this.state.out[i] ? i : -1)).filter((i) => i >= 0);
    if (humans.length && humans.every((h) => d[seat] < d[h])) this.botSay(seat, 'lead', 500);
  }

  /** When the game ends, the winning bot brags or a losing bot says its piece. */
  private botGameOver() {
    const w = this.state.winner!;
    this.lastBotTalk = 0;
    if (this.seats[w].kind === 'bot') {
      this.botSay(w, 'win', 1100);
      // The champion's victory lap: a tomato for the human it just beat.
      const human = this.seats.findIndex((x) => x.kind === 'local');
      if (this.seats[w].level === 'champion' && human >= 0) {
        window.setTimeout(() => { if (this.alive) this.emit({ k: 'throw', seat: w, s: '🍅', to: human }); }, 2600);
      }
      return;
    }
    const losers = this.seats.map((x, i) => (x.kind === 'bot' && i !== w ? i : -1)).filter((i) => i >= 0);
    if (losers.length) this.botSay(losers[Math.floor(Math.random() * losers.length)], 'lose', 1100);
  }

  /** Let bots move after a short "thinking" pause. */
  private pump() {
    if (!this.alive || this.ended || this.undo || this.botTimer !== null) return;
    const seat = this.state.turn;
    const s = this.seats[seat];
    if (s.kind !== 'bot') return;
    if (s.level === 'champion') { this.pumpChampion(seat); return; }
    this.botTimer = window.setTimeout(() => {
      this.botTimer = null;
      if (!this.alive || this.ended || this.undo || this.state.turn !== seat) return;
      const difficulty = s.level ?? 'medium';
      const started = perfEnabled() ? performance.now() : undefined;
      const a = chooseAction(this.state, difficulty);
      if (started !== undefined) recordPerfOperation('bot', performance.now() - started, {
        mode: this.localMode, players: this.n, difficulty, execution: 'main_thread',
      });
      this.apply(seat, a);
    }, 650 + Math.random() * 500);
  }

  /** The champion thinks in a worker while the usual pause runs; it plays when both are done. */
  private pumpChampion(seat: number) {
    const ply = this.state.ply, round = this.round, job = ++this.champJob;
    let timing: ChampionTiming | undefined;
    const epoch = perfEnabled() ? perfEpoch() : undefined;
    const thinking = championMove(cloneState(this.state), epoch !== undefined
      ? (sample) => { if (perfEpoch() === epoch) timing = sample; } : undefined);
    this.botTimer = window.setTimeout(() => {
      void thinking.then((a) => {
        if (job !== this.champJob) return; // stopped or replaced meanwhile
        this.botTimer = null;
        // The board may have moved on meanwhile (undo, rematch, leaving).
        if (!this.alive || this.ended || this.undo || this.round !== round
            || this.state.ply !== ply || this.state.turn !== seat) { this.pump(); return; }
        // Record only responses accepted by the live session (not cancelled jobs).
        if (timing && perfEpoch() === epoch) recordPerfOperation('bot', timing.durationMs, {
          mode: this.localMode, players: this.n, difficulty: 'champion', execution: timing.execution,
        });
        if (validate(this.state, seat, a)) {
          const started = perfEnabled() ? performance.now() : undefined;
          a = chooseAction(this.state, 'hard');
          if (started !== undefined) recordPerfOperation('bot', performance.now() - started, {
            mode: this.localMode, players: this.n, difficulty: 'champion', execution: 'main_thread_fallback',
          });
        }
        this.apply(seat, a);
        if (a.type === 'move') this.champBanter(seat);
      });
    }, 500 + Math.random() * 300);
  }

  sender() { return this.viewSeat ?? this.state.turn; }

  emote(e: Emote, as?: number) {
    const seat = as ?? this.sender();
    this.emit({ k: 'emote', seat, e });
    if (this.seats[seat]?.kind !== 'bot') this.botAnswer(seat, 'emote', undefined, isPhrase(e) ? e : undefined);
  }

  throwAt(s: Sticker, to: number, as?: number) {
    const seat = as ?? this.sender();
    if (to === seat || !this.seats[to]) return;
    this.emit({ k: 'throw', seat, s, to });
    if (this.seats[to].kind === 'bot') this.botAnswer(seat, 'throw', to);
  }

  /** Bots talk back now and then: an emote for an emote, a sticker for a sticker. */
  private botAnswer(from: number, what: 'emote' | 'throw', hit?: number, said?: string) {
    const now = Date.now();
    if (now - this.lastBotTalk < 4000) return;
    const bots = this.seats.map((x, i) => (x.kind === 'bot' && !this.state.out[i] ? i : -1)).filter((i) => i >= 0);
    const bot = hit ?? bots[Math.floor(Math.random() * bots.length)];
    if (bot === undefined || this.seats[bot]?.kind !== 'bot') return;
    const voice = voiceFor(this.seats[bot].level);
    // Bots answer a phrase more often than an emote: someone talked to them.
    const reply = said !== undefined ? botReply(said, voice) : null;
    const odds = voice === 'champ' ? 1 : what === 'throw' ? 0.5 : reply ? BOT_TALK_ODDS[voice].reply : 0.3;
    if (Math.random() > odds) return;
    this.lastBotTalk = now;
    window.setTimeout(() => {
      if (!this.alive) return;
      if (what === 'throw') this.emit({ k: 'throw', seat: bot, s: Math.random() < 0.5 ? '🍅' : '💩', to: from });
      else this.emit({ k: 'emote', seat: bot, e: reply ?? TAUNT_EMOTES[Math.floor(Math.random() * TAUNT_EMOTES.length)] });
    }, 900 + Math.random() * 700);
  }

  rematch() {
    this.stopBot();
    this.round++;
    this.currentRoundId = uuid();
    this.state = newGame(this.n);
    this.state.turn = this.round % this.n;
    this.ended = false;
    this.undo = null;
    this.history = [];
    this.undosUsed.fill(0);
    this.undoAsked.fill(-1);
    this.emit({ k: 'sync' });
    this.pump();
    this.botHello();
  }

  rematchVotes() { return []; }
  resign() { /* only online */ }

  leave() {
    this.alive = false;
    this.stopBot();
  }
}

function sameAction(a: Action, b: Action): boolean {
  return a.x === b.x && a.y === b.y &&
    (a.type === 'move' ? b.type === 'move' : b.type === 'wall' && a.o === b.o);
}

export class OnlineSession extends Base implements Session {
  readonly mode = 'online' as const;
  get roundId(): string | null {
    const id = this.room.roundId;
    // A legacy server/round cannot safely deduplicate a local quest result.
    return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ? id : null;
  }
  state: GameState;
  seats: SeatInfo[] = [];
  viewSeat: number | null;
  watching: boolean;
  spectators = 0;
  turnDeadline: number | null = null;
  ended = false;
  room: RoomView;
  undo: UndoPending | null = null;
  private off: Array<() => void> = [];
  // The protocol has a ply, seat and action but no request ID. Do not infer
  // latency if more than one submission could account for the same played event.
  private pendingAck: { ply: number; seat: number; action: Action; started: number | null; epoch: number } | null = null;

  /** seat is -1 for a watcher. */
  constructor(readonly conn: RoomConnection, seat: number, room: RoomView) {
    super();
    this.viewSeat = seat >= 0 ? seat : null;
    this.watching = seat < 0;
    this.room = room;
    this.state = room.game!;
    this.applyRoom(room);
    this.off.push(conn.on((m) => this.onMsg(m)));
    if (perfEnabled()) this.off.push(conn.onStatus((online) => {
      if (!online) this.pendingAck = null;
    }));
  }

  private applyRoom(room: RoomView) {
    this.room = room;
    this.seats = room.seats.map((s, i) => ({
      name: s.name,
      kind: s.bot && !s.takeover ? 'bot' : i === this.viewSeat ? 'local' : 'remote',
      level: s.level,
      connected: s.connected,
      takeover: s.takeover,
      timeouts: s.timeouts,
      cos: s.cos,
      gm: s.gm,
    }));
    this.turnDeadline = room.turnDeadline ? room.turnDeadline - this.conn.clockOffset : null;
    this.ended = room.phase === 'ended';
    if (!this.ended) this.recording = undefined;
    this.spectators = room.spectators ?? 0;
    const u = room.undo ?? null;
    this.undo = u ? { ...u, deadline: u.deadline - this.conn.clockOffset } : null;
  }

  mark(target: Target) { this.conn.send({ t: 'mark', target }); }
  private onMsg(m: ServerMsg) {
    switch (m.t) {
      case 'marks': this.emit({ k: 'marks', marks: m.marks }); break;
      case 'replay':
        this.recording = saveRecording({ replay: m.replay, code: m.code, publishKey: m.publishKey, proof: m.proof, expires: m.expires, seat: this.viewSeat });
        break;
      case 'welcome':
        this.pendingAck = null;
        this.viewSeat = m.seat >= 0 ? m.seat : null;
        this.watching = m.seat < 0;
        this.applyRoom(m.room);
        if (m.room.game) { this.state = m.room.game; this.emit({ k: 'sync' }); }
        break;
      case 'played': {
        const before = this.state;
        this.applyRoom(m.room);
        const next = m.room.game!;
        const pending = this.pendingAck;
        this.pendingAck = null;
        if (pending && pending.started !== null && pending.epoch === perfEpoch() && !m.auto && pending.seat === m.seat
            && pending.ply === before.ply && next.ply === pending.ply + 1
            && sameAction(pending.action, m.a)) {
          recordPerfOperation('action_ack', performance.now() - pending.started, {
            mode: 'online', players: before.n, action: m.a.type,
          });
        }
        if (next.ply === before.ply + 1) {
          this.state = next;
          this.emit({ k: 'played', seat: m.seat, a: m.a, auto: m.auto, before });
        } else {
          this.state = next;
          this.emit({ k: 'sync' });
        }
        break;
      }
      case 'room': {
        const asked = this.undo;
        this.applyRoom(m.room);
        if (this.undo && (!asked || asked.seat !== this.undo.seat || asked.deadline !== this.undo.deadline)) {
          this.pendingAck = null;
          this.emit({ k: 'undoAsk', seat: this.undo.seat });
        }
        const g = m.room.game;
        if (g && (g.ply !== this.state.ply || g.out.some((o, i) => o !== this.state.out[i])
            || g.winner !== this.state.winner || g.turn !== this.state.turn)) {
          this.pendingAck = null;
          this.state = g;
          this.emit({ k: 'sync' });
        }
        this.emit({ k: 'room' });
        break;
      }
      case 'undone': {
        this.pendingAck = null;
        const before = this.state;
        const voters = this.undo?.voters ?? [];
        this.applyRoom(m.room);
        this.state = m.room.game!;
        this.emit({ k: 'undone', seat: m.seat, before, voters });
        break;
      }
      case 'undoNo':
        this.applyRoom(m.room);
        this.emit({ k: 'undoNo', seat: m.seat, by: m.by, reason: m.reason });
        this.emit({ k: 'room' });
        break;
      case 'emote': this.emit({ k: 'emote', seat: m.seat, e: m.e, name: m.name }); break;
      case 'throw': this.emit({ k: 'throw', seat: m.seat, s: m.s, to: m.to, name: m.name }); break;
      case 'error':
        // An unrelated error could arrive while a submission is pending.
        // Skip the ambiguous sample but keep a same-ply guard until state advances.
        if (this.pendingAck) this.pendingAck.started = null;
        this.emit({ k: 'error', code: m.code, message: m.message });
        break;
    }
  }

  canAct(seat: number) {
    return !this.ended && !this.undo && this.viewSeat !== null && seat === this.viewSeat && this.state.turn === seat
      && this.seats[seat]?.kind === 'local' && this.conn.online;
  }

  act(a: Action) {
    if (this.viewSeat === null || !this.canAct(this.state.turn)) return;
    const err = validate(this.state, this.viewSeat, a);
    if (err) { this.emit({ k: 'error', code: err, message: err }); return; }
    if (perfEnabled()) {
      if (this.pendingAck?.ply === this.state.ply) this.pendingAck.started = null;
      else this.pendingAck = {
        ply: this.state.ply, seat: this.viewSeat, action: { ...a }, started: performance.now(), epoch: perfEpoch(),
      };
    }
    this.conn.send({ t: 'action', a, ply: this.state.ply });
  }

  undoSeat(): number | null {
    const u = this.room.undoable ?? null;
    return u !== null && u === this.viewSeat && !this.watching && this.conn.online ? u : null;
  }

  undosLeft(seat: number) { return this.room.seats[seat]?.undosLeft ?? 0; }
  requestUndo() { if (this.undoSeat() !== null) this.conn.send({ t: 'undo' }); }

  undoVotersHere() {
    const me = this.viewSeat;
    const u = this.undo;
    return u && me !== null && u.voters.includes(me) && !u.yes.includes(me) ? [me] : [];
  }

  replyUndo(yes: boolean) { if (this.undo) this.conn.send({ t: 'undoReply', yes }); }

  sender() { return this.viewSeat ?? -1; }
  emote(e: Emote) { this.conn.send({ t: 'emote', e }); }
  throwAt(s: Sticker, to: number) {
    if (to !== this.viewSeat && this.room.seats[to] && !this.room.seats[to].empty) this.conn.send({ t: 'throw', s, to });
  }
  rematch() { this.pendingAck = null; this.conn.send({ t: 'rematch' }); }
  rematchVotes() { return this.room.rematch; }
  resign() { this.conn.send({ t: 'resign' }); }

  leave() {
    this.pendingAck = null;
    this.conn.send({ t: 'leave' });
    for (const o of this.off) o();
    window.setTimeout(() => this.conn.close(), 100);
  }

  detach() { this.pendingAck = null; for (const o of this.off) o(); }
}
