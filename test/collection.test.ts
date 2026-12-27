import { afterEach, describe, expect, it, vi } from 'vitest';
import { milestones, parseLocker, rarity, readLocker, writeLocker } from '../src/client/collection';
import { ALL_ITEMS, DEFAULT_COSMETICS, decodeCosmetics, encodeCosmetics, hatArt, xpForLevel } from '../src/shared/cosmetics';

afterEach(() => { vi.unstubAllGlobals(); });

describe('Wardrobe locker', () => {
  it('isolates missing items, clamps slots and accepts only boolean effects', () => {
    const slot = { hat: 'cloud', wall: 'gone', dance: 'flip' };
    expect(parseLocker({ slots: [slot, null, 42, slot], trails: 'true', aura: true })).toEqual({
      slots: [{ ...slot, wall: 'classic' }, null, null], trails: false, aura: true,
    });
  });

  it('handles unavailable storage and corrupt JSON', () => {
    vi.stubGlobal('localStorage', { getItem: () => '{' });
    expect(readLocker()).toEqual(parseLocker(null));
    expect(writeLocker(parseLocker(null))).toBe(false);
  });

  it('keeps old XP, fresh items and daily bonus when loading a partially locked outfit', async () => {
    const old = { ...DEFAULT_COSMETICS, xp: xpForLevel(5), winDay: '2026-01-01', fresh: ['wall:candy'] };
    const data = new Map([['qp.progress', JSON.stringify(old)]]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k),
      setItem: (k: string, v: string) => data.set(k, v),
    });
    const { wearOutfit } = await import('../src/client/progress');
    const saved = parseLocker({ slots: [{ hat: 'sleepy', wall: 'candy', dance: 'removed' }] });
    expect(writeLocker(saved)).toBe(true);
    await wearOutfit(readLocker().slots[0]!);
    expect(JSON.parse(data.get('qp.progress')!)).toEqual({ ...old, wall: 'candy' });
    expect(readLocker().slots[0]?.hat).toBe('sleepy');
  });
});

describe('Collection milestones', () => {
  it('unlocks badges once by derivation without mutating XP', () => {
    expect(milestones(30).map(m => m.count)).toEqual([2, 0, 0, 0, 4, 0, 0, 0, 0, 4, 5, 1, 0, 3, 0]);
    expect(milestones(38).map(m => m.count)).toEqual([3, 3, 3, 1, 4, 0, 0, 0, 0, 4, 5, 1, 1, 4, 0]);
    expect(milestones(50, 30).every(m => m.total === m.count)).toBe(true);
    expect(milestones(50).at(-1)?.count).toBe(0);
    expect(milestones(48).find(m => m.name === 'Magical Evolution')?.count).toBe(2);
    expect(milestones(50)).toEqual(milestones(51));
    expect(new Set(ALL_ITEMS.map(rarity)).size).toBe(5);
  });

  it.each(['sleepy', 'cloud'])('changes %s art temporarily and keeps the wire format', hat => {
    const look = { hat, wall: 'wood', dance: 'flip' };
    const idle = JSON.stringify(hatArt(hat));
    expect(JSON.stringify(hatArt(hat, 0, true))).not.toBe(idle);
    expect(JSON.stringify(hatArt(hat))).toBe(idle);
    expect(decodeCosmetics(encodeCosmetics(look))).toEqual(look);
  });
});
