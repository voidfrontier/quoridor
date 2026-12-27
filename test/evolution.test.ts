import { evolveMochi, mochiHats } from '../src/shared/kawaii';
import { describe, expect, it } from 'vitest';
import { evolution, evolutionStage } from '../src/shared/evolution';
import { cleanCosmetics, decodeCosmetics, encodeCosmetics, hatArt, unlocksBetween } from '../src/shared/cosmetics';
import { rarity } from '../src/client/collection';

describe('Magical Evolution', () => {
  it('adds the late Mythic hats and Celestial Bunny', () => {
    const hats = unlocksBetween(47, 50).filter(i => i.kind === 'hat');
    expect(hats.map(h => [h.id, h.level, rarity(h)])).toEqual([
      ['butterfly', 48, 'Mythic'], ['worldtree', 49, 'Mythic'], ['genesis', 50, 'Mythic'], ['mochi-crown', 50, 'Legendary'],
    ]);
  });
  it('unlocks the Mythic Wheel of Adaptation alongside Moon Wisp', () => {
    const wheel = unlocksBetween(46, 47).find(i => i.kind === 'hat')!;
    expect(wheel.id).toBe('adaptation');
    expect(rarity(wheel)).toBe('Mythic');
    expect(evolution(wheel.id)?.names).toEqual(['Dormant', 'Awakening', 'Adapted', 'Ascended']);
  });
  it.each(['adaptation', 'dragon', 'butterfly', 'worldtree', 'genesis'])('shows all four %s stages from a single ID', id => {
    const look = cleanCosmetics({ hat: id, pet: 'wisp' });
    expect(decodeCosmetics(encodeCosmetics(look)).hat).toBe(id);
    expect(evolution(id)?.names).toHaveLength(4);
    const forms = [8, 5, 2, 0].map(d => hatArt(id, evolutionStage(d, d === 0)));
    expect(forms.every(shapes => shapes.length > 0)).toBe(true);
    expect(new Set(forms.map(shapes => JSON.stringify(shapes))).size).toBe(4);
    expect(hatArt(id, evolutionStage(8, true))).toEqual(forms[3]);
    expect(hatArt(id, evolutionStage(6, false))).toEqual(forms[0]);
  });
  it('keeps unrelated hats static', () => {
    expect(evolution('constructor')).toBeUndefined();
    expect(evolution('party')).toBeUndefined();
    expect(hatArt('party', 0)).toEqual(hatArt('party', 3));
  });
});

describe('Mythic dances', () => {
  it.each([['prism', 48], ['grove', 49], ['eclipse', 50]] as const)('unlocks and syncs %s', (dance, level) => {
    const items = unlocksBetween(level - 1, level);
    expect(items).toHaveLength(level === 50 ? 4 : 3);
    const item = items.find(i => i.kind === 'dance')!;
    expect(item.id).toBe(dance);
    expect(rarity(item)).toBe('Mythic');
    const look = cleanCosmetics({ hat: 'dragon', dance });
    expect(decodeCosmetics(encodeCosmetics(look))).toMatchObject({ hat: 'dragon', dance });
  });
});

describe('Mochi Bunny', () => {
  it('evolves only on crossing a milestone and keeps each form wearable', () => {
    expect(mochiHats.map(h => h.level)).toEqual([5, 15, 25, 35, 50]);
    expect(evolveMochi('classic', 1, 50)).toBe('classic');
    expect(evolveMochi('mochi-egg', 5, 36)).toBe('mochi-angel');
    expect(evolveMochi('mochi-baby', 36, 49)).toBe('mochi-baby');
    for (const {id, level} of mochiHats) {
      expect(evolveMochi('mochi-egg', level - 1, level)).toBe(id);
      expect(decodeCosmetics(encodeCosmetics(cleanCosmetics({hat:id}))).hat).toBe(id);
    }
    expect(new Set(mochiHats.map(h => JSON.stringify(hatArt(h.id)))).size).toBe(5);
  });
});
