import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_ITEMS, DEFAULT_COSMETICS, xpForLevel, type CosmeticItem } from '../src/shared/cosmetics';

const KEY = 'qp.progress';
const find = (id: string) => ALL_ITEMS.find(i => i.id === id)!;
const none: CosmeticItem = { kind: 'aura', id: 'none', name: 'None', level: 1 };

async function fixture(xp = xpForLevel(6)) {
  vi.resetModules();
  const initial = { ...DEFAULT_COSMETICS, xp, fresh: ['hat:party'], winDay: '2026-12-27' };
  const data = new Map([[KEY, JSON.stringify(initial)]]);
  const setItem = vi.fn((key: string, value: string) => data.set(key, value));
  vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null, setItem });
  const p = await import('../src/client/progress');
  return { p, initial, data, setItem };
}
afterEach(() => { vi.unstubAllGlobals(); });

describe('one-tap outfit selection and Undo', () => {
  it('saves the unlocked item once, does not write when tapped again, and restores the former slot', async () => {
    const { p, data, setItem, initial } = await fixture();
    const result = await p.equipWithUndo(find('yuta-hair'));
    expect(result).toEqual({ status: 'equipped', change: { kind: 'hat', before: 'classic', after: 'yuta-hair' } });
    expect(p.equipped().hat).toBe('yuta-hair');
    expect(JSON.parse(data.get(KEY)!).hat).toBe('yuta-hair');
    expect(await p.equipWithUndo(find('yuta-hair'))).toEqual({ status: 'unchanged' });
    expect(setItem).toHaveBeenCalledTimes(1);
    if (result.status !== 'equipped') throw Error('expected change');
    expect(await p.undoEquip(result.change)).toBe(true);
    expect(JSON.parse(data.get(KEY)!)).toEqual(initial);
  });
  it('rejects a locked hat, emote, and locked Journey collectible without writing progress', async () => {
    const { p, setItem } = await fixture(0);
    expect(await p.equipWithUndo(find('dragon'))).toEqual({ status: 'locked' });
    expect(await p.equipWithUndo(ALL_ITEMS.find(i => i.kind === 'emote')!)).toEqual({ status: 'locked' });
    expect(await p.equipWithUndo(ALL_ITEMS.find(i => i.journeyDays)!)).toEqual({ status: 'locked' });
    expect(setItem).not.toHaveBeenCalled();
    expect(p.equipped().hat).toBe('classic');
  });
  it('undoes None/removal without replacing other slots or XP', async () => {
    const { p, data, initial } = await fixture();
    await p.equipWithUndo(find('orbit-blue'));
    const removed = await p.equipWithUndo(none);
    expect(removed).toEqual({ status: 'equipped', change: { kind: 'aura', before: 'orbit-blue', after: 'none' } });
    expect(p.equipped().aura).toBeUndefined();
    if (removed.status !== 'equipped') throw Error('expected change');
    await p.equipWithUndo(find('yuta-hair'));
    const saved = JSON.parse(data.get(KEY)!);
    data.set(KEY, JSON.stringify({ ...saved, xp: saved.xp + 5 }));
    expect(await p.undoEquip(removed.change)).toBe(true);
    expect(p.equipped()).toMatchObject({ hat: 'yuta-hair', aura: 'orbit-blue' });
    expect(p.xp()).toBe(initial.xp + 5);
  });
  it('does not clobber a later selection in the same slot', async () => {
    const { p, setItem } = await fixture();
    const first = await p.equipWithUndo(find('yuta-hair'));
    await p.equipWithUndo(find('party'));
    if (first.status !== 'equipped') throw Error('expected change');
    expect(await p.undoEquip(first.change)).toBe(false);
    expect(p.equipped().hat).toBe('party');
    expect(setItem).toHaveBeenCalledTimes(2);
  });
  it('restores an empty optional slot without saving a none ID', async () => {
    const { p, data } = await fixture();
    const result = await p.equipWithUndo(find('orbit-blue'));
    if (result.status !== 'equipped') throw Error('expected change');
    expect(await p.undoEquip(result.change)).toBe(true);
    expect(p.equipped().aura).toBeUndefined();
    expect(JSON.parse(data.get(KEY)!).aura).toBeUndefined();
  });
});
