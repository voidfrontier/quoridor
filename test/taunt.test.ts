import { describe, expect, it } from 'vitest';
import { applyAction, newGame } from '../src/shared/rules';
import {
  COMBO_AT, COMBO_GAP_MS, ComboTracker, STICKERS, TAUNTS, TAUNT_EMOTES, biggestDetour, isSticker, moodForEmote,
  randomTaunt, wallImpact,
} from '../src/shared/taunt';
import { ALL_EMOTES, EMOTES } from '../src/shared/protocol';

describe('wallImpact', () => {
  it('measures how many steps a wall adds to each opponent', () => {
    const before = newGame(2);
    const after = structuredClone(before);
    // Seat 0 walls in front of seat 1, who starts at the top and walks down.
    applyAction(after, 0, { type: 'wall', x: 3, y: 0, o: 'h' });
    const hits = wallImpact(before, after, 0);
    expect(hits.length).toBe(1);
    expect(hits[0].seat).toBe(1);
    expect(hits[0].added).toBeGreaterThanOrEqual(1);
    expect(biggestDetour(hits)).toBe(hits[0].added);
  });
  it('ignores the player who placed the wall and walls that slow nobody', () => {
    const before = newGame(2);
    const after = structuredClone(before);
    applyAction(after, 0, { type: 'wall', x: 0, y: 4, o: 'v' });
    expect(wallImpact(before, after, 0).every((h) => h.seat !== 0)).toBe(true);
    expect(biggestDetour([])).toBe(0);
  });
});

describe('combos', () => {
  it('counts the same emote in a row from one sender', () => {
    const c = new ComboTracker();
    expect(c.hit('0', '😏', 0)).toBe(1);
    expect(c.hit('1', '😏', 100)).toBe(1);
    expect(c.hit('0', '😏', 1500)).toBe(2);
    expect(c.hit('0', '😏', 3000)).toBe(COMBO_AT);
    expect(c.hit('0', '😏', 4000)).toBe(4);
  });
  it('breaks on a different emote or a long pause', () => {
    const c = new ComboTracker();
    c.hit('0', '🔥', 0);
    c.hit('0', '🔥', 1000);
    expect(c.hit('0', '😂', 2000)).toBe(1);
    expect(c.hit('0', '😂', 2000 + COMBO_GAP_MS + 1)).toBe(1);
  });
});

describe('taunt lists', () => {
  it('lets taunts and taunt emotes travel as emotes, stickers stay separate', () => {
    for (const t of [...TAUNTS, ...TAUNT_EMOTES]) expect(ALL_EMOTES as readonly string[]).toContain(t);
    for (const e of TAUNT_EMOTES) expect(EMOTES as readonly string[]).toContain(e);
    for (const s of STICKERS) expect(ALL_EMOTES as readonly string[]).not.toContain(s);
    expect(isSticker('🍅')).toBe(true);
    expect(isSticker('🍌')).toBe(false);
    expect(TAUNTS).toContain(randomTaunt(() => 0.99));
  });
  it('gives cheeky emotes a smirk', () => {
    expect(moodForEmote('😏')).toBe('smirk');
    expect(moodForEmote('Detour!')).toBe('smirk');
    expect(moodForEmote('😡')).toBe('angry');
    expect(moodForEmote('👋')).toBeNull();
  });
});
