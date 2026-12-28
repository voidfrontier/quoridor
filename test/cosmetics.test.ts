import { describe, expect, it } from 'vitest';
import {
  ALL_ITEMS, DANCES, EMOTE_ITEMS, HATS, MAX_UNLOCK_LEVEL, WALLS, cleanCosmetics, decodeCosmetics, encodeCosmetics,
  dragonStage, hatArt, levelFor, levelProgress, nextUnlock, unlockedEmotes, unlocksBetween, wallArt, xpForGame, xpForLevel,
  xpToNext,
} from '../src/shared/cosmetics';
import { ALL_EMOTES, EMOTES, UNLOCK_EMOTES } from '../src/shared/protocol';
import { TAUNTS } from '../src/shared/taunt';
import { PHRASES } from '../src/shared/quickchat';

describe('levels', () => {
  it('starts at level 1 and follows the curve', () => {
    expect(levelFor(0)).toBe(1);
    expect(xpForLevel(2)).toBe(50);
    expect(levelFor(49)).toBe(1);
    expect(levelFor(50)).toBe(2);
    expect(xpForLevel(3)).toBe(50 + 60);
    for (let lv = 1; lv < 40; lv++) expect(xpForLevel(lv + 1) - xpForLevel(lv)).toBe(xpToNext(lv));
  });
  it('reports progress inside a level', () => {
    expect(levelProgress(75)).toEqual({ level: 2, into: 25, need: 60 });
  });
});

describe('unlock ladder', () => {
  it('keeps every XP level populated and pins levels with more than two rewards', () => {
    const bundles: Record<number, string[]> = {
      4: ['bunny-ears', 'candy', 'jelly'],
      5: ['mochi-egg', 'pudding', 'shades'],
      6: ['bib', 'scarf', '😎'],
      8: ['cat', 'dango', 'feather'],
      9: ['eggshell', 'flip', '🤔'],
      10: ['bricks', 'jellypal', 'love'],
      12: ['loaf', 'pixel-eyes', '😭'],
      15: ['deku', 'dust', 'mochi-baby', 'paws', '💀'],
      20: ['gojo', 'volt', '👀'],
      23: ['bakugo', 'gem', 'portal'],
      25: ['echo', 'mochi-bow', 'sukuna', '💯'],
      30: ['dragon', 'flame', 'geto'],
      35: ['all-might', 'kitsune', 'mochi-angel', 'saturn', 'teddy'],
      37: ['blossoms', 'phase', 'shortcake'],
      47: ['adaptation', 'aurora', 'cotton', 'wisp'],
      48: ['butterfly', 'hearts', 'prism'],
      49: ['grove', 'princess', 'worldtree'],
      50: ['dream-dragon', 'eclipse', 'genesis', 'mochi-crown'],
    };
    for (let lv = 2; lv <= MAX_UNLOCK_LEVEL; lv++) {
      const ids = ALL_ITEMS.filter(i => i.level === lv).map(i => i.id).sort();
      expect(ids.length, 'level ' + lv).toBeGreaterThanOrEqual(1);
      if (bundles[lv]) expect(ids).toEqual(bundles[lv]);
      else expect(ids.length).toBeLessThanOrEqual(2);
    }
  });
  it('gives everyone a choice of victory dance from the start', () => {
    expect(DANCES.filter((d) => d.level === 1).length).toBeGreaterThanOrEqual(2);
    expect(new Set(DANCES.map((d) => d.id)).size).toBe(DANCES.length);
  });
  it('starts everyone with classic looks and the base emotes', () => {
    expect(HATS[0]).toMatchObject({ id: 'classic', level: 1 });
    expect(WALLS[0]).toMatchObject({ id: 'classic', level: 1 });
    expect(unlockedEmotes(1)).toEqual([]);
    expect(unlockedEmotes(MAX_UNLOCK_LEVEL)).toEqual([...UNLOCK_EMOTES]);
  });
  it('lists what a level up brings', () => {
    expect(unlocksBetween(1, 2).map((i) => i.id)).toEqual(['party', 'strawberry']);
    expect(unlocksBetween(3, 5).map((i) => i.id).sort()).toEqual(['bunny-ears', 'candy', 'jelly', 'mochi-egg', 'pudding', 'shades']);
    expect(unlocksBetween(4, 4)).toEqual([]);
    expect(nextUnlock(1)?.id).toBe('party');
    expect(nextUnlock(MAX_UNLOCK_LEVEL)).toBeNull();
  });
  it('has art for every hat and wall, and unique emotes', () => {
    for (const h of HATS.slice(1)) expect(hatArt(h.id).length).toBeGreaterThan(0);
    for (const w of WALLS) expect(wallArt(w.id).length).toBeGreaterThan(0);
    expect(new Set(ALL_EMOTES).size).toBe(EMOTES.length + UNLOCK_EMOTES.length + TAUNTS.length + PHRASES.length);
    expect(EMOTE_ITEMS.every((e) => e.level < 99)).toBe(true);
  });
  it('mirrors paths for symmetric hats', () => {
    const cat = hatArt('cat').filter((s) => s.k === 'poly');
    expect(cat.length).toBe(4);
  });
});

