import { describe, expect, it } from 'vitest';
import {
  PRESENCE_TTL_MS, PresenceBook, clampPeople, isPresenceState, presenceLabel, tally,
} from '../src/shared/presence';

describe('presenceLabel', () => {
  it('stays hidden while offline or with few players', () => {
    expect(presenceLabel(null)).toBeNull();
    expect(presenceLabel({ online: 4, playing: 4, queue: 0, watching: 0 })).toBeNull();
  });
  it('shows online, playing and queue, skipping zeros', () => {
    expect(presenceLabel({ online: 5, playing: 0, queue: 0, watching: 0 })).toBe('5 online');
    expect(presenceLabel({ online: 15, playing: 12, queue: 3, watching: 0 })).toBe('15 online · 12 playing · 3 in queue');
    expect(presenceLabel({ online: 9, playing: 0, queue: 2, watching: 2 })).toBe('9 online · 2 in queue');
  });
});

describe('tally', () => {
  it('counts every mode as playing except the menu, the queue and watching', () => {
    expect(tally([
      { state: 'menu', people: 1 }, { state: 'queue', people: 1 }, { state: 'online', people: 1 },
      { state: 'bot', people: 1 }, { state: 'local', people: 3 }, { state: 'watch', people: 1 },
    ])).toEqual({ online: 8, playing: 5, queue: 1, watching: 1 });
  });
});

describe('PresenceBook', () => {
  it('keeps one entry per guest and forgets silent ones', () => {
    const b = new PresenceBook();
    b.beat('aaaaaaaa', 'menu', 1, 0);
    b.beat('aaaaaaaa', 'bot', 1, 1000);
    b.beat('bbbbbbbb', 'queue', 1, 1000);
    expect(b.counts(2000)).toEqual({ online: 2, playing: 1, queue: 1, watching: 0 });
    expect(b.counts(1000 + PRESENCE_TTL_MS + 1)).toEqual({ online: 0, playing: 0, queue: 0, watching: 0 });
    expect(b.prune(1000 + PRESENCE_TTL_MS + 1).sort()).toEqual(['aaaaaaaa', 'bbbbbbbb']);
    expect(b.size).toBe(0);
  });
  it('refuses new ids when full, unless old ones expired', () => {
    const b = new PresenceBook(100, 2);
    expect(b.beat('a1111111', 'menu', 1, 0)).toBe(true);
    expect(b.beat('b2222222', 'menu', 1, 0)).toBe(true);
    expect(b.beat('c3333333', 'menu', 1, 50)).toBe(false);
    expect(b.beat('a1111111', 'bot', 1, 50)).toBe(true);
    expect(b.beat('c3333333', 'menu', 1, 500)).toBe(true);
  });
});

describe('input checks', () => {
  it('validates states and clamps head counts', () => {
    expect(isPresenceState('local')).toBe(true);
    expect(isPresenceState('lobby')).toBe(false);
    expect(clampPeople(9)).toBe(4);
    expect(clampPeople(0)).toBe(1);
    expect(clampPeople('3')).toBe(1);
  });
});
