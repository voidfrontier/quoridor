import { describe, expect, it } from 'vitest';
import {
  attachments,
  expressionArt,
  motionNames,
  movement,
  moveTime,
  outline,
  rest,
  sampleMotion,
  shadowScale,
  travelTime,
} from '../src/client/game/jelly';
import { jellyArt } from '../src/client/game/rig';
import { HATS } from '../src/shared/cosmetics';

const base = jellyArt('#ff5a5f', '#b74044').base!;
describe('Living Jelly', () => {
  it.each(motionNames)('keeps %s grounded and restores every layer', (motion) => {
    expect(sampleMotion(motion, 0)).toBe(rest);
    expect(sampleMotion(motion, 1)).toBe(rest);
    for (let i = 1; i < 40; i++) {
      const p = sampleMotion(motion, i / 40);
      const belly = outline(base, p)[0];
      if (belly.k === 'poly') {
        expect(belly.p.every(Number.isFinite)).toBe(true);
        expect(Math.max(...belly.p.filter((_, index) => index % 2 === 1))).toBeCloseTo(26);
      }
      const slots = attachments(p, 'dragon');
      expect(slots.faceAccessory).toEqual(slots.face);
      expect(slots.head).toEqual(slots.orbit);
      expect(Object.values(slots).every((tr) => tr.sx > 0 && tr.sy > 0 && Number.isFinite(tr.x + tr.y))).toBe(
        true,
      );
    }
  });
  it('keeps the original timing, anticipates, stretches, lands and settles', () => {
    expect(moveTime(false)).toBeCloseTo(0.82);
    expect(moveTime(true)).toBeCloseTo(0.96);
    for (const jump of [false, true]) {
      const apex = 0.07 + travelTime(jump) / 2;
      expect(movement(0.07, jump).squash).toBeGreaterThan(0);
      expect(movement(apex, jump).squash).toBeLessThan(0);
      expect(movement(apex, jump, -1).bend).toBeCloseTo(-movement(apex, jump).bend);
      expect(movement(0.13 + travelTime(jump), jump).squash).toBeGreaterThan(0);
      expect(movement(moveTime(jump), jump)).toBe(rest);
    }
  });
  it('only lets unfitted hats lift away from the face and keeps pets independent', () => {
    const pose = sampleMotion('shock', 0.5);
    for (const { id } of HATS) {
      const { head, face, pet } = attachments(pose, id);
      if (id === 'shades' || id === 'headphones' || id === 'yuta-hair') expect(head).toEqual(face);
      else expect(head!.y).toBeLessThan(attachments({ ...pose, hatLift: 0 }, id).head!.y);
      expect(pet!.sy).toBe(1);
    }
  });
  it('widens the shadow as the body melts and shrinks it during a jump', () => {
    expect(shadowScale(0, rest)).toBe(1);
    expect(shadowScale(90, rest)).toBeLessThan(1);
    expect(shadowScale(0, sampleMotion('melt', 0.5))).toBeGreaterThan(1);
    expect(outline(base, rest)).toBe(base);
  });
  it('keeps the permanent face separate from temporary expressions', () => {
    expect(expressionArt('normal')).toEqual([]);
    for (const name of ['wink', 'happy', 'shock', 'laugh', 'focus'] as const) {
      expect(sampleMotion(name, 0.5).expression).toBe(name);
      expect(expressionArt(name).length).toBeGreaterThan(0);
    }
  });
});
