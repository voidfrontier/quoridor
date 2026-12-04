import { describe, expect, it } from 'vitest';
import {
  MAX_UNDOS, UNDO_MIN_RESUME_MS, type UndoEntry, resumeTurnMs, undoRefusal, undoSeat, undoTarget,
  undoVoters,
} from '../src/shared/undo';

const e = (seat: number, ply: number, over: Partial<UndoEntry> = {}): UndoEntry => ({
  seat, ply, auto: false, bot: false, ...over,
});

describe('undoTarget', () => {
  it('finds my last move while the opponent has not played yet', () => {
    const h = [e(1, 0), e(0, 1)];
    expect(undoTarget(h, 0)).toBe(1);
    expect(undoTarget(h, 1)).toBe(-1); // someone moved after seat 1
  });
  it('reaches back over bot moves made after mine', () => {
    const h = [e(0, 0), e(1, 1, { bot: true }), e(2, 2, { bot: true })];
    expect(undoTarget(h, 0)).toBe(0);
    expect(undoSeat(h)).toBe(0);
  });
  it('stops at a human move after mine', () => {
    const h = [e(0, 0), e(1, 1), e(2, 2, { bot: true })];
    expect(undoTarget(h, 0)).toBe(-1);
    expect(undoSeat(h)).toBe(1);
  });
  it('never takes back a timed-out auto move or a bot move', () => {
    expect(undoTarget([e(0, 0, { auto: true })], 0)).toBe(-1);
    expect(undoSeat([e(0, 0, { auto: true })])).toBeNull();
    expect(undoTarget([e(0, 0, { bot: true })], 0)).toBe(-1);
    expect(undoSeat([e(0, 0, { bot: true })])).toBeNull();
    expect(undoSeat([])).toBeNull();
  });
});

describe('undoVoters', () => {
  it('asks every other human still playing; bots and players who are out agree silently', () => {
    const seats = [
      { human: true, out: false },
      { human: false, out: false },
      { human: true, out: false },
      { human: true, out: true },
    ];
    expect(undoVoters(seats, 0)).toEqual([2]);
    expect(undoVoters(seats, 2)).toEqual([0]);
    expect(undoVoters([{ human: true, out: false }, { human: false, out: false }], 0)).toEqual([]);
  });
});

describe('undoRefusal', () => {
  const base = { history: [e(1, 0), e(0, 1)], seat: 0, over: false, pending: false, used: 0, asked: -1 };
  it('allows a fresh request', () => {
    expect(undoRefusal(base)).toBeNull();
  });
  it('refuses when the game is over or another request is waiting', () => {
    expect(undoRefusal({ ...base, over: true })).toBe('undo_over');
    expect(undoRefusal({ ...base, pending: true })).toBe('undo_pending');
  });
  it('refuses when there is nothing of mine to take back', () => {
    expect(undoRefusal({ ...base, seat: 1 })).toBe('undo_none');
  });
  it(`caps accepted undos at ${MAX_UNDOS} per game`, () => {
    expect(undoRefusal({ ...base, used: MAX_UNDOS - 1 })).toBeNull();
    expect(undoRefusal({ ...base, used: MAX_UNDOS })).toBe('undo_limit');
  });
  it('allows one request per move, so a "no" can not be spammed', () => {
    expect(undoRefusal({ ...base, asked: 1 })).toBe('undo_asked');
    expect(undoRefusal({ ...base, asked: 0 })).toBeNull();
  });
});

describe('resumeTurnMs', () => {
  it('gives a paused turn its time back, with a floor so nobody is rushed', () => {
    expect(resumeTurnMs(20_000)).toBe(20_000);
    expect(resumeTurnMs(1_000)).toBe(UNDO_MIN_RESUME_MS);
  });
});
