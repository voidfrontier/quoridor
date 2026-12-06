// Taunting: cheeky emotes, preset taunts, throwable stickers and emote combos.
// Shared by the browser and the Room Durable Object (which only checks ids and rates).
// Still no free text: everything a player can send is from these fixed lists.

import { type GameState, distances } from './rules';

/** Taunt-flavoured emotes everyone has, on top of the base set. */
export const TAUNT_EMOTES = ['😏', '🤡', '😴', '🥱', '💅', '🙄', '🤭', '😜'] as const;

/**
 * Preset taunts. The game offers one as a quick button right after you place a wall that
 * sends an opponent the long way round; they are not in the emote tray.
 */
export const TAUNTS = ['Nice try 😏', 'Detour!', 'Long way round 🐌', 'Blocked! 🧱', 'Enjoy the walk 🚶'] as const;
export type Taunt = (typeof TAUNTS)[number];

/** Things you can throw at another player's card. */
export const STICKERS = ['🍅', '💩'] as const;
export type Sticker = (typeof STICKERS)[number];

export function isSticker(s: unknown): s is Sticker {
  return typeof s === 'string' && (STICKERS as readonly string[]).includes(s);
}

/** A wall must add at least this many steps to an opponent's path to offer a taunt. */
export const TAUNT_MIN_STEPS = 3;
/** A pawn pulls an annoyed face when a wall adds at least this many steps to its path. */
export const ANNOY_MIN_STEPS = 2;

export interface WallHit { seat: number; added: number }

/**
 * How much longer a wall placed by `by` made each other player's shortest path.
 * Only players still in the game whose path grew are listed, biggest first.
 */
export function wallImpact(before: GameState, after: GameState, by: number): WallHit[] {
  const d0 = distances(before), d1 = distances(after);
  const hits: WallHit[] = [];
  for (let i = 0; i < after.n; i++) {
    if (i === by || after.out[i] || d0[i] < 0 || d1[i] < 0) continue;
    const added = d1[i] - d0[i];
    if (added > 0) hits.push({ seat: i, added });
  }
  return hits.sort((a, b) => b.added - a.added);
}

/** The biggest detour in a list of hits (0 when nobody was slowed down). */
export function biggestDetour(hits: WallHit[]): number {
  return hits.reduce((m, h) => Math.max(m, h.added), 0);
}

export function randomTaunt(rand = Math.random): Taunt {
  return TAUNTS[Math.floor(rand() * TAUNTS.length) % TAUNTS.length];
}

/** Same emote this many times in a row makes a combo. */
export const COMBO_AT = 3;
/** Each repeat must come within this long of the one before to keep the streak. */
export const COMBO_GAP_MS = 4_000;

/**
 * Counts the same emote sent again and again by one sender. Every device sees the same
 * stream of emotes, so every device agrees on when a combo happens.
 */
export class ComboTracker {
  private last = new Map<string, { e: string; n: number; at: number }>();

  /** Record an emote and return how many times in a row the sender has now sent it. */
  hit(sender: string, e: string, now: number): number {
    const prev = this.last.get(sender);
    const n = prev && prev.e === e && now - prev.at <= COMBO_GAP_MS ? prev.n + 1 : 1;
    this.last.set(sender, { e, n, at: now });
    return n;
  }

  reset() { this.last.clear(); }
}

/** Face a pawn pulls for an emote its player sends (none for most). */
export type Mood = 'angry' | 'smirk' | 'sad' | 'happy';
const EMOTE_MOOD: Record<string, Mood> = {
  '😏': 'smirk', '🤡': 'smirk', '💅': 'smirk', '🙄': 'smirk', '🤭': 'smirk', '😜': 'smirk', '😎': 'smirk',
  '😡': 'angry', '🤯': 'angry',
  '😭': 'sad', '😮': 'sad',
  '😂': 'happy', '🥳': 'happy', '🎉': 'happy', '👍': 'happy', '🔥': 'happy', 'GG': 'happy', '💯': 'happy',
};
export function moodForEmote(e: string): Mood | null {
  if ((TAUNTS as readonly string[]).includes(e)) return 'smirk';
  return EMOTE_MOOD[e] ?? null;
}
