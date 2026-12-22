// Offline-first, deterministic Daily Journey. This is local cosmetic/XP progress,
// not trusted competitive evidence. The caller persists state and awarded XP together.
export interface JourneyReward {
  id: string;
  label: string;
  xp: number;
  kind: 'checkin' | 'streak' | 'daily' | 'full' | 'collection';
  collectible?: 7 | 14 | 30;
}

const discoveries = [
  { action: 'open_replay', hint: 'Open a replay' },
  { action: 'share_replay', hint: 'Use Share to copy a replay link' },
  { action: 'community_replay', hint: 'Open a game in Community Replays' },
  { action: 'publish_replay', hint: 'Publish a replay with everyone’s consent' },
] as const;
export type JourneyAction = typeof discoveries[number]['action'];

export interface JourneyQuest {
  discovery?: typeof discoveries[number];
  id: string;
  label: string;
  target: number;
  progress: number;
  completed: boolean;
}

export interface JourneyMatch {
  id: string;
  mode: 'online' | 'bot' | 'hotseat';
  won: boolean;
  players: 2 | 4;
  botLevel?: 'easy' | 'medium' | 'hard' | 'champion';
  rounds: number;
}

interface ReceiptDay {
  day: string;
  ids: string[];
}

export interface JourneyState {
  version: 1;
  /** Last observed local calendar date; never move backwards. */
  day: string;
  streak: number;
  bestStreak: number;
  activeDays: number;
  /** Distinct days on which two of three quests were completed. */
  journeyDays: number;
  questProgress: Record<string, number>;
  dailyRewardEarned: boolean;
  fullRewardEarned: boolean;
  receipts: ReceiptDay[];
  /** Rewards already granted, waiting only for a visual reveal. */
  pendingRewards: JourneyReward[];
}

export interface JourneyView {
  day: string;
  streak: number;
  bestStreak: number;
  activeDays: number;
  journeyDays: number;
  quests: JourneyQuest[];
  completedQuests: number;
  dailyRewardEarned: boolean;
  fullRewardEarned: boolean;
  pendingRewards: JourneyReward[];
  clockBlocked: boolean;
  checkedInToday: boolean;
}

export interface JourneyUpdate {
  state: JourneyState;
  rewards: JourneyReward[];
  completedQuestIds: string[];
  checkin: boolean;
}

export const JOURNEY_RECEIPTS_PER_DAY = 128;
const RECEIPT_DAYS = 7;
const PENDING_LIMIT = 20;
const MAX_COUNTER = 100_000;
const DAY_MS = 86_400_000;

const empty = (): JourneyState => ({
  version: 1, day: '', streak: 0, bestStreak: 0, activeDays: 0, journeyDays: 0,
  questProgress: {}, dailyRewardEarned: false, fullRewardEarned: false, receipts: [], pendingRewards: [],
});

/** Use UTC only for arithmetic on local date labels, not to choose a player's day.
 * Calendar day arithmetic remains correct across DST and timezone changes. */
function ordinal(day: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const n = Date.parse(day + 'T00:00:00.000Z');
  if (!Number.isFinite(n) || new Date(n).toISOString().slice(0, 10) !== day) return null;
  return n / DAY_MS;
}

export function localDayKey(date = new Date()): string {
  if (!Number.isFinite(date.getTime())) return '';
  return String(date.getFullYear()).padStart(4, '0') + '-' +
    String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}

interface QuestDef {
  id: string;
  label: string;
  target: number;
  discovery?: typeof discoveries[number];
  counts(game: JourneyMatch): boolean;
}

