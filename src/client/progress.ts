import { evolveMochi } from '../shared/kawaii';
// XP, level and equipped cosmetics, kept in this browser (localStorage `qp.progress`).
// Guests have no account, so progress lives where their guest id lives.

import { KINGSLAYER_XP } from '../shared/achievements';
import {
  type CosmeticItem, type CosmeticKind, type Cosmetics, type XpGame, type XpLine, ALL_ITEMS, DANCES, DEFAULT_COSMETICS, HATS, WALLS,
  MAX_UNLOCK_LEVEL, JOURNEY_COSMETICS, cleanEffects, fxSlots, cleanCosmetics, isUnlocked, levelFor, unlocksBetween, xpForGame,
} from '../shared/cosmetics';
import { cleanAccessories, slots } from '../shared/accessories';
import { GM_STORAGE_KEY, isGmSecret } from '../shared/gm';
import {
  type JourneyAction, recordJourneyAction, type JourneyState, type JourneyUpdate, type JourneyReward, cleanJourney, checkIn, recordJourneyMatch,
  revealJourneyRewards, journeyView, localDayKey, earnedJourneyDays, hasJourneyReceipt,
} from '../shared/daily-journey';
import { track } from './analytics';

const KEY = 'qp.progress';

interface Stored extends Cosmetics {
  kingslayer?: true;
  xp: number;
  /** Local date (YYYY-MM-DD) of the last win that got the first-win bonus. */
  winDay: string;
  /** Unlocked items not yet looked at in the wardrobe ("kind:id"). */
  fresh: string[];
  journey: JourneyState;
}

let cache: Stored | null = null;
const listeners = new Set<() => void>();
let storageAvailable = true;
let mutationQueue: Promise<unknown> = Promise.resolve();

function load(refresh = false): Stored {
  if (cache && (!refresh || !storageAvailable)) return cache;
  let raw: Partial<Stored> = {};
  try {
    let value: string | null;
    try { value = localStorage.getItem(KEY); }
    catch { storageAvailable = false; if (cache) return cache; value = null; }
    raw = JSON.parse(value ?? '{}') ?? {};
  } catch { /* corrupt JSON: recover safely */ }
  const xp = Number.isFinite(raw.xp) ? Math.max(0, Math.floor(raw.xp!)) : 0;
  const cos = cleanCosmetics(raw);
  cache = {
    xp,
    ...cos,
    ...(raw.kingslayer === true ? { kingslayer: true as const } : {}),
    winDay: typeof raw.winDay === 'string' ? raw.winDay : '',
    fresh: Array.isArray(raw.fresh) ? raw.fresh.filter((x) => typeof x === 'string').slice(0, 40) : [],
    journey: cleanJourney(raw.journey),
  };
  return cache;
}

function notifyProgress() {
  for (const l of listeners) l();
}

function save() {
  const { journey, ...rest } = load();
  // Keep the original on-disk shape until a first check-in creates a day.
  // Journey rewards and XP thereafter are written in the same snapshot.
  try { localStorage.setItem(KEY, JSON.stringify(journey.day ? { ...rest, journey } : rest)); }
  catch { storageAvailable = false; /* this browser session can still play */ }
  notifyProgress();
}

/** Serialize mutations both in this document and, using Web Locks where supported,
 * across tabs. Always reload inside the lock. The fallback is best effort for browsers
 * without locks: local rewards are not a server-trusted entitlement. */
function mutate<T>(operation: (state: Stored) => T): Promise<T> {
  const run = async () => {
    const apply = () => operation(load(true));
    if (typeof navigator !== 'undefined' && navigator.locks) {
      let entered = false;
      try {
        return await navigator.locks.request(KEY, () => { entered = true; return apply(); });
      } catch (error) {
        if (entered) throw error; // never replay a mutation that already started
      }
    }
    return apply();
  };
  const task = mutationQueue.then(run, run);
  mutationQueue = task.then(() => undefined, () => undefined);
  return task;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', event => {
    if (storageAvailable && (event.key === KEY || event.key === null)) {
      cache = null;
      notifyProgress();
    }
  });
}

