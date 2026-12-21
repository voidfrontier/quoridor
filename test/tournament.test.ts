import { describe, it, expect } from 'vitest';
import { advance, result, formats, type Cup } from '../src/shared/tournament';
function setup(n: number, format: number) {
  const order = Array.from({ length: n }, (_, i) => i);
  return {
    players: order.map((i) => ({
      name: String(i),
      key: String(i),
      checked: true,
      pending: false,
      rating: 1000,
      wins: 0,
      points: 0,
      byes: 0,
      losses: 0,
      opponents: [],
    })),
    order,
    phase: 'Live',
    format,
    round: 0,
    games: [],
    targets: [1],
    bronze: true,
    podium: [],
    starter: 0,
    seed: 1,
    knockout: false,
  } as unknown as Cup;
}
describe('Tournament', () => {
  formats.forEach((title, format) =>
    it(title, () => {
      for (const n of [2, 3, 4, 5, 6, 7, 8, 9, 13, 17, 32, 65]) {
        const c = setup(n, format);
        let played = 0;
        const pairs = new Set<string>();
        advance(c);
        while (c.phase === 'Live') {
          expect(c.round).toBeLessThan(2 * n + 5);
          expect(c.games.length).toBeGreaterThan(0);
          const seats = c.games.flatMap((g) => [g.a, g.b]);
          expect(new Set(seats).size).toBe(seats.length);
          for (const g of c.games) {
            pairs.add([g.a, g.b].sort().join(':'));
            result(c, g, played++ % 3 === 0 ? g.b : g.a);
          }
          advance(c);
        }
        expect(new Set(c.podium).size).toBe(Math.min(n, 3));
        if (format === 2) expect(pairs.size).toBe((n * (n - 1)) / 2);
        if (format === 1) expect(c.players.filter((p) => p.losses === 2)).toHaveLength(n - 1);
      }
    }),
  );
  it('alternates, applies one series result and skips rating bonus for small fields', () => {
    const c = setup(2, 0);
    c.targets = [2];
    advance(c);
    const g = c.games[0],
      first = g.first;
    expect(g.factor).toBe(1);
    expect(result(c, g, g.a)).toBe(false);
    expect(g.first).toBe(1 - first);
    expect(result(c, g, g.b, true)).toBe(true);
    expect(c.players[g.b].wins).toBe(1);
    expect(() => result(c, g, g.a)).toThrow();
  });
});
