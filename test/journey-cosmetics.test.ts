import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COSMETICS, JOURNEY_COSMETICS, cleanCosmetics, decodeCosmetics,
  encodeCosmetics, hatArt, isUnlocked, nextUnlock, unlocksBetween, MAX_UNLOCK_LEVEL,
} from '../src/shared/cosmetics';
import { accessoryArt, cleanAccessories, decodeWear, encodeWear } from '../src/shared/accessories';
import { milestones, parseLocker } from '../src/client/collection';

describe('Starlight Traveler', () => {
  it('requires completed Journey days instead of XP level, including level 50', () => {
    expect(JOURNEY_COSMETICS.map(i => [i.journeyDays, i.kind, i.id])).toEqual([
      [7, 'pet', 'starlight-pal'],
      [14, 'wings', 'starlight-wings'],
      [30, 'hat', 'starlight-crown'],
    ]);
    for (const item of JOURNEY_COSMETICS) {
      expect(isUnlocked(item, MAX_UNLOCK_LEVEL)).toBe(false);
      expect(isUnlocked(item, 100, item.journeyDays - 1)).toBe(false);
      expect(isUnlocked(item, 1, item.journeyDays)).toBe(true);
      expect(unlocksBetween(0, 100)).not.toContain(item);
    }
    expect(nextUnlock(MAX_UNLOCK_LEVEL)).toBeNull();
  });

  it('gates locally equipped accessories but keeps storage and transport decoding catalog-only', () => {
    const wear = { pet: 'starlight-pal', wings: 'starlight-wings' };
    expect(cleanAccessories(wear, 50)).toEqual({});
    expect(cleanAccessories(wear, 1, 7)).toEqual({ pet: 'starlight-pal' });
    expect(cleanAccessories(wear, 1, 14)).toEqual(wear);
    expect(cleanAccessories(wear)).toEqual(wear);
    expect(decodeWear(encodeWear(wear))).toEqual(wear);
    expect(cleanAccessories({ pet: 'jellypal' }, 1, 30)).toEqual({});
  });

  it('supports all three locally earned items together and existing room/saved-outfit formats', () => {
    const full = { ...DEFAULT_COSMETICS, hat: 'starlight-crown', wings: 'starlight-wings', pet: 'starlight-pal' };
    expect(cleanCosmetics(full)).toEqual(full);
    expect({ ...decodeCosmetics(encodeCosmetics(full)), ...decodeWear(encodeWear(full)) }).toEqual(full);
    expect(parseLocker({ slots: [full, null, null] }).slots[0]).toEqual(full);
    expect(encodeCosmetics(full).length).toBeLessThanOrEqual(60);
    expect(encodeWear(full).length).toBeLessThanOrEqual(64);
    expect(hatArt(full.hat).length).toBeGreaterThan(0);
    expect(accessoryArt(full.wings).length).toBeGreaterThan(0);
    expect(accessoryArt(full.pet).length).toBeGreaterThan(0);
  });

  it('derives the collection independently of ordinary XP rewards', () => {
    const collectionCount = (days: number) => milestones(50, days)
      .find(m => m.name === 'Starlight Traveler')?.count;
    expect([0, 6, 7, 13, 14, 29, 30, 100].map(collectionCount)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });
});
