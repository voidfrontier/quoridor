import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_COSMETICS, xpForLevel } from '../src/shared/cosmetics';

const KEY = 'qp.progress';
const goodGame = { mode: 'bot' as const, won: true, players: 4, botLevel: 'hard' as const, rounds: 6 };

function storageFixture(old?: object) {
  const data = new Map<string, string>();
  if (old) data.set(KEY, JSON.stringify(old));
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  });
  return data;
}
async function freshProgress() {
  vi.resetModules();
  return import('../src/client/progress');
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 22, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('credits Kingslayer once across concurrent notifications and reloading progress', async () => {
  storageFixture({ xp: 80 });
  const p = await freshProgress();
  expect(await Promise.all([p.awardKingslayer(), p.awardKingslayer()])).toEqual([500, 0]);
  const next = await freshProgress();
  expect(await next.awardKingslayer()).toBe(0);
  expect(next.xp()).toBe(580);
});

describe('Daily Journey progress transaction', () => {
  it('pays once when a copied replay link completes the daily goal, including across reload', async () => {
    storageFixture();
    const p = await freshProgress();
    await p.awardGame({ ...goodGame, won: false }, 'loss');
    expect(p.journeyStatus().completedQuests).toBe(1);
    const before = p.xp();
    await Promise.all([p.refreshJourney('share_replay'), p.refreshJourney('share_replay')]);
    const reloaded = await freshProgress();
    await reloaded.refreshJourney('share_replay');
    expect(reloaded.xp()).toBe(before + 40);
    expect(reloaded.journeyStatus()).toMatchObject({ completedQuests: 2, journeyDays: 1 });
  });

  it('migrates old XP and preserves the existing first-win marker; check-in is once even concurrently', async () => {
    const old = { ...DEFAULT_COSMETICS, xp: xpForLevel(5), fresh: ['wall:candy'], winDay: '2026-12-22' };
    const data = storageFixture(old);
    // Simulate a supported browser lock. Every mutation must use the progress key.
    const request = vi.fn((_name: string, run: () => unknown) => Promise.resolve(run()));
    vi.stubGlobal('navigator', { locks: { request } });
    const p = await freshProgress();
    await Promise.all([p.refreshJourney(), p.refreshJourney()]);
    expect(request).toHaveBeenCalledWith(KEY, expect.any(Function));
    expect(p.xp()).toBe(old.xp + 5);
    expect(p.journeyStatus()).toMatchObject({ streak: 1, activeDays: 1, journeyDays: 0, checkedInToday: true, firstWinToday: true });
    const stored = JSON.parse(data.get(KEY)!);
    expect(stored).toMatchObject({ xp: old.xp + 5, winDay: old.winDay, fresh: old.fresh, journey: { day: '2026-12-22', activeDays: 1 } });
    const reloaded = await freshProgress();
    await reloaded.refreshJourney();
    expect(reloaded.xp()).toBe(old.xp + 5);
  });

  it('credits a completed game and its quest rewards once, even across reload; reveal never adds XP', async () => {
    const data = storageFixture();
    const p = await freshProgress();
    await p.refreshJourney();
    expect(p.xp()).toBe(5);
    const a = await p.awardGame(goodGame, 'round-a');
    expect(a.lines.some(l => l.label === 'First win today')).toBe(true);
    const b = await p.awardGame(goodGame, 'round-b');
    expect(b.gained).toBeGreaterThan(0);
    expect(p.journeyStatus()).toMatchObject({ dailyRewardEarned: true, journeyDays: 1, firstWinToday: true });
    const expectedXp = p.xp();
    const saved = JSON.parse(data.get(KEY)!);
    expect(saved.xp).toBe(expectedXp);
    expect(saved.journey.dailyRewardEarned).toBe(true);
    const reloaded = await freshProgress();
    const duplicate = await reloaded.awardGame(goodGame, 'round-b');
    expect(duplicate.gained).toBe(0);
    expect(reloaded.xp()).toBe(expectedXp);
    const reveals = await reloaded.revealJourney();
    expect(reveals.map(r => r.id)).toContain('daily:2026-12-22');
    expect(await reloaded.revealJourney()).toEqual([]);
    expect(reloaded.xp()).toBe(expectedXp);
    expect(reloaded.journeyStatus().pendingRewards).toEqual([]);
  });

  it('preserves legacy game XP without a round ID and never credits short games or missing ID', async () => {
    storageFixture();
    const p = await freshProgress();
    await p.refreshJourney();
    const legacy = await p.awardGame(goodGame, null);
    expect(legacy.gained).toBeGreaterThan(0);
    const short = await p.awardGame({ ...goodGame, rounds: 3 }, 'short-round');
    expect(short.gained).toBe(0);
    expect(p.journeyStatus().quests.every(q => q.progress === 0)).toBe(true);
  });

  it('blocks old calendar day check-ins and does not re-award the first-win bonus on rollback', async () => {
    storageFixture();
    const p = await freshProgress();
    await p.awardGame(goodGame, 'day-one');
    const before = p.xp();
    vi.setSystemTime(new Date(2026, 11, 21, 12));
    await p.refreshJourney();
    expect(p.xp()).toBe(before);
    expect(p.journeyStatus().clockBlocked).toBe(true);
    const game = await p.awardGame(goodGame, 'old-day');
    expect(game.lines.some(l => l.label === 'First win today')).toBe(false);
    expect(game.lines.some(l => l.label === 'Daily check-in')).toBe(false);
  });

  it('keeps rewards idempotent in memory when local storage is denied', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw Error('blocked'); },
      setItem: () => { throw Error('blocked'); },
    });
    const p = await freshProgress();
    await p.refreshJourney();
    await p.refreshJourney();
    expect(p.xp()).toBe(5);
    expect(p.journeyStatus().storageAvailable).toBe(false);
    expect((await p.revealJourney()).map(r => r.id)).toEqual(['checkin:2026-12-22']);
    expect(await p.revealJourney()).toEqual([]);
    expect(p.xp()).toBe(5);
  });
});
