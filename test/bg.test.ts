import { describe, expect, it } from 'vitest';
import { PATTERNS, SHUFFLE_POOL, halftoneSvg, isChoice, shufflePick } from '../src/client/bg';

describe('background patterns', () => {
  it('accepts only known choices', () => {
    for (const p of PATTERNS) expect(isChoice(p)).toBe(true);
    expect(isChoice('shuffle')).toBe(true);
    expect(isChoice('stripes')).toBe(false);
    expect(isChoice(null)).toBe(false);
  });

  it('shuffle never repeats the last pattern', () => {
    for (const last of SHUFFLE_POOL) {
      for (const r of [0, 0.3, 0.6, 0.999]) expect(shufflePick(last, () => r)).not.toBe(last);
    }
  });

  it('shuffle can land on every pattern but never the plain colour', () => {
    const seen = new Set([0, 0.26, 0.51, 0.76].map((r) => shufflePick(null, () => r)));
    expect(seen.size).toBe(SHUFFLE_POOL.length);
    expect(seen.has('solid')).toBe(false);
    expect(PATTERNS).toContain('solid');
  });

  it('halftone dots shrink away from their corner and stay small', () => {
    const uri = halftoneSvg(480, 20, 6, '#fff', 'tl');
    const svg = decodeURIComponent(uri.slice('url("data:image/svg+xml,'.length, -2));
    const radii = [...svg.matchAll(/cx='(\d+)' cy='(\d+)' r='([\d.]+)'/g)].map((m) => ({
      d: Math.hypot(+m[1], +m[2]),
      r: +m[3],
    }));
    expect(radii.length).toBeGreaterThan(50);
    expect(radii.length).toBeLessThan(600);
    const near = radii.filter((x) => x.d < 50);
    const far = radii.filter((x) => x.d > 340);
    expect(Math.min(...near.map((x) => x.r))).toBeGreaterThan(Math.max(...far.map((x) => x.r)));
    expect(uri.length).toBeLessThan(40_000);
  });
});
