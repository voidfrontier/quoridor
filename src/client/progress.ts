// XP, level and equipped cosmetics, kept in this browser (localStorage `qp.progress`).
// Guests have no account, so progress lives where their guest id lives.

import {
  type CosmeticItem, type Cosmetics, type XpGame, type XpLine, DANCES, DEFAULT_COSMETICS, HATS, WALLS,
  MAX_UNLOCK_LEVEL, cleanEffects, fxSlots, cleanCosmetics, isUnlocked, levelFor, unlocksBetween, xpForGame,
} from '../shared/cosmetics';
import { cleanAccessories, slots } from '../shared/accessories';
import { GM_STORAGE_KEY, isGmSecret } from '../shared/gm';

const KEY = 'qp.progress';

interface Stored extends Cosmetics {
  xp: number;
  /** Local date (YYYY-MM-DD) of the last win that got the first-win bonus. */
  winDay: string;
  /** Unlocked items not yet looked at in the wardrobe ("kind:id"). */
  fresh: string[];
}

let cache: Stored | null = null;
const listeners = new Set<() => void>();

function load(): Stored {
  if (cache) return cache;
  let raw: Partial<Stored> = {};
  try { raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* private mode or junk */ }
  const xp = Number.isFinite(raw.xp) ? Math.max(0, Math.floor(raw.xp!)) : 0;
  const cos = cleanCosmetics(raw);
  cache = {
    xp,
    ...cos,
    winDay: typeof raw.winDay === 'string' ? raw.winDay : '',
    fresh: Array.isArray(raw.fresh) ? raw.fresh.filter((x) => typeof x === 'string').slice(0, 40) : [],
  };
  return cache;
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* private mode */ }
  for (const l of listeners) l();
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
    ...cleanAccessories({ ...s }, lv),
    ...cleanEffects({ ...s }, lv),
    hat: hat && isUnlocked(hat, lv) ? hat.id : DEFAULT_COSMETICS.hat,
    wall: wall && isUnlocked(wall, lv) ? wall.id : DEFAULT_COSMETICS.wall,
    dance: dance && isUnlocked(dance, lv) ? dance.id : DEFAULT_COSMETICS.dance,
  };
}

export function wearOutfit(outfit: Cosmetics) {
  const next = wearable(outfit);
  for (const k of [...slots,...fxSlots]) delete load()[k];
  Object.assign(load(), next);
  save();
}

export function equip(item: CosmeticItem): boolean {
  if (item.kind === 'emote' || !isUnlocked(item, level())) return false;
  const s = load();
  if (item.id === 'none' && [...slots,...fxSlots].some(k => k === item.kind)) delete s[item.kind];
  else s[item.kind] = item.id;
  save();
  return true;
}

const freshKey = (i: CosmeticItem) => `${i.kind}:${i.id}`;
export function isFresh(i: CosmeticItem): boolean { return load().fresh.includes(freshKey(i)); }
export function freshCount(): number { return load().fresh.length; }
export function markSeen(kind?: CosmeticItem['kind']) {
  const s = load();
  const before = s.fresh.length;
  s.fresh = kind ? s.fresh.filter((k) => !k.startsWith(kind + ':')) : [];
  if (s.fresh.length !== before) save();
}

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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

/** Add the XP for a finished game and report what changed. */
export function awardGame(game: Omit<XpGame, 'firstWinToday'>): XpResult {
  const s = load();
  const day = today();
  const lines = xpForGame({ ...game, firstWinToday: s.winDay !== day });
  const gained = lines.reduce((n, l) => n + l.xp, 0);
  const before = s.xp;
  const levelBefore = levelFor(before);
  s.xp = before + gained;
  if (lines.some((l) => l.label === 'First win today')) s.winDay = day;
  const levelAfter = levelFor(s.xp);
  const unlocked = isGm() ? [] : unlocksBetween(levelBefore, levelAfter);
  for (const u of unlocked) if (!s.fresh.includes(freshKey(u))) s.fresh.push(freshKey(u));
  if (gained) save();
  return { lines, gained, before, after: s.xp, levelBefore, levelAfter, unlocked };
}

