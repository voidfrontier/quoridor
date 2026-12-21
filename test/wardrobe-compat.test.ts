import { jellyArt, layers } from '../src/client/game/rig';
import { AWARDS } from '../src/shared/achievements';
import { describe, expect, it } from 'vitest';
import { parseLocker } from '../src/client/collection';
import { cleanCosmetics, decodeCosmetics, encodeCosmetics, ALL_ITEMS } from '../src/shared/cosmetics';
import { decodeWear, encodeWear } from '../src/shared/accessories';
import { beginReplay } from '../src/shared/replay';

// Baseline f944d9f. Allow additions, but never silently repurpose established ids.
const inventory = {
  hat: 'classic party shades cat bow sprout headphones horns wizard halo crown dragon universe kitsune cloud sleepy butterfly worldtree genesis',
  wall: 'classic candy dots bricks wood neon gem gold magma galaxy sakura',
  dance: 'classic wiggle jelly flip disco tornado rocket awakening supernova blossoms prism grove eclipse',
  emote: '🥳 😎 🤔 😭 💀 🙏 👀 🎉 💯 🐢',
  outfit: 'scarf knight cloak',
  wings: 'feather ember luna',
  face: 'blush sunmark stars',
  pet: 'jellypal chick wisp',
};
const outfits = [
  { hat: 'classic', wall: 'classic', dance: 'classic' },
  {
    hat: 'dragon',
    wall: 'magma',
    dance: 'awakening',
    outfit: 'scarf',
    wings: 'feather',
    face: 'blush',
    pet: 'jellypal',
  },
  {
    hat: 'genesis',
    wall: 'galaxy',
    dance: 'eclipse',
    outfit: 'cloak',
    wings: 'luna',
    face: 'stars',
    pet: 'wisp',
  },
];

describe('v1.11.1 wardrobe', () => {
  it.each(Object.entries(inventory))('preserves %s ids', (kind, ids) => {
    const actual = ALL_ITEMS.filter((item) => item.kind === kind).map((item) => item.id);
    expect(actual).toEqual(expect.arrayContaining(ids.split(' ')));
    expect(new Set(actual).size).toBe(actual.length);
  });
  it('retains online badge, pet and title reward ids', () => {
    expect(AWARDS.map((a) => a.id)).toEqual(
      expect.arrayContaining([
        'warrior',
        'architect',
        'leap',
        'warrior2',
        'warrior3',
        'architect2',
        'architect3',
        'leap2',
        'leap3',
      ]),
    );
  });
  it('preserves three saved outfits, device effects and replay seat data', () => {
    const locker = { slots: outfits, aura: true, trails: false };
    expect(parseLocker(JSON.parse(JSON.stringify(locker)))).toEqual(locker);
    const info = { mode: 'friends' as const, seats: outfits.slice(1).map((cos) => ({ cos, bot: false })) };
    const replay = beginReplay(0, ['A', 'B'], info);
    expect(replay.info?.seats.map((s) => cleanCosmetics(s.cos))).toEqual(outfits.slice(1));
  });
  it('retains distinct cos and wear payloads and supports older rooms', () => {
    expect(encodeCosmetics(outfits[2])).toBe('genesis.galaxy.eclipse');
    expect(encodeWear(outfits[2])).toBe('1.cloak.luna.stars.wisp');
    expect(decodeCosmetics('classic.classic')).toEqual(outfits[0]);
    for (const look of outfits) {
      expect({ ...decodeCosmetics(encodeCosmetics(look)), ...decodeWear(encodeWear(look)) }).toEqual(look);
    }
  });
});

it('keeps the jelly silhouette and independent accessory stacking order', () => {
  expect(layers).toEqual([
    'backEffect',
    'wings',
    'base',
    'skin',
    'pattern',
    'shine',
    'cheeks',
    'face',
    'outfit',
    'faceAccessory',
    'head',
    'orbit',
    'pet',
    'props',
    'effect',
  ]);
  const body = jellyArt('#ff5a5f', '#b74044');
  expect(body.base).toEqual([
    { k: 'rect', x: -28, y: -30, w: 56, h: 56, r: 26, fill: '#b74044' },
    { k: 'rect', x: -28, y: -34, w: 56, h: 54, r: 26, fill: '#ff5a5f' },
  ]);
  expect(body.shine).toHaveLength(1);
  expect(body.cheeks).toHaveLength(2);
});
