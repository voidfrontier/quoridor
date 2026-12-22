import { describe, expect, it, vi } from 'vitest';
import { accessories, accessoryArt, cleanAccessories, decodeWear, encodeWear, slots } from '../src/shared/accessories';
import { cleanCosmetics, decodeCosmetics, encodeCosmetics, xpForLevel } from '../src/shared/cosmetics';
import { parseLocker } from '../src/client/collection';

const look = { hat: 'crown', wall: 'wood', dance: 'flip' };
const extras = { outfit: 'cloak', wings: 'luna', face: 'stars', pet: 'wisp' };

describe('Wardrobe layers', () => {
  it('keeps the original field and adds an independent, versioned field', () => {
    const full = { ...look, ...extras };
    expect(encodeCosmetics(full)).toBe('crown.wood.flip');
    expect(decodeCosmetics(encodeCosmetics(full))).toEqual(look);
    expect(decodeWear(encodeWear(full))).toEqual(extras);
    expect(encodeWear({})).toBe('');
    expect(decodeWear(encodeWear({ pet: 'chick' }))).toEqual({ pet: 'chick' });
    for (const invalid of [null, '2.cloak.luna.stars.wisp', '1.cloak.luna', '1....wisp.extra']) {
      expect(decodeWear(invalid)).toEqual({});
    }
  });

  it('rejects wrong slots and unknown values without discarding valid items', () => {
    expect(decodeWear('1.wisp.luna.constructor.chick')).toEqual({ wings: 'luna', pet: 'chick' });
    expect(cleanAccessories(extras, 45)).toEqual({ outfit: 'cloak', wings: 'luna' });
    expect(cleanCosmetics({ ...look, outfit: 'deleted', pet: 'wisp' })).toEqual({ ...look, pet: 'wisp' });
    expect(parseLocker({ slots: [look, { ...look, ...extras }] }).slots).toEqual([look, { ...look, ...extras }, null]);
  });

  it('keeps the original outfits and adds two illustrations per expanded slot', () => {
    for (const slot of slots) {
      const items = accessories.filter(i => i.kind === slot);
      expect(items.filter(i => i.journeyDays === undefined)).toHaveLength(slot==='outfit'?3:5);
      expect(items.filter(i => i.journeyDays !== undefined)).toHaveLength(slot === 'wings' || slot === 'pet' ? 1 : 0);
      for (const item of items) expect(accessoryArt(item.id).length).toBeGreaterThan(0);
    }
    expect(accessoryArt('constructor')).toEqual([]);
  });

  it('restores older outfits without leaving previously equipped layers behind', async () => {
    let data = JSON.stringify({ xp: xpForLevel(47), ...look, ...extras });
    vi.stubGlobal('localStorage', { getItem: () => data, setItem: (_: string, value: string) => { data = value; } });
    try {
      const { equipped, wearOutfit } = await import('../src/client/progress');
      expect(equipped()).toEqual({ ...look, ...extras });
      await wearOutfit(look);
      expect(equipped()).toEqual(look);
      expect(JSON.parse(data).xp).toBe(xpForLevel(47));
    } finally { vi.unstubAllGlobals(); }
  });
});
