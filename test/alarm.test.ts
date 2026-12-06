import { describe, expect, it } from 'vitest';
import { type AlarmRoom, MIN_ALARM_GAP_MS, nextAlarmAt } from '../src/shared/alarm';
import { RECONNECT_MS } from '../src/shared/protocol';

const IDLE = 600_000;
const room = (over: Partial<AlarmRoom> = {}): AlarmRoom => ({
  phase: 'playing', joinDeadline: null, turnDeadline: null, botAt: null, undo: null,
  seats: [{ bot: false, left: false, disconnectedAt: null }, { bot: false, left: false, disconnectedAt: null }],
  lastActive: 0, ...over,
});

describe('nextAlarmAt', () => {
  it('picks the earliest deadline', () => {
    expect(nextAlarmAt(room({ turnDeadline: 50_000, botAt: 40_000 }), IDLE, 0)).toBe(40_000);
  });

  it('counts the reconnect window of a disconnected human mid-game', () => {
    const r = room({ turnDeadline: 99_000 });
    r.seats[1]!.disconnectedAt = 10_000;
    expect(nextAlarmAt(r, IDLE, 0)).toBe(10_000 + RECONNECT_MS);
  });

  it('ignores a stale reconnect window after the game ended (the hot-loop bug)', () => {
    const now = 1_000_000;
    const r = room({ phase: 'ended', lastActive: now - 5_000 });
    r.seats[1]!.disconnectedAt = now - 120_000; // window long past
    expect(nextAlarmAt(r, IDLE, now)).toBe(now - 5_000 + IDLE + 1000);
  });

  it('ignores seats that left or are bots', () => {
    const now = 1_000_000;
    const r = room({ turnDeadline: now + 20_000 });
    r.seats[0] = { bot: false, left: true, disconnectedAt: now - 120_000 };
    r.seats[1] = { bot: true, left: false, disconnectedAt: now - 120_000 };
    expect(nextAlarmAt(r, IDLE, now)).toBe(now + 20_000);
  });

  it('never schedules in the past', () => {
    const now = 1_000_000;
    expect(nextAlarmAt(room({ turnDeadline: now - 60_000 }), IDLE, now)).toBe(now + MIN_ALARM_GAP_MS);
  });

  it('returns null when nothing is pending', () => {
    expect(nextAlarmAt(room(), IDLE, 0)).toBeNull();
  });
});
