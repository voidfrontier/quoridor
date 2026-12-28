import { describe, expect, it } from 'vitest';
import {
  ALL_ITEMS,
  DEFAULT_COSMETICS,
  cleanCosmetics,
  encodeCosmetics,
  decodeCosmetics,
  encodeEffects,
  decodeEffects,
  hatArt,
  wallArt,
  fxSlots,
  type FxSlot,
  type Shape,
} from '../src/shared/cosmetics';
import { accessoryArt, encodeWear, decodeWear, slots } from '../src/shared/accessories';
import { layers } from '../src/client/game/rig';
import { accents } from '../src/client/game/effects';

function validateShapes(id: string, shapes: Shape[]) {
  expect(shapes.length, id).toBeGreaterThan(0);
  for (const shape of shapes) {
    for (const value of Object.values(shape)) {
      if (typeof value === 'number') expect(Number.isFinite(value), id).toBe(true);
    }
    if (shape.k === 'poly') {
      expect(shape.p.length, id).toBeGreaterThanOrEqual(6);
      expect(shape.p.length % 2, id).toBe(0);
      expect(shape.p.every(Number.isFinite), id).toBe(true);
    }
    if (shape.k === 'path') expect(shape.d, id).toMatch(/^M[MLQCZ0-9., +-]+$/);
    if (shape.alpha !== undefined) expect(shape.alpha >= 0 && shape.alpha <= 1, id).toBe(true);
  }
}
describe('Wardrobe catalog contracts', () => {
  it('keeps IDs unique except the shared classic defaults', () => {
    const seen = new Set<string>();
    for (const { kind, id, name, level } of ALL_ITEMS) {
      const key = id === 'classic' ? kind + ':' + id : id;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
      expect(name.trim(), key).not.toBe('');
      expect(Number.isInteger(level) && level >= 1 && level <= 50, key).toBe(true);
      if (kind !== 'emote') expect(id, key).toMatch(/^[a-z0-9-]+$/);
    }
  });
  it.each(ALL_ITEMS.filter((item) => item.kind !== 'emote'))(
    'validates $kind/$id in storage, artwork and transport',
    ({ kind, id }) => {
      const look = { ...DEFAULT_COSMETICS, [kind]: id };
      expect(cleanCosmetics(look)).toEqual(look);
      const decoded = {
        ...decodeCosmetics(encodeCosmetics(look)),
        ...decodeWear(encodeWear(look)),
        ...decodeEffects(encodeEffects(look)),
      };
      expect(decoded).toEqual(look);
      if (kind === 'hat' && id !== 'classic') validateShapes(id, hatArt(id));
      if (kind === 'wall') {
        if (id !== 'classic') expect(wallArt(id)).not.toBe(wallArt('classic'));
        validateShapes(id, wallArt(id));
      }
      if (slots.some((key) => key === kind)) validateShapes(id, accessoryArt(id));
      if (fxSlots.some((key) => key === kind)) {
        const parts = accents(look, kind as FxSlot);
        expect(parts.length).toBeGreaterThan(0);
        for (const part of parts) {
          expect(layers).toContain(part.layer);
          validateShapes(id, part.shapes);
        }
      }
    },
  );
  it('fits the longest simultaneous IDs in both legacy fields', () => {
    const longest = (kind: string) =>
      ALL_ITEMS.filter((i) => i.kind === kind)
        .map((i) => i.id)
        .sort((a, b) => b.length - a.length)[0];
    const look = {
      ...DEFAULT_COSMETICS,
      ...Object.fromEntries(['hat', 'wall', 'dance', ...slots].map((k) => [k, longest(k)])),
    };
    expect(encodeCosmetics(look).length).toBeLessThanOrEqual(60);
    expect(encodeWear(look).length).toBeLessThanOrEqual(64);
  });
  it('pins the original codes so a reordered mapping cannot silently change old looks', () => {
    const values = [
      ['galaxy-skin', 'lava', 'holo', 'gojo', 'sukuna', 'geto', 'bubblegum', 'deku', 'bakugo', 'all-might'],
      ['volt', 'flame', 'cosmic', 'glitch', 'orbit-blue', 'rift-red', 'love', 'ribbon'],
      ['rainbow', 'dust', 'echo', 'paws', 'cotton'],
      ['portal', 'phase'],
      ['nova', 'aurora', 'hearts'],
    ];
    const keys = ['skin', 'aura', 'trail', 'spawn', 'victory'];
    expect(fxSlots).toEqual(keys);
    values.forEach((ids, i) =>
      ids.forEach((id, j) => {
        const digits = ['0', '0', '0', '0', '0'];
        digits[i] = (j + 1).toString(36);
        expect(decodeEffects('1' + digits.join(''))).toEqual({ [keys[i]]: id });
      }),
    );
  });
});
