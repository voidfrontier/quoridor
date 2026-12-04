// Who gets a seat and who watches when someone opens a room's socket. Pure, so it can be
// unit-tested; the Room Durable Object (src/server/room.ts) applies the answer.

import { MAX_SPECTATORS } from './protocol';

export type Admission = 'seat' | 'watch' | 'watch_full';

export interface AdmissionInput {
  /** This guest already holds a seat they haven't left (a reload or a second tab). */
  seated: boolean;
  /** A free seat would be given to this guest (lobby with room, or a reserved matchmade seat). */
  canSeat: boolean;
  /** The guest asked to watch (?watch=1). */
  watch: boolean;
  /** Other guests watching right now. */
  watchers: number;
}

/**
 * A player coming back always gets their seat, even from a "watch" link. Anyone else who
 * asked to watch, or who finds no free seat (full lobby, game running or over, a player who
 * already left), watches instead of being turned away, while there is room for watchers.
 */
export function admit(i: AdmissionInput, max = MAX_SPECTATORS): Admission {
  if (i.seated) return 'seat';
  if (!i.watch && i.canSeat) return 'seat';
  return i.watchers >= max ? 'watch_full' : 'watch';
}

/**
 * Rate limit for watcher emotes: one per guest every `perGuestMs`, and one for the whole
 * crowd every `roomMs`. Returns true when the emote may go out.
 */
export class EmoteGate {
  private last = new Map<string, number>();
  private lastAny = -Infinity;

  constructor(private perGuestMs: number, private roomMs: number) {}

  allow(pid: string, now: number): boolean {
    if (now - (this.last.get(pid) ?? -Infinity) < this.perGuestMs) return false;
    if (now - this.lastAny < this.roomMs) return false;
    this.last.set(pid, now);
    this.lastAny = now;
    if (this.last.size > 64) {
      for (const [k, t] of this.last) if (now - t >= this.perGuestMs) this.last.delete(k);
    }
    return true;
  }
}