const won = (g: JourneyMatch) => g.won && g.mode !== 'hotseat';
const mediumPlus = (g: JourneyMatch) => g.botLevel === 'medium' || g.botLevel === 'hard' || g.botLevel === 'champion';
const hardPlus = (g: JourneyMatch) => g.botLevel === 'hard' || g.botLevel === 'champion';
const finishTwo: QuestDef = { id: 'finish_two', label: 'Finish 2 games', target: 2, counts: () => true };
const easyQuests: QuestDef[] = [
  { id: 'bot_game', label: 'Finish a game vs bot', target: 1, counts: g => g.mode === 'bot' },
  { id: 'four_players', label: 'Finish a 4-player game', target: 1, counts: g => g.players === 4 },
  { id: 'win_one', label: 'Win a game', target: 1, counts: won },
];
const stretchQuests: QuestDef[] = [
  { id: 'medium_win', label: 'Beat a Medium or tougher bot', target: 1, counts: g => won(g) && g.mode === 'bot' && mediumPlus(g) },
  { id: 'win_two', label: 'Win 2 games', target: 2, counts: won },
  { id: 'online_or_hard', label: 'Win online or beat a Hard bot', target: 1, counts: g => won(g) && (g.mode === 'online' || (g.mode === 'bot' && hardPlus(g))) },
  { id: 'finish_three', label: 'Finish 3 games', target: 3, counts: () => true },
];

const modulo = (n: number, length: number) => ((n % length) + length) % length;
function definitions(day: string): QuestDef[] {
  const n = ordinal(day);
  if (n === null) return [];
  // Version 1 rotation: a guaranteed completion quest, an offline-accessible
  // easy quest and a stretch quest. All three can be completed offline.
  return [finishTwo,
    easyQuests[modulo(n, easyQuests.length)],
    { ...stretchQuests[modulo(Math.floor(n / easyQuests.length), stretchQuests.length)],
      discovery: discoveries[modulo(n, discoveries.length)] }];
}

function questViews(day: string, progress: Record<string, number>): JourneyQuest[] {
  return definitions(day).map(({ id, label, target, discovery }) => {
    const value = Math.min(target, Math.max(0, progress[id] ?? 0));
    return { id, label, target, discovery, progress: value, completed: value >= target };
  });
}

function checkinReward(day: string): JourneyReward {
  return { id: 'checkin:' + day, kind: 'checkin', xp: 5, label: 'Daily check-in' };
}
function streakReward(days: 3 | 7): JourneyReward {
  return { id: 'streak:' + days, kind: 'streak', xp: days === 3 ? 25 : 75, label: days + '-day streak' };
}
function dailyReward(day: string): JourneyReward {
  return { id: 'daily:' + day, kind: 'daily', xp: 40, label: 'Daily Journey' };
}
function fullReward(day: string): JourneyReward {
  return { id: 'full:' + day, kind: 'full', xp: 10, label: 'All quests complete' };
}
function collectionReward(days: 7 | 14 | 30): JourneyReward {
  return { id: 'collection:' + days, kind: 'collection', xp: 0, collectible: days, label: days + ' Journey days collectible' };
}

/** Rebuild pending reward metadata from known ids rather than accepting arbitrary XP. */
function rewardFromId(id: unknown): JourneyReward | null {
  if (typeof id !== 'string') return null;
  const [kind, key, extra] = id.split(':');
  if (!key || extra !== undefined) return null;
  if (kind === 'streak' && (key === '3' || key === '7')) return streakReward(Number(key) as 3 | 7);
  if (kind === 'collection' && ['7', '14', '30'].includes(key)) return collectionReward(Number(key) as 7 | 14 | 30);
  if (ordinal(key) === null) return null;
  if (kind === 'checkin') return checkinReward(key);
  if (kind === 'daily') return dailyReward(key);
  if (kind === 'full') return fullReward(key);
  return null;
}

const obj = (value: unknown): Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const count = (value: unknown, max = MAX_COUNTER) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(max, Math.floor(value))) : 0;
const validReceipt = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value);

function recentReceipts(receipts: ReceiptDay[], day: string): ReceiptDay[] {
  const n = ordinal(day);
  if (n === null) return [];
  return receipts.filter(r => {
    const rn = ordinal(r.day);
    return rn !== null && rn <= n && rn > n - RECEIPT_DAYS;
  });
}

