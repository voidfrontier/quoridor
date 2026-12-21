// When a Room's next Durable Object alarm should fire. Kept pure so it can be unit tested.
//
// Every alarm is a billed DO request plus storage writes, and the free plan stops ALL Durable
// Objects for the day once its quota is spent (rooms, matchmaking and presence alike). So an
// alarm must never be scheduled for a moment that is already past and that the alarm handler
// will not clear, or the Room re-fires it in a tight loop.

import { RECONNECT_MS } from './protocol';

/** No alarm is ever set closer than this, whatever the deadlines say. */
export const MIN_ALARM_GAP_MS = 1_000;

export interface AlarmSeat {
  bot: boolean;
  left: boolean;
  disconnectedAt: number | null;
}

export interface AlarmRoom {
  phase: string;
  cup?: string;
  joinDeadline: number | null;
  turnDeadline: number | null;
  botAt: number | null;
  undo?: { deadline: number } | null;
  seats: (AlarmSeat | null)[];
  lastActive: number;
}

export function nextAlarmAt(d: AlarmRoom, idleMs: number, now: number, occupied = false): number | null {
  const times: number[] = [];
  if (d.joinDeadline) times.push(d.joinDeadline);
  if (d.turnDeadline) times.push(d.turnDeadline);
  if (d.botAt) times.push(d.botAt);
  if (d.undo) times.push(d.undo.deadline);
  // Reconnect windows only matter mid-game, and only for humans who may still come back:
  // the alarm handler ignores the rest, so counting them would re-fire it forever.
  if (d.phase === 'playing') {
    for (const s of d.seats) {
      if (s && !s.bot && !s.left && s.disconnectedAt) times.push(s.disconnectedAt + (d.cup ? 120000 : RECONNECT_MS));
    }
  } else if (!occupied) {
    times.push(d.lastActive + idleMs + 1000);
  }
  if (!times.length) return null;
  return Math.max(Math.min(...times), now + MIN_ALARM_GAP_MS);
}
