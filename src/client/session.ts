// A Session is what the game screen plays against: either a local game
// (hotseat and/or bots, all in the browser) or an online room.

import { type BotLevel, chooseAction } from '../shared/bot';
import type { Emote, RoomView, ServerMsg } from '../shared/protocol';
import {
  type Action, type GameState, type PlayerCount, applyAction, cloneState, newGame, validate,
} from '../shared/rules';
import type { RoomConnection } from './net';

export interface SeatInfo {
  name: string;
  /** 'local' = a human on this device, 'remote' = a human elsewhere. */
  kind: 'local' | 'remote' | 'bot';
  level?: BotLevel;
  connected: boolean;
  takeover: boolean;
  timeouts: number;
}

export type SessionEvent =
  | { k: 'sync' }
  | { k: 'played'; seat: number; a: Action; auto: boolean; before: GameState }
  /** seat -1: a watcher sent it, name says who. */
  | { k: 'emote'; seat: number; e: Emote; name?: string }
  | { k: 'error'; code: string; message: string }
  | { k: 'room' };

export interface Session {
  readonly mode: 'local' | 'online';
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
  emote(e: Emote): void;
  rematch(): void;
  rematchVotes(): number[];
  /** Give up but stay to watch (online only). */
  resign(): void;
  leave(): void;
  on(cb: (e: SessionEvent) => void): () => void;
}

abstract class Base {
  private cbs = new Set<(e: SessionEvent) => void>();
  on(cb: (e: SessionEvent) => void) { this.cbs.add(cb); return () => { this.cbs.delete(cb); }; }
  protected emit(e: SessionEvent) { for (const cb of this.cbs) cb(e); }
}

export interface LocalSeatConfig { kind: 'local' | 'bot'; level?: BotLevel; name: string }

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
  private round = 0;
  private alive = true;

  constructor(readonly n: PlayerCount, cfg: LocalSeatConfig[]) {
    super();
    this.seats = cfg.map((c) => ({
      name: c.name, kind: c.kind, level: c.level, connected: true, takeover: false, timeouts: 0,
    }));
    const humans = cfg.map((c, i) => (c.kind === 'local' ? i : -1)).filter((i) => i >= 0);
    this.viewSeat = humans.length === 1 ? humans[0] : null;
    this.state = newGame(n);
    queueMicrotask(() => this.pump());
  }

  canAct(seat: number) {
    return !this.ended && this.seats[seat]?.kind === 'local' && this.state.turn === seat;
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
    applyAction(this.state, seat, a);
    if (this.state.winner !== null) this.ended = true;
    this.emit({ k: 'played', seat, a, auto: false, before });
    this.pump();
  }

  /** Let bots move after a short "thinking" pause. */
  private pump() {
    if (!this.alive || this.ended || this.botTimer !== null) return;
    const seat = this.state.turn;
    const s = this.seats[seat];
    if (s.kind !== 'bot') return;
    this.botTimer = window.setTimeout(() => {
      this.botTimer = null;
      if (!this.alive || this.ended || this.state.turn !== seat) return;
      const a = chooseAction(this.state, s.level ?? 'medium');
      this.apply(seat, a);
    }, 650 + Math.random() * 500);
  }

  emote(e: Emote) {
    const seat = this.viewSeat ?? this.state.turn;
    this.emit({ k: 'emote', seat, e });
  }

  rematch() {
    if (this.botTimer !== null) clearTimeout(this.botTimer);
    this.botTimer = null;
    this.round++;
    this.state = newGame(this.n);
    this.state.turn = this.round % this.n;
    this.ended = false;
    this.emit({ k: 'sync' });
    this.pump();
  }

  rematchVotes() { return []; }
  resign() { /* only online */ }

  leave() {
    this.alive = false;
    if (this.botTimer !== null) clearTimeout(this.botTimer);
  }
}

export class OnlineSession extends Base implements Session {
  readonly mode = 'online' as const;
  state: GameState;
  seats: SeatInfo[] = [];
  viewSeat: number | null;
  watching: boolean;
  spectators = 0;
  turnDeadline: number | null = null;
  ended = false;
  room: RoomView;
  private off: Array<() => void> = [];

  /** seat is -1 for a watcher. */
  constructor(readonly conn: RoomConnection, seat: number, room: RoomView) {
    super();
    this.viewSeat = seat >= 0 ? seat : null;
    this.watching = seat < 0;
    this.room = room;
    this.state = room.game!;
    this.applyRoom(room);
    this.off.push(conn.on((m) => this.onMsg(m)));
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
    }));
    this.turnDeadline = room.turnDeadline ? room.turnDeadline - this.conn.clockOffset : null;
    this.ended = room.phase === 'ended';
    this.spectators = room.spectators ?? 0;
  }

  private onMsg(m: ServerMsg) {
    switch (m.t) {
      case 'welcome':
        this.viewSeat = m.seat >= 0 ? m.seat : null;
        this.watching = m.seat < 0;
        this.applyRoom(m.room);
        if (m.room.game) { this.state = m.room.game; this.emit({ k: 'sync' }); }
        break;
      case 'played': {
        const before = this.state;
        this.applyRoom(m.room);
        const next = m.room.game!;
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
        this.applyRoom(m.room);
        const g = m.room.game;
        if (g && (g.ply !== this.state.ply || g.out.some((o, i) => o !== this.state.out[i])
            || g.winner !== this.state.winner || g.turn !== this.state.turn)) {
          this.state = g;
          this.emit({ k: 'sync' });
        }
        this.emit({ k: 'room' });
        break;
      }
      case 'emote': this.emit({ k: 'emote', seat: m.seat, e: m.e, name: m.name }); break;
      case 'error': this.emit({ k: 'error', code: m.code, message: m.message }); break;
    }
  }

  canAct(seat: number) {
    return !this.ended && this.viewSeat !== null && seat === this.viewSeat && this.state.turn === seat
      && this.seats[seat]?.kind === 'local' && this.conn.online;
  }

  act(a: Action) {
    if (this.viewSeat === null || !this.canAct(this.state.turn)) return;
    const err = validate(this.state, this.viewSeat, a);
    if (err) { this.emit({ k: 'error', code: err, message: err }); return; }
    this.conn.send({ t: 'action', a, ply: this.state.ply });
  }

  emote(e: Emote) { this.conn.send({ t: 'emote', e }); }
  rematch() { this.conn.send({ t: 'rematch' }); }
  rematchVotes() { return this.room.rematch; }
  resign() { this.conn.send({ t: 'resign' }); }

  leave() {
    this.conn.send({ t: 'leave' });
    for (const o of this.off) o();
    window.setTimeout(() => this.conn.close(), 100);
  }

  detach() { for (const o of this.off) o(); }
}
