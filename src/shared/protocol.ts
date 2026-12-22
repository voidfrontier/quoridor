// Wire protocol between the browser and the Room / Matchmaker Durable Objects.

import type { BadgeId } from './achievements';
import type { Action, GameState, PlayerCount } from './rules';
import type { Replay } from './replay';
import type { BotLevel } from './bot';
import type { Cosmetics } from './cosmetics';
import { STICKERS, TAUNTS, TAUNT_EMOTES, type Sticker } from './taunt';
import { PHRASES } from './quickchat';

export { STICKERS, type Sticker };

export const TURN_MS = 30_000;
export const RECONNECT_MS = 30_000;
export const MAX_TIMEOUTS = 3;
export const BOT_THINK_MS = 900;
/** 4-player matchmaking waits this long before filling empty seats with bots. */
export const MATCH_FILL_MS = 45_000;
/** A matched room waits this long for matched players to connect before using bots. */
export const MATCH_JOIN_MS = 15_000;
/** Watchers per room. Every watcher adds one socket message per move, so keep it small. */
export const MAX_SPECTATORS = 10;
/** A watcher may send one emote this often (players: 1.2 s). */
export const SPECTATOR_EMOTE_MS = 3_000;
/** All watchers together may send one emote this often, so a crowd can't flood the board. */
export const SPECTATOR_EMOTE_ROOM_MS = 800;

/** Emotes everyone has: the friendly ones, then the cheeky ones. */
export const EMOTES = ['👍', '😂', '😮', '😡', '🔥', '👋', '🤯', 'GG', ...TAUNT_EMOTES] as const;
/** Emotes unlocked with XP (levels in cosmetics.ts). */
export const UNLOCK_EMOTES = ['🥳', '😎', '🤔', '😭', '💀', '🙏', '👀', '🎉', '💯', '🐢'] as const;
/** Everything that may travel as an emote: tray emotes, the preset taunts and quick-chat phrases. */
export const ALL_EMOTES: readonly string[] = [...EMOTES, ...UNLOCK_EMOTES, ...TAUNTS, ...PHRASES];
/** An emote, taunt or quick-chat phrase (always one of ALL_EMOTES). */
export type Emote = string;

export const COLORS = ['#ff5a5f', '#3ec1ff', '#59d86b', '#ffc93c'] as const;
export const COLOR_NAMES = ['Red', 'Blue', 'Green', 'Yellow'] as const;

export interface SeatView {
  name: string;
  bot: boolean;
  /** Bot difficulty when bot is true. */
  level?: BotLevel;
  /** A human is connected for this seat (bots are always "connected"). */
  connected: boolean;
  /** A bot is playing because the human dropped. */
  takeover: boolean;
  timeouts: number;
  /** Empty lobby seat. */
  empty: boolean;
  /** Undos this player may still have accepted this game. */
  undosLeft: number;
  /** Hat and wall style the human in this seat wears (missing for bots and empty seats). */
  cos?: Cosmetics;
  /** The room checked this player's GM secret. */
  gm?: boolean;
}

/** An undo request waiting for the other players' answers. */
export interface UndoView {
  /** Seat asking to take back its last move. */
  seat: number;
  /** Seats that must agree. */
  voters: number[];
  /** Voters who agreed so far. */
  yes: number[];
  /** Epoch ms (server clock) when the request expires as a "no". */
  deadline: number;
}

export type RoomPhase = 'lobby' | 'playing' | 'ended';

export type Choice = NonNullable<GameState['formation']> | 'Random';
export type Target = Action | { type: 'pawn'; seat: number };
export interface Mark { seat: number; target: Target }
export interface RoomView {
  battle?: Choice;
  swap?: { from: number; to: number };
  code: string;
  size: PlayerCount;
  phase: RoomPhase;
  matchmade: boolean;
  seats: SeatView[];
  hostSeat: number;
  game: GameState | null;
  /** Opaque round identity; optional for rooms that began before this protocol field. */
  roundId?: string;
  /** Epoch ms when the current turn times out (null when not timed). */
  turnDeadline: number | null;
  /** Server clock, for client offset correction. */
  now: number;
  /** Players who asked for a rematch after the game ended. */
  rematch: number[];
  /** People watching without a seat. */
  spectators: number;
  /** Pending undo request, if any. */
  undo: UndoView | null;
  /** The seat that may ask to undo its last move right now, or null. */
  undoable: number | null;
  /** Shown in the public Live Games list while playing (Quick Match, or a host's choice). */
  listed: boolean;
}