describe('cosmetics on the wire', () => {
  it('round-trips and rejects unknown ids', () => {
    const c = { hat: 'crown', wall: 'neon', dance: 'rocket' };
    expect(decodeCosmetics(encodeCosmetics(c))).toEqual(c);
    expect(decodeCosmetics('hacker.<script>.moonwalk')).toEqual({ hat: 'classic', wall: 'classic', dance: 'classic' });
    expect(decodeCosmetics(null)).toEqual({ hat: 'classic', wall: 'classic', dance: 'classic' });
    expect(cleanCosmetics({ hat: 'party', wall: 42 })).toEqual({ hat: 'party', wall: 'classic', dance: 'classic' });
  });
  it('reads what older clients send (no dance)', () => {
    expect(decodeCosmetics('party.candy')).toEqual({ hat: 'party', wall: 'candy', dance: 'classic' });
  });
});

describe('xpForGame', () => {
  const sum = (l: { xp: number }[]) => l.reduce((n, x) => n + x.xp, 0);
  const base = { players: 2, rounds: 10, firstWinToday: false } as const;
  it('rewards online games and wins', () => {
    expect(sum(xpForGame({ ...base, mode: 'online', won: false }))).toBe(25);
    expect(sum(xpForGame({ ...base, mode: 'online', won: true }))).toBe(60);
    expect(sum(xpForGame({ ...base, players: 4, mode: 'online', won: true }))).toBe(75);
  });
  it('scales bot games with difficulty', () => {
    expect(sum(xpForGame({ ...base, mode: 'bot', botLevel: 'easy', won: true }))).toBe(15);
    expect(sum(xpForGame({ ...base, mode: 'bot', botLevel: 'medium', won: true }))).toBe(30);
    expect(sum(xpForGame({ ...base, mode: 'bot', botLevel: 'hard', won: true }))).toBe(50);
    expect(sum(xpForGame({ ...base, mode: 'bot', botLevel: 'hard', won: false }))).toBe(20);
    expect(sum(xpForGame({ ...base, mode: 'bot', botLevel: 'champion', won: true }))).toBe(105);
    expect(sum(xpForGame({ ...base, mode: 'bot', botLevel: 'champion', won: false }))).toBe(25);
  });
  it('adds the first win of the day, never for pass & play', () => {
    expect(sum(xpForGame({ ...base, mode: 'bot', botLevel: 'easy', won: true, firstWinToday: true }))).toBe(55);
    expect(sum(xpForGame({ ...base, mode: 'hotseat', won: true, firstWinToday: true }))).toBe(10);
  });
  it('gives nothing for very short games', () => {
    expect(xpForGame({ ...base, rounds: 3, mode: 'online', won: true })).toEqual([]);
  });
});

describe('Baby Dragon', () => {
  it('follows detours, undo and victory by resignation', () => {
    expect([8, 6, 5, 3, 2, 1, 5, 8, -1].map(d => dragonStage(d, false)))
      .toEqual([0, 0, 1, 1, 2, 2, 1, 0, 0]);
    expect(dragonStage(7, true)).toBe(3);
    expect(dragonStage(0, true)).toBe(3);
    expect(new Set([0, 1, 2, 3].map(i => JSON.stringify(hatArt('dragon', i)))).size).toBe(4);
  });
  it('uses existing shared cosmetic slots', () => {
    const set = { hat: 'dragon', wall: 'magma', dance: 'flip' };
    expect(decodeCosmetics(encodeCosmetics(set))).toEqual(set);
    expect(wallArt('magma')).not.toEqual(wallArt('classic'));
  });
});

describe('Fantasy collections', () => {
  it.each([
    ['dragon', 'magma', 'awakening'],
    ['universe', 'galaxy', 'supernova'],
    ['kitsune', 'sakura', 'blossoms'],
  ])('shares %s with players and spectators', (hat, wall, dance) => {
    const look = { hat, wall, dance };
    expect(decodeCosmetics(encodeCosmetics(look))).toEqual(look);
    expect(wallArt(wall)).not.toEqual(wallArt('classic'));
    expect(hatArt(hat).length).toBeGreaterThan(0);
  });

  it('keeps previous unlocks and appends the new collection levels', () => {
    const rewards = unlocksBetween(28, 37);
    expect(Object.fromEntries(rewards.map(item => [item.id, item.level]))).toEqual({
      magma: 29, dragon: 30, awakening: 31, universe: 32, galaxy: 33, supernova: 34,
      'all-might': 35, kitsune: 35, sakura: 36, blossoms: 37,
      lava: 29, flame: 30, geto: 30, 'galaxy-skin': 32, cosmic: 33, nova: 34, saturn: 35, 'luna-pet': 36, phase: 37, teddy: 35, 'mochi-angel': 35, shortcake: 37,
    });
  });
});