export function onProgress(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

// ------------------------------------------------------------------- GM

let gmSecret: string | null = null;

/** Reads the GM key once at startup; a match unlocks everything. */
export async function initGm(): Promise<void> {
  let v: string | null = null;
  try { v = localStorage.getItem(GM_STORAGE_KEY); } catch { /* private mode */ }
  if (!(await isGmSecret(v))) return;
  gmSecret = v!.trim();
  for (const l of listeners) l();
}

export function isGm(): boolean { return gmSecret !== null; }

/** Saves `value` as the GM key if it is the secret. Returns whether it was. */
export async function activateGm(value: string): Promise<boolean> {
  if (!(await isGmSecret(value))) return false;
  gmSecret = value.trim();
  try { localStorage.setItem(GM_STORAGE_KEY, gmSecret); } catch { /* private mode: GM for this visit only */ }
  for (const l of listeners) l();
  return true;
}

export function deactivateGm() {
  gmSecret = null;
  try { localStorage.removeItem(GM_STORAGE_KEY); } catch { /* private mode */ }
  for (const l of listeners) l();
}
/** The secret, sent with online connections so the room can check it too. */
export function gmProof(): string | null { return gmSecret; }

export function xp(): number { return load().xp; }
/** Eligibility (GM can preview everything); Daily Journey status itself uses real days. */
export function journeyDays(): number { return isGm() ? 30 : earnedJourneyDays(load().journey); }
/** Level used for unlocks: a GM has everything. */
export function level(): number { return isGm() ? Math.max(MAX_UNLOCK_LEVEL, levelFor(load().xp)) : levelFor(load().xp); }

/** What this player wears, falling back to classic for anything not unlocked. */
export function equipped(): Cosmetics {
  return wearable(load());
}

export function wearable(s: Cosmetics): Cosmetics {
  const lv = level();
  const hat = HATS.find((h) => h.id === s.hat);
  const wall = WALLS.find((w) => w.id === s.wall);
  const dance = DANCES.find((d) => d.id === s.dance);
  return {
    ...cleanAccessories({ ...s }, lv, journeyDays()),
    ...cleanEffects({ ...s }, lv),
    hat: hat && isUnlocked(hat, lv, journeyDays()) ? hat.id : DEFAULT_COSMETICS.hat,
    wall: wall && isUnlocked(wall, lv, journeyDays()) ? wall.id : DEFAULT_COSMETICS.wall,
    dance: dance && isUnlocked(dance, lv, journeyDays()) ? dance.id : DEFAULT_COSMETICS.dance,
  };
}

export function wearOutfit(outfit: Cosmetics): Promise<void> {
  return mutate(s => {
    const next = wearable(outfit);
    for (const k of [...slots,...fxSlots]) delete s[k];
    Object.assign(s, next);
    save();
  });
}

type WearKind = Exclude<CosmeticKind, 'emote'>;
export type EquipChange = { kind: WearKind; before: string; after: string };
type EquipResult = { status: 'locked' | 'unchanged' } | { status: 'equipped'; change: EquipChange };

function setCosmetic(s: Stored, kind: WearKind, id: string) {
  if (id === 'none' && [...slots, ...fxSlots].some(k => k === kind)) delete s[kind];
  else s[kind] = id;
}

/** Capture the actual previous slot inside the progress lock, not a stale UI snapshot. */
export function equipWithUndo(item: CosmeticItem): Promise<EquipResult> {
  return mutate<EquipResult>(s => {
    const kind = item.kind;
    if (kind === 'emote' || !isUnlocked(item, level(), journeyDays())) return { status: 'locked' };
    const before = wearable(s)[kind] ?? 'none';
    if (before === item.id) return { status: 'unchanged' };
    setCosmetic(s, kind, item.id);
    save();
    return { status: 'equipped', change: { kind, before, after: item.id } };
  });
}

/** Restore only the changed slot; a newer equip in another tab wins. */
export function undoEquip(change: EquipChange): Promise<boolean> {
  return mutate(s => {
    if ((wearable(s)[change.kind] ?? 'none') !== change.after) return false;
    const previous = ALL_ITEMS.find(i => i.kind === change.kind && i.id === change.before);
    if (change.before !== 'none' && (!previous || !isUnlocked(previous, level(), journeyDays()))) return false;
    setCosmetic(s, change.kind, change.before);
    save();
    return true;
  });
}

export async function equip(item: CosmeticItem): Promise<boolean> {
  return (await equipWithUndo(item)).status !== 'locked';
}

const freshKey = (i: CosmeticItem) => `${i.kind}:${i.id}`;
export function isFresh(i: CosmeticItem): boolean { return load().fresh.includes(freshKey(i)); }
export function freshCount(): number { return load().fresh.length; }
export function markSeen(kind?: CosmeticItem['kind']): Promise<void> {
  return mutate(s => {
    const before = s.fresh.length;
    s.fresh = kind ? s.fresh.filter((k) => !k.startsWith(kind + ':')) : [];
    if (s.fresh.length !== before) save();
  });
}

export interface XpResult {
  lines: XpLine[];
  gained: number;
  before: number;
  after: number;
  levelBefore: number;
  levelAfter: number;
  unlocked: CosmeticItem[];
}

function rewardLines(rewards: JourneyReward[]): XpLine[] {
  return rewards.filter(r => r.xp > 0).map(r => ({ label: r.label, xp: r.xp }));
}

function rememberUnlocks(s: Stored, before: number, beforeDays: number): CosmeticItem[] {
  if (isGm()) return [];
  const beforeLv = levelFor(before), afterLv = levelFor(s.xp);
  s.hat = evolveMochi(s.hat, beforeLv, afterLv);
  const afterDays = earnedJourneyDays(s.journey);
  const unlocked = [
    ...unlocksBetween(beforeLv, afterLv),
    ...JOURNEY_COSMETICS.filter(i => !isUnlocked(i, beforeLv, beforeDays) && isUnlocked(i, afterLv, afterDays)),
  ];
  for (const u of unlocked) if (!s.fresh.includes(freshKey(u))) s.fresh.push(freshKey(u));
  return unlocked;
}

function trackJourney(update: JourneyUpdate) {
  const j = journeyView(update.state, update.state.day);
  const common = { journey_day: j.day, streak: j.streak, active_days: j.activeDays, journey_days: j.journeyDays };
  if (update.checkin) track('daily_checkin', { ...common, xp: update.rewards.find(r => r.kind === 'checkin')?.xp ?? 0 });
  for (const id of update.completedQuestIds) track('daily_quest_completed', { ...common, quest_id: id });
  for (const r of update.rewards) {
    if (r.kind === 'daily' || r.kind === 'full') track('daily_reward_claimed', { ...common, reward_id: r.id, reward_kind: r.kind, xp: r.xp });
    else if (r.kind === 'streak') track('streak_milestone_reached', { ...common, reward_id: r.id, xp: r.xp });
    else if (r.kind === 'collection') track('journey_milestone_reached', { ...common, reward_id: r.id, milestone: r.collectible });
  }
}

export function journeyStatus() {
  const s = load(), day = localDayKey();
  return { ...journeyView(s.journey, day), firstWinToday: s.winDay === day, storageAvailable };
}

/** Called on app entry/focus and visible midnight. No API, polling or duplicate writes. */
export function refreshJourney(action?: JourneyAction): Promise<void> {
  return mutate(s => {
    const before = s.xp, days = earnedJourneyDays(s.journey);
    const day = localDayKey();
    const update = action ? recordJourneyAction(s.journey, day, action) : checkIn(s.journey, day);
    if (JSON.stringify(update.state) === JSON.stringify(s.journey)) return;
    s.journey = update.state;
    s.xp += rewardLines(update.rewards).reduce((total, r) => total + r.xp, 0);
    const unlocked = rememberUnlocks(s, before, days);
    save();
    trackJourney(update);
    for (const u of unlocked) track('cosmetic_unlocked', { kind: u.kind, item: u.id, level: u.level, from: 'journey' });
  });
}

/** Already-granted rewards are revealed only; this never increases XP or entitlement. */
export function revealJourney(): Promise<JourneyReward[]> {
  return mutate(s => {
    const rewards = [...s.journey.pendingRewards];
    if (rewards.length) {
      s.journey = revealJourneyRewards(s.journey);
      save();
    }
    return rewards;
  });
}

/** The private badge notification and a later Wardrobe refresh can arrive in either order. */
export function awardKingslayer(): Promise<number> {
  return mutate(s => {
    if (s.kingslayer) return 0;
    const before = s.xp;
    s.kingslayer = true;
    s.xp += KINGSLAYER_XP;
    rememberUnlocks(s, before, earnedJourneyDays(s.journey));
    save();
    return KINGSLAYER_XP;
  });
}

/** Add XP and eligible quest rewards for a finished game in one local transaction.
 * Missing round IDs preserve legacy XP but cannot credit a Daily Journey match. */
export function awardGame(game: Omit<XpGame, 'firstWinToday'>, roundId?: string | null): Promise<XpResult> {
  return mutate(s => {
    const day = localDayKey(), before = s.xp, days = earnedJourneyDays(s.journey);
    const levelBefore = levelFor(before);
    const duplicate = !!roundId && hasJourneyReceipt(s.journey, roundId);
    // Don't re-award the existing first-win bonus by rolling the local clock backwards.
    const base = duplicate ? [] : xpForGame({ ...game, firstWinToday: s.winDay < day });
    const update = !duplicate && roundId && base.length && (game.players === 2 || game.players === 4)
      ? recordJourneyMatch(s.journey, day, { ...game, players: game.players, id: roundId })
      : checkIn(s.journey, day);
    const changed = JSON.stringify(update.state) !== JSON.stringify(s.journey);
    s.journey = update.state;
    const lines = [...base, ...rewardLines(update.rewards)];
    const gained = lines.reduce((n, l) => n + l.xp, 0);
    s.xp = before + gained;
    if (base.some(l => l.label === 'First win today')) s.winDay = day;
    const levelAfter = levelFor(s.xp);
    const unlocked = rememberUnlocks(s, before, days);
    if (gained || changed) save();
    trackJourney(update);
    return { lines, gained, before, after: s.xp, levelBefore, levelAfter, unlocked };
  });
}

