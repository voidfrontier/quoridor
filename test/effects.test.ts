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
