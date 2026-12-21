import { it, expect } from 'vitest';
import {
  newGame,
  play,
  cloneState,
  distances,
  won,
  team,
  slots,
  pawnMoves,
  forfeit,
  canPlaceWall,
} from '../src/shared/rules';
import { beginReplay, append, frames } from '../src/shared/replay';
import { toggle, expire, validTarget } from '../src/shared/team';
import type { Mark, Target } from '../src/shared/protocol';

it.each(['Opposite', 'Adjacent', 'Parallel'] as const)(
  'keeps clockwise seats, independent walls and two winners for %s',
  (f) => {
    const s = newGame(4, f);
    expect(slots[f].map((i) => i).sort()).toEqual([0, 1, 2, 3]);
    expect(distances(s)).toEqual([8, 8, 8, 8]);
    expect(cloneState(s)).toEqual(s);
    for (let i = 0; i < 4; i++) {
      expect(s.turn).toBe(i);
      expect(play(s, i, { type: 'wall', x: i * 2, y: 3, o: 'h' })).toBeNull();
    }
    expect(s.wallsLeft).toEqual([4, 4, 4, 4]);
    expect(s.turn).toBe(0);
    s.pawns[0] = { x: 3, y: 1 };
    expect(play(s, 0, { type: 'move', x: 3, y: 0 })).toBeNull();
    expect(s.pawns.map((_, i) => won(s, i))).toEqual(
      f === 'Opposite'
        ? [true, false, true, false]
        : f === 'Parallel'
          ? [true, true, false, false]
          : [true, false, false, true],
    );
  },
);
it('uses parallel goals for validation and replay', () => {
  const s = newGame(4, 'Parallel');
  expect(s.pawns).toEqual([
    { x: 6, y: 8 },
    { x: 2, y: 8 },
    { x: 2, y: 0 },
    { x: 6, y: 0 },
  ]);
  const r = beginReplay(1, ['a', 'b', 'c', 'd'], { formation: 'Parallel', mode: 'friends', seats: [] });
  append(r, { t: 'play', seat: 1, a: { type: 'move', x: 2, y: 7 }, auto: false });
  const final = frames(r).at(-1)!;
  expect(distances(final)).toEqual([8, 7, 8, 8]);
  s.pawns[1] = { x: 0, y: 8 };
  s.v[6 * 8] = 1;
  expect(canPlaceWall(s, 1, { x: 0, y: 7, o: 'h' })).toBe(true);
  s.v[6 * 8] = 0;
  s.v[7 * 8 + 1] = 1;
  expect(canPlaceWall(s, 1, { x: 0, y: 7, o: 'h' })).toBe(false);
});
it('allows friendly leapfrog and limits jumps over a line to a diagonal', () => {
  const s = newGame(4, 'Parallel');
  s.pawns[1] = { x: 6, y: 7 };
  expect(pawnMoves(s, 0)).toContainEqual({ x: 6, y: 6 });
  s.pawns[2] = { x: 6, y: 6 };
  expect(pawnMoves(s, 0)).toContainEqual({ x: 5, y: 7 });
  expect(pawnMoves(s, 0)).not.toContainEqual({ x: 6, y: 5 });
});
it('ends on last remaining team but never awards a forfeited teammate', () => {
  const s = newGame(4, 'Opposite');
  forfeit(s, 0);
  forfeit(s, 1);
  forfeit(s, 3);
  expect(s.winner).toBe(2);
  expect(won(s, 0)).toBe(false);
  const a = newGame(4, 'Adjacent');
  forfeit(a, 0);
  forfeit(a, 3);
  expect(team('Adjacent', a.winner!)).toBe('A');
});
it('limits each sender independently and clears only the acting player’s incoming pings', () => {
  const s = newGame(4, 'Parallel');
  let marks: Mark[] = [];
  for (let i = 0; i < 4; i++) for (let x = 0; x < 4; x++) marks = toggle(marks, i, { type: 'move', x, y: 1 });
  expect(marks).toHaveLength(12);
  expect(marks[0].target).toEqual({ type: 'move', x: 1, y: 1 });
  marks = expire(s, marks, 1);
  expect(marks).toHaveLength(9);
  expect(marks.some((m) => m.seat === 0)).toBe(false);
  expect(toggle(marks, 1, { type: 'move', x: 1, y: 1 })).toHaveLength(8);
  const t: Target = { type: 'wall', x: 1, y: 1, o: 'h' };
  s.wallsLeft[0] = 0;
  expect(validTarget(s, 0, t)).toBe(true);
  s.wallsLeft[1] = 0;
  expect(validTarget(s, 0, t)).toBe(false);
  expect(validTarget(s, 0, { type: 'pawn', seat: 7 })).toBe(false);
});
it('keeps the original solo winner and geometry for duels and FFA', () => {
  for (const n of [2, 4] as const) {
    const s = newGame(n);
    expect(s.formation).toBeUndefined();
    expect(s.pawns[0]).toEqual({ x: 4, y: 8 });
    expect(s.wallsLeft[0]).toBe(n === 2 ? 10 : 5);
    if (n === 4) {
      forfeit(s, 1);
      forfeit(s, 3);
      expect(s.winner).toBeNull();
    }
    s.winner = 0;
    expect(won(s, 2)).toBe(false);
  }
});
