import { encodeEffects, decodeEffects } from '../src/shared/cosmetics';
import { describe, expect, it } from 'vitest';
import {
  effects,
  cleanEffects,
  encodeCosmetics,
  DEFAULT_COSMETICS,
  type FxSlot,
} from '../src/shared/cosmetics';
import { parseLocker } from '../src/client/collection';
import { accents } from '../src/client/game/effects';

describe('Wardrobe effects', () => {
  it.each([
    ['deku', 15],
    ['bakugo', 23],
    ['all-might', 35],
    ['gojo', 20],
    ['sukuna', 25],
    ['geto', 30],
  ] as const)('locks %s until level %i without losing saved outfits', (skin, level) => {
    const slot = parseLocker({ slots: [{ ...DEFAULT_COSMETICS, skin }] }).slots[0];
    expect(slot?.skin).toBe(skin);
    expect(cleanEffects({ ...slot }, 1)).toEqual({});
    expect(cleanEffects({ ...slot }, level - 1)).toEqual({});
    expect(cleanEffects({ ...slot }, level)).toEqual({ skin });
  });
  it.each(effects)('validates and draws $id at its unlock level', ({ kind, id, level }) => {
    const look = { [kind]: id };
    expect(cleanEffects(look, level - 1)).toEqual({});
    expect(cleanEffects(look, level)).toEqual(look);
    expect(accents(look, kind as FxSlot).flatMap((part) => part.shapes).length).toBeGreaterThan(0);
    if (['spawn', 'victory', 'trail'].includes(kind)) expect(accents(look)).toEqual([]);
  });
  it('keeps old outfits, preserves local effects and rejects swapped slots', () => {
    const old = { ...DEFAULT_COSMETICS, face: 'stars', pet: 'wisp', dance: 'meltdown' };
    const next = { ...old, skin: 'lava', aura: 'volt', trail: 'dust', spawn: 'portal', victory: 'nova' };
    expect(parseLocker({ slots: [old, next, { ...old, trail: 'nova', skin: 'volt' }] }).slots).toEqual([
      old,
      next,
      old,
    ]);
    expect(encodeCosmetics(next)).toBe(encodeCosmetics(old));
  });
});

describe('Compact multiplayer FX', () => {
  it.each(effects)('round trips $id independently of catalog order', ({ kind, id }) => {
    const look = { [kind]: id };
    expect(decodeEffects(encodeEffects(look))).toEqual(look);
  });
  it('ignores malformed, legacy and unknown fields', () => {
    expect(encodeEffects({})).toBe('');
    for (const value of [null, '', '2abcde', '1000000', '1!!123', '1zzzzz'])
      expect(decodeEffects(value)).toEqual({});
    expect(decodeEffects('14z321')).toEqual({ skin: 'gojo', trail: 'echo', spawn: 'phase', victory: 'nova' });
  });
});
