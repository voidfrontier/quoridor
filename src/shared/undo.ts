// Undo with the opponents' approval. Pure rules shared by the Room Durable Object
// (online games) and the browser (vs bot and pass & play), so they can be unit-tested.
//
// A player may take back their own latest move while nobody but bots has played since.
// Every other human still in the game must say yes; bots always agree. Taking a move
// back also takes back the bot moves made after it, so it is that player's turn again.

/** Undo requests each player may have accepted per game. */
export const MAX_UNDOS = 3;
/** Opponents have this long to answer an online request; no answer counts as "no". */
export const UNDO_REPLY_MS = 10_000;
/** A turn paused by a refused request gets at least this much time back. */
export const UNDO_MIN_RESUME_MS = 8_000;

export interface UndoEntry {
  seat: number;
  /** Ply before the action, which identifies the move. */
  ply: number;
  /** Made by the turn timer. */
  auto: boolean;
  /** Made by a bot (including a bot playing for a dropped human). */
  bot: boolean;
}

/** Most recent actions to keep: enough to reach back over a full round of bot moves. */
export function historyLimit(players: number): number {
  return players;
}

/**
 * Index in `history` (oldest first) of the action `seat` could take back now, or -1:
 * the seat's latest own action, made by hand, with only bot actions after it.
 */
export function undoTarget(history: readonly UndoEntry[], seat: number): number {
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (h.seat === seat) return h.auto || h.bot ? -1 : i;
    if (!h.bot) return -1;
  }
  return -1;
}

/** The one seat that could ask for an undo right now, or null. */
export function undoSeat(history: readonly UndoEntry[]): number | null {
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (h.bot) continue;
    return h.auto ? null : h.seat;
  }
  return null;
}

export interface VoterSeat {
  /** A human plays this seat (bots and bot takeovers don't vote: they agree). */
  human: boolean;
  /** Forfeited, timed out of the game, or left. */
  out: boolean;
}

/** Seats that must agree before `requester` may undo. Empty means it goes through at once. */
export function undoVoters(seats: readonly VoterSeat[], requester: number): number[] {
  const out: number[] = [];
  seats.forEach((s, i) => { if (i !== requester && s.human && !s.out) out.push(i); });
  return out;
}

export type UndoRefusal =
  | 'undo_over' | 'undo_pending' | 'undo_none' | 'undo_limit' | 'undo_asked';

export interface UndoAsk {
  history: readonly UndoEntry[];
  seat: number;
  /** The game has a winner or isn't running. */
  over: boolean;
  /** Another request is waiting for answers. */
  pending: boolean;
  /** Undos this seat already had accepted this game. */
  used: number;
  /** Ply of the move this seat last asked to take back (-1 if none). */
  asked: number;
}

/** Why `seat` can't ask to undo right now, or null when it may. */
export function undoRefusal(a: UndoAsk, max = MAX_UNDOS): UndoRefusal | null {
  if (a.over) return 'undo_over';
  if (a.pending) return 'undo_pending';
  const i = undoTarget(a.history, a.seat);
  if (i < 0) return 'undo_none';
  if (a.used >= max) return 'undo_limit';
  // One request per move: after a "no", play on.
  if (a.history[i].ply === a.asked) return 'undo_asked';
  return null;
}

export function undoRefusalText(r: UndoRefusal | string): string {
  switch (r) {
    case 'undo_over': return 'The game is over.';
    case 'undo_pending': return 'Already waiting for an answer.';
    case 'undo_none': return 'Nothing to undo.';
    case 'undo_limit': return `You used all ${MAX_UNDOS} undos.`;
    case 'undo_asked': return 'They already said no to that one.';
    case 'undo_offline': return 'Someone is offline, so nobody can say yes.';
    default: return "Can't undo now.";
  }
}

/** Remaining turn time to give back after a refused request. */
export function resumeTurnMs(leftWhenAsked: number): number {
  return Math.max(UNDO_MIN_RESUME_MS, leftWhenAsked);
}
