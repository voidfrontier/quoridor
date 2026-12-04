import { describe, expect, it } from 'vitest';
import {
  LIVE_TTL_MS, LiveBook, type LiveGame, cleanLiveGame, liveAge, liveTitle, sortLive,
} from '../src/shared/live';

const game = (code: string, over: Partial<LiveGame> = {}): LiveGame => ({
  code, size: 2, matchmade: true, startedAt: 0, ply: 0, watchers: 0,
  players: [{ name: 'Alice', bot: false }, { name: 'Pip (bot)', bot: true }],
  ...over,
});

describe('cleanLiveGame', () => {
  it('accepts a good entry and trims names', () => {
    const g = cleanLiveGame({ ...game('ABCDE'), players: [{ name: 'x'.repeat(40), bot: false }, { name: 'B', bot: true, out: true }] });
    expect(g?.players[0].name).toHaveLength(24);
    expect(g?.players[1]).toEqual({ name: 'B', bot: true, out: true });
  });
  it('rejects bad codes, sizes and player counts', () => {
    expect(cleanLiveGame(null)).toBeNull();
    expect(cleanLiveGame(game('abc'))).toBeNull();
    expect(cleanLiveGame({ ...game('ABCDE'), size: 3 })).toBeNull();
    expect(cleanLiveGame({ ...game('ABCDE'), size: 4 })).toBeNull();
  });
});

describe('sortLive', () => {
  it('puts watched and human games first and full games last', () => {
    const quiet = game('AAAAA', { startedAt: 5 });
    const newer = game('BBBBB', { startedAt: 9 });
    const watched = game('CCCCC', { watchers: 3 });
    const full = game('DDDDD', { watchers: 10 });
    const humans = game('EEEEE', { players: [{ name: 'A', bot: false }, { name: 'B', bot: false }] });
    expect(sortLive([full, quiet, humans, watched, newer], 10).map((g) => g.code))
      .toEqual(['CCCCC', 'EEEEE', 'BBBBB', 'AAAAA', 'DDDDD']);
  });
});

describe('LiveBook', () => {
  it('adds, refreshes, removes and expires games', () => {
    const b = new LiveBook();
    b.put(game('AAAAA'), 0);
    b.put(game('BBBBB'), 0);
    b.put(game('AAAAA', { ply: 7 }), 1000);
    expect(b.count(1000)).toBe(2);
    expect(b.list(1000, 10).find((g) => g.code === 'AAAAA')?.ply).toBe(7);
    expect(b.del('BBBBB')).toBe(true);
    expect(b.count(1000)).toBe(1);
    expect(b.count(1000 + LIVE_TTL_MS + 1)).toBe(0);
    expect(b.prune(1000 + LIVE_TTL_MS + 1)).toEqual(['AAAAA']);
    expect(b.size).toBe(0);
  });
  it('caps how many games it tracks and how many it lists', () => {
    const b = new LiveBook(LIVE_TTL_MS, 2);
    expect(b.put(game('AAAAA'), 0)).toBe(true);
    expect(b.put(game('BBBBB'), 0)).toBe(true);
    expect(b.put(game('CCCCC'), 0)).toBe(false);
    expect(b.put(game('CCCCC'), LIVE_TTL_MS + 1)).toBe(true);
    expect(b.list(LIVE_TTL_MS + 1, 10, 1)).toHaveLength(1);
  });
});

describe('labels', () => {
  it('names the players', () => {
    expect(liveTitle(game('AAAAA'))).toBe('Alice vs Pip (bot)');
    expect(liveTitle(game('AAAAA', {
      size: 4,
      players: ['A', 'B', 'C', 'D'].map((name) => ({ name, bot: false })),
    }))).toBe('A, B, C & D');
  });
  it('says how long the game has run', () => {
    expect(liveAge(0, 30_000)).toBe('new');
    expect(liveAge(0, 4 * 60_000)).toBe('4 min');
    expect(liveAge(0, 65 * 60_000)).toBe('1 h 5 min');
  });
});