export function cleanJourney(raw: unknown): JourneyState {
  const data = obj(raw);
  if (data.version !== 1) return empty();
  const day = typeof data.day === 'string' && ordinal(data.day) !== null ? data.day : '';
  const activeDays = count(data.activeDays);
  const bestStreak = Math.min(count(data.bestStreak), activeDays);
  const streak = Math.min(count(data.streak), bestStreak);
  const journeyDays = Math.min(count(data.journeyDays), activeDays);
  const progress = obj(data.questProgress);
  const questProgress = Object.fromEntries(definitions(day).map(q => [q.id, count(progress[q.id], q.target)]));
  const completed = questViews(day, questProgress).filter(q => q.completed).length;
  const fullRewardEarned = !!day && (data.fullRewardEarned === true || completed === 3);
  const dailyRewardEarned = !!day && (data.dailyRewardEarned === true || fullRewardEarned || completed >= 2);
  const receiptsByDay = new Map<string, Set<string>>();
  const retained = ordinal(day);
  if (Array.isArray(data.receipts) && retained !== null) {
    // At most seven retained calendar days and 128 ids each. Never evict a
    // same-day receipt while granting new progress.
    for (const rawDay of data.receipts.slice(0, RECEIPT_DAYS * 2)) {
      const r = obj(rawDay);
      if (typeof r.day !== 'string' || !Array.isArray(r.ids)) continue;
      const n = ordinal(r.day);
      if (n === null || n > retained || n <= retained - RECEIPT_DAYS) continue;
      let ids = receiptsByDay.get(r.day);
      if (!ids) receiptsByDay.set(r.day, ids = new Set());
      for (const id of r.ids.slice(0, JOURNEY_RECEIPTS_PER_DAY)) {
        if (ids.size >= JOURNEY_RECEIPTS_PER_DAY) break;
        if (validReceipt(id)) ids.add(id);
      }
    }
  }
  const pending = new Map<string, JourneyReward>();
  if (Array.isArray(data.pendingRewards)) {
    for (const item of data.pendingRewards.slice(-PENDING_LIMIT)) {
      const reward = rewardFromId(obj(item).id);
      if (reward) pending.set(reward.id, reward);
    }
  }
  return { version: 1, day, streak, bestStreak, activeDays, journeyDays, questProgress, dailyRewardEarned,
    fullRewardEarned, receipts: [...receiptsByDay].map(([d, ids]) => ({ day: d, ids: [...ids] })),
    pendingRewards: [...pending.values()] };
}

const unchanged = (state: JourneyState): JourneyUpdate => ({ state, rewards: [], completedQuestIds: [], checkin: false });
const addPending = (state: JourneyState, rewards: JourneyReward[]) =>
  rewards.length ? [...state.pendingRewards, ...rewards].slice(-PENDING_LIMIT) : state.pendingRewards;

export function checkIn(state: JourneyState, day: string): JourneyUpdate {
  const n = ordinal(day);
  const previous = ordinal(state.day);
  if (n === null || (previous !== null && n <= previous)) return unchanged(state);
  const streak = previous !== null && n === previous + 1 ? Math.min(MAX_COUNTER, state.streak + 1) : 1;
  const rewards = [checkinReward(day)];
  for (const milestone of [3, 7] as const) {
    if (streak >= milestone && state.bestStreak < milestone) rewards.push(streakReward(milestone));
  }
  return {
    state: {
      ...state, day, streak, bestStreak: Math.max(streak, state.bestStreak),
      activeDays: Math.min(MAX_COUNTER, state.activeDays + 1),
      questProgress: {}, dailyRewardEarned: false, fullRewardEarned: false,
      receipts: recentReceipts(state.receipts, day), pendingRewards: addPending(state, rewards),
    },
    rewards, completedQuestIds: [], checkin: true,
  };
}

export function hasJourneyReceipt(state: JourneyState, id: string): boolean {
  return state.receipts.some(r => r.ids.includes(id));
}

/** Receipts deduplicate accepted result callbacks over the current and recent
 * calendar days. The caller must use a stable id and only supply new finished
 * results; there is intentionally no unbounded offline result history. */
