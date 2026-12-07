import { describe, expect, it } from 'vitest';
import { guessLimiter, isGmSecret, tapCounter } from '../src/shared/gm';

describe('GM secret', () => {
  it('accepts base64 of the phrase', async () => {
    expect(await isGmSecret(btoa('easter egg gm nih bos'))).toBe(true);
  });
  it('rejects anything else', async () => {
    expect(await isGmSecret('easter egg gm nih bos')).toBe(false);
    expect(await isGmSecret('')).toBe(false);
    expect(await isGmSecret(null)).toBe(false);
    expect(await isGmSecret('x'.repeat(500))).toBe(false);
  });
});

describe('GM door taps', () => {
  it('opens on the 7th quick tap, then starts over', () => {
    const tap = tapCounter(7, 3000);
    const runs = Array.from({ length: 7 }, (_, i) => tap(i * 200));
    expect(runs).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(tap(1500)).toBe(1);
  });
  it('slow taps never add up', () => {
    const tap = tapCounter(7, 3000);
    let last = 0;
    for (let i = 0; i < 20; i++) last = tap(i * 600);
    expect(last).toBeLessThan(7);
  });
});

describe('GM guess limiter', () => {
  it('locks for a while after 5 misses', () => {
    const g = guessLimiter(5, 30000);
    for (let i = 0; i < 4; i++) g.miss(0);
    expect(g.wait(0)).toBe(0);
    g.miss(1000);
    expect(g.wait(1000)).toBe(30000);
    expect(g.wait(31000)).toBe(0);
  });
});
