import { describe, expect, it } from 'vitest';
import {
  checkIn, cleanJourney, earnedJourneyDays, hasJourneyReceipt, JOURNEY_RECEIPTS_PER_DAY, journeyView, localDayKey,
  recordJourneyAction, recordJourneyMatch, revealJourneyRewards, type JourneyMatch, type JourneyState,
} from '../src/shared/daily-journey';

const DAY = '2026-12-22';
function dateOffset(day: string, days: number) {
  return new Date(Date.parse(day + 'T00:00:00.000Z') + days * 86_400_000).toISOString().slice(0, 10);
}
function game(id: string, changes: Partial<JourneyMatch> = {}): JourneyMatch {
  return { id, mode: 'bot', won: true, players: 4, botLevel: 'hard', rounds: 4, ...changes };
}
function complete(state: JourneyState, day: string) {
  for (let match = 0; match < 3; match++) state = recordJourneyMatch(state, day, game(day + ':' + match)).state;
  return state;
}

describe('Daily Journey', () => {
  it('rotates discovery alternatives and credits only the matching action once', () => {
    const actions = ['share_replay', 'community_replay', 'publish_replay', 'open_replay'] as const;
    for (const [i, action] of actions.entries()) {
      const day = dateOffset(DAY, i);
      const initial = checkIn(cleanJourney(null), day).state;
      const quest = journeyView(initial, day).quests[2];
      expect(quest.discovery?.action).toBe(action);
      const wrong = recordJourneyAction(initial, day, actions[(i + 1) % actions.length]);
      expect(wrong.completedQuestIds).toEqual([]);
      const result = recordJourneyAction(wrong.state, day, action);
      expect(result.completedQuestIds).toEqual([quest.id]);
      expect(result.state.receipts).toEqual(initial.receipts);
      expect(recordJourneyAction(result.state, day, action).completedQuestIds).toEqual([]);
      expect(recordJourneyAction(initial, dateOffset(day, -1), action).state).toEqual(initial);
      expect(recordJourneyAction(complete(initial, day), day, action).rewards).toEqual([]);
    }
  });

  it('uses the local calendar date and validates day labels', () => {
    expect(localDayKey(new Date(2026, 0, 3, 23, 59))).toBe('2026-01-03');
    expect(localDayKey(new Date(NaN))).toBe('');
    const state = cleanJourney(null);
    for (const invalid of ['', '2026-02-30', '2026-13-01', '2026-1-1']) {
      expect(checkIn(state, invalid).state).toBe(state);
    }
  });

  it('checks in once per local day and adds a new day without losing previous entitlement', () => {
    const state = cleanJourney(null);
    const first = checkIn(state, DAY);
    expect(first.checkin).toBe(true);
    expect(journeyView(state, DAY).checkedInToday).toBe(false);
    expect(journeyView(first.state, DAY).checkedInToday).toBe(true);
    expect(journeyView(first.state, dateOffset(DAY, 1)).checkedInToday).toBe(false);
    expect(first.rewards).toEqual([{ id: 'checkin:' + DAY, kind: 'checkin', xp: 5, label: 'Daily check-in' }]);
    expect(state.activeDays).toBe(0);
    expect(checkIn(first.state, DAY)).toMatchObject({ rewards: [], checkin: false });
    expect(checkIn(first.state, DAY).state).toBe(first.state);
    const next = checkIn(first.state, dateOffset(DAY, 1));
    expect(next.state).toMatchObject({ streak: 2, bestStreak: 2, activeDays: 2, journeyDays: 0 });
    expect(next.state.pendingRewards).toHaveLength(2);
  });

  it('computes streaks across calendar boundaries and awards milestones only once', () => {
    let state = cleanJourney(null);
    const earned: string[] = [];
    // DST in many zones occurs during March; streak arithmetic is calendar based.
    for (let i = 0; i < 7; i++) {
      const next = checkIn(state, dateOffset('2026-03-05', i));
      earned.push(...next.rewards.filter(r => r.kind === 'streak').map(r => r.id));
      state = next.state;
    }
    expect(state).toMatchObject({ streak: 7, bestStreak: 7, activeDays: 7 });
    expect(earned).toEqual(['streak:3', 'streak:7']);
    for (let i = 8; i < 15; i++) {
      const next = checkIn(state, dateOffset('2026-03-05', i));
      expect(next.rewards.filter(r => r.kind === 'streak')).toHaveLength(0);
      state = next.state;
    }
    expect(state).toMatchObject({ streak: 7, bestStreak: 7, activeDays: 14 });
  });

  it('blocks a backwards clock and resets only consecutive streaks after missed days', () => {
    const before = complete(cleanJourney(null), DAY);
    const laterDay = dateOffset(DAY, 2);
    const later = checkIn(before, laterDay).state;
    expect(later).toMatchObject({ activeDays: 2, streak: 1, bestStreak: 1, journeyDays: 1 });
    expect(checkIn(later, DAY).state).toBe(later);
    expect(recordJourneyMatch(later, DAY, game('before')).state).toBe(later);
    const view = journeyView(later, DAY);
    expect(view.clockBlocked).toBe(true);
    expect(view.day).toBe(laterDay);
    expect(journeyView(later, laterDay).clockBlocked).toBe(false);
    expect(checkIn(later, dateOffset(laterDay, 1)).state.streak).toBe(2);
  });

  it('always has three deterministic quests including at least two completable offline', () => {
    const combinations = new Set<string>();
    for (let i = 0; i < 24; i++) {
      const day = dateOffset(DAY, i);
      const initial = cleanJourney(null);
      const tasks = journeyView(initial, day).quests;
      expect(tasks).toHaveLength(3);
      expect(tasks.map(q => q.id)).toEqual(journeyView(initial, day).quests.map(q => q.id));
      expect(tasks[0].id).toBe('finish_two');
      expect(new Set(tasks.map(q => q.id)).size).toBe(3);
      combinations.add(tasks.map(q => q.id).join(','));
      const allDone = complete(initial, day);
      expect(journeyView(allDone, day).completedQuests).toBe(3);
    }
    expect(combinations.size).toBe(12);
  });

  it('does not count short matches or duplicate result ids, including after midnight', () => {
    let state = checkIn(cleanJourney(null), DAY).state;
    const short = recordJourneyMatch(state, DAY, game('short', { rounds: 3 }));
    expect(short.state).toBe(state);
    expect(journeyView(state, DAY).quests.every(q => q.progress === 0)).toBe(true);
    const next = recordJourneyMatch(state, DAY, game('real'));
    state = next.state;
    expect(hasJourneyReceipt(state, 'real')).toBe(true);
    expect(hasJourneyReceipt(state, 'short')).toBe(false);
    expect(journeyView(state, DAY).quests[0].progress).toBe(1);
    expect(recordJourneyMatch(state, DAY, game('real')).state).toBe(state);
    const tomorrow = dateOffset(DAY, 1);
    const duplicate = recordJourneyMatch(state, tomorrow, game('real'));
    expect(duplicate.checkin).toBe(true);
    expect(hasJourneyReceipt(duplicate.state, 'real')).toBe(true);
    expect(duplicate.rewards.map(r => r.kind)).toEqual(['checkin']);
    expect(journeyView(duplicate.state, tomorrow).quests.every(q => q.progress === 0)).toBe(true);
  });

  it('pays two-quest and full completion bonuses once and separates reveal from XP', () => {
    let state = cleanJourney(null);
    const earned = [];
    const completedIds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const result = recordJourneyMatch(state, DAY, game('result-' + i));
      earned.push(...result.rewards);
      completedIds.push(...result.completedQuestIds);
      state = result.state;
    }
    expect(earned.filter(r => r.kind === 'daily').map(r => r.xp)).toEqual([40]);
    expect(earned.filter(r => r.kind === 'full').map(r => r.xp)).toEqual([10]);
    expect(new Set(completedIds).size).toBe(3);
    expect(completedIds).toHaveLength(3);
    expect(state).toMatchObject({ dailyRewardEarned: true, fullRewardEarned: true, journeyDays: 1 });
    const revealed = revealJourneyRewards(state);
    expect(revealed.pendingRewards).toHaveLength(0);
    expect(state.pendingRewards.length).toBeGreaterThan(0);
    expect(recordJourneyMatch(revealed, DAY, game('extra')).rewards).toHaveLength(0);
    expect(revealJourneyRewards(revealed)).toBe(revealed);
  });

  it('earns all three collectible milestones only through separate completed quest days', () => {
    let state = cleanJourney(null);
    const earned: number[] = [];
    let offset = 0;
    for (let i = 0; i < 31; i++) {
      // Miss a day and check in without completing the quests.
      if (i === 4) state = checkIn(state, dateOffset(DAY, offset++)).state;
      const day = dateOffset(DAY, offset++);
      for (let match = 0; match < 3; match++) {
        const result = recordJourneyMatch(state, day, game(day + ':' + match));
        earned.push(...result.rewards.flatMap(r => r.collectible ? [r.collectible] : []));
        state = result.state;
      }
    }
    expect(earned).toEqual([7, 14, 30]);
    expect(earnedJourneyDays(state)).toBe(31);
    expect(state.activeDays).toBe(32);
    expect(state.pendingRewards.length).toBeLessThanOrEqual(20);
    expect(state.receipts.length).toBeLessThanOrEqual(7);
  });

  it('caps receipts per day without evicting ids and prevents new progress when saturated', () => {
    let state = checkIn(cleanJourney(null), DAY).state;
    for (let i = 0; i < JOURNEY_RECEIPTS_PER_DAY; i++) {
      state = recordJourneyMatch(state, DAY, game('m:' + i)).state;
    }
    expect(state.receipts.find(r => r.day === DAY)?.ids.length).toBe(JOURNEY_RECEIPTS_PER_DAY);
    expect(state.receipts[0].ids[0]).toBe('m:0');
    expect(recordJourneyMatch(state, DAY, game('overflow')).state).toBe(state);
    expect(recordJourneyMatch(state, DAY, game('m:0')).state).toBe(state);
    const tomorrow = dateOffset(DAY, 1);
    expect(recordJourneyMatch(state, tomorrow, game('new')).state.questProgress.finish_two).toBe(1);
  });

  it('sanitizes corrupt storage, progress and pending rewards; round trips valid state', () => {
    const valid = complete(cleanJourney(null), DAY);
    expect(cleanJourney(JSON.parse(JSON.stringify(valid)))).toMatchObject({
      ...valid,
      questProgress: expect.objectContaining(valid.questProgress),
    });
    const bad = cleanJourney({
      version: 1, day: DAY, activeDays: 5, streak: 999_999, bestStreak: 999_999, journeyDays: 999_999,
      questProgress: { finish_two: 9999, unknown: 999 }, receipts: [{ day: DAY, ids: ['ok', 'ok', null, '<script>'] }],
      pendingRewards: [{ id: 'streak:3', xp: 9999 }, { id: 'fake:award', xp: 9999 }],
    });
    expect(bad).toMatchObject({ activeDays: 5, streak: 5, bestStreak: 5, journeyDays: 5 });
    expect(bad.questProgress.finish_two).toBe(2);
    expect(bad.questProgress).not.toHaveProperty('unknown');
    expect(bad.receipts[0].ids).toEqual(['ok']);
    expect(bad.pendingRewards).toEqual([{ id: 'streak:3', kind: 'streak', xp: 25, label: '3-day streak' }]);
    expect(cleanJourney({ version: 97, activeDays: 999 }).activeDays).toBe(0);
  });
});