export function recordJourneyMatch(state: JourneyState, day: string, game: JourneyMatch): JourneyUpdate {
  const update = checkIn(state, day);
  const current = update.state;
  if (current.day !== day || ordinal(day) === null || !validReceipt(game.id) ||
    !Number.isSafeInteger(game.rounds) || game.rounds < 4 || ![2, 4].includes(game.players) ||
    !['online', 'bot', 'hotseat'].includes(game.mode) || typeof game.won !== 'boolean') return update;

  if (hasJourneyReceipt(current, game.id)) return update;
  const daily = current.receipts.find(r => r.day === day);
  if ((daily?.ids.length ?? 0) >= JOURNEY_RECEIPTS_PER_DAY) return update;
  const receipts = [
    ...current.receipts.filter(r => r.day !== day),
    { day, ids: [...(daily?.ids ?? []), game.id] },
  ];
  return advanceQuests({ ...update, state: { ...current, receipts } }, game);
}

// Discovery is an alternative way to finish the stretch quest, even mid-progress.
export function recordJourneyAction(state: JourneyState, day: string, action: JourneyAction): JourneyUpdate {
  const update = checkIn(state, day);
  return update.state.day === day ? advanceQuests(update, action) : update;
}

function advanceQuests(update: JourneyUpdate, event: JourneyMatch | JourneyAction): JourneyUpdate {
  const current = update.state, day = current.day;
  const questProgress = { ...current.questProgress };
  const completedQuestIds: string[] = [];
  for (const q of definitions(day)) {
    const previous = questProgress[q.id] ?? 0;
    if (previous >= q.target) continue;
    if (typeof event === 'string' ? q.discovery?.action !== event : !q.counts(event)) continue;
    const next = typeof event === 'string' ? q.target : previous + 1;
    questProgress[q.id] = next;
    if (next === q.target) completedQuestIds.push(q.id);
  }
  const completed = questViews(day, questProgress).filter(q => q.completed).length;
  const rewards: JourneyReward[] = [];
  let { journeyDays, dailyRewardEarned, fullRewardEarned } = current;
  if (completed >= 2 && !dailyRewardEarned) {
    dailyRewardEarned = true;
    journeyDays = Math.min(MAX_COUNTER, journeyDays + 1);
    rewards.push(dailyReward(day));
    for (const milestone of [7, 14, 30] as const) {
      if (journeyDays >= milestone && current.journeyDays < milestone) rewards.push(collectionReward(milestone));
    }
  }
  if (completed === 3 && !fullRewardEarned) {
    fullRewardEarned = true;
    rewards.push(fullReward(day));
  }
  return {
    state: { ...current, questProgress, journeyDays, dailyRewardEarned, fullRewardEarned,
      pendingRewards: addPending(current, rewards) },
    rewards: [...update.rewards, ...rewards],
    completedQuestIds, checkin: update.checkin,
  };
}

export function journeyView(state: JourneyState, day: string): JourneyView {
  const n = ordinal(day);
  const previous = ordinal(state.day);
  const clockBlocked = n === null || (previous !== null && n < previous);
  const shownDay = clockBlocked ? state.day : day;
  const same = shownDay === state.day;
  const quests = questViews(shownDay, same ? state.questProgress : {});
  return {
    day: shownDay, streak: state.streak, bestStreak: state.bestStreak, activeDays: state.activeDays,
    journeyDays: state.journeyDays, quests, completedQuests: quests.filter(q => q.completed).length,
    dailyRewardEarned: same && state.dailyRewardEarned, fullRewardEarned: same && state.fullRewardEarned,
    pendingRewards: state.pendingRewards.map(r => ({ ...r })), clockBlocked,
    checkedInToday: same && !!state.day && !clockBlocked,
  };
}

/** Reveal is presentation only. Earned XP and collectibles were already granted. */
export function revealJourneyRewards(state: JourneyState): JourneyState {
  return state.pendingRewards.length ? { ...state, pendingRewards: [] } : state;
}

export function earnedJourneyDays(state: JourneyState): number { return state.journeyDays; }