export type ClientMsg =
  | { t: 'formation'; choice: Choice }
  | { t: 'shuffle' }
  | { t: 'swap'; to: number }
  | { t: 'answer'; yes: boolean }
  | { t: 'mark'; target: Target }
  | { t: 'action'; a: Action; ply: number }
  | { t: 'emote'; e: Emote }
  /** Throw a sticker at another player's card. */
  | { t: 'throw'; s: Sticker; to: number }
  | { t: 'addBot'; seat: number; level: BotLevel }
  | { t: 'kick'; seat: number }
  | { t: 'start' }
  | { t: 'rematch' }
  | { t: 'leave' }
  /** Give up but stay in the room to watch (4-player games). */
  | { t: 'resign' }
  /** Ask the others to let me take back my last move. */
  | { t: 'undo' }
  /** Answer someone's undo request. */
  | { t: 'undoReply'; yes: boolean }
  /** Host, in the lobby of a room-code game: show it in the public Live Games list or not. */
  | { t: 'listed'; on: boolean }
  | { t: 'ping'; keepalive?: boolean };

// The runtime matches this exact JSON frame. Plain pings still request server time.
export const ROOM_KEEPALIVE = { t: 'ping', keepalive: true } as const satisfies ClientMsg;

export type ServerMsg =
  | { t: 'badges'; ids: BadgeId[] }
  | { t: 'replay'; replay: Replay; code?: string; publishKey?: string; proof?: string; expires?: number }
  /** seat is -1 for a spectator. */
  | { t: 'welcome'; seat: number; room: RoomView; spectator?: boolean }
  | { t: 'room'; room: RoomView }
  | { t: 'played'; seat: number; a: Action; auto: boolean; room: RoomView }
  /** seat is -1 when a spectator sent it; name is then the watcher's nickname. */
  | { t: 'emote'; seat: number; e: Emote; name?: string }
  /** seat threw sticker s at seat `to`. seat is -1 for a spectator, with their nickname. */
  | { t: 'throw'; seat: number; s: Sticker; to: number; name?: string }
  | { t: 'error'; code: string; message: string }
  /** An undo went through: room.game is the board before `seat`'s move. */
  | { t: 'undone'; seat: number; room: RoomView }
  /** An undo request failed. by: the seat that said no, or null when time ran out or it was called off. */
  | { t: 'undoNo'; seat: number; by: number | null; reason: 'declined' | 'timeout' | 'cancelled'; room: RoomView }
  | { t: 'marks'; marks: Mark[] }
  | { t: 'pong'; now?: number };

export type MatchServerMsg =
  | { t: 'queued'; size: PlayerCount; waiting: number; since: number; retrying?: boolean }
  | { t: 'matched'; code: string };

/** Unambiguous code alphabet (no 0/O, 1/I/L). */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function randomCode(len = 5): string {
  const buf = new Uint8Array(len);
  crypto.getRandomValues(buf);
  let s = '';
  for (const b of buf) s += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return s;
}

/** Errors that end a room connection for good (the client stops reconnecting). */
export const FATAL_ROOM_ERRORS = ['not_found', 'room_full', 'in_progress', 'kicked', 'replaced', 'watch_full'];

export function isValidCode(code: string): boolean {
  return /^[A-Z2-9]{5}$/.test(code);
}

export function cleanName(name: unknown): string {
  const s = typeof name === 'string' ? name : '';
  const cleaned = s.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 16);
  return cleaned || 'Guest';
}

export function isValidPid(pid: unknown): pid is string {
  return typeof pid === 'string' && /^[a-zA-Z0-9-]{8,64}$/.test(pid);
}

export const BOT_NAMES = [
  'Bumble', 'Pip', 'Waffles', 'Noodle', 'Ziggy', 'Mochi', 'Turbo', 'Biscuit', 'Pixel', 'Sprout',
];
