import { describe, expect, it } from 'vitest';
import { think } from '../src/shared/brain';
import { chooseAction } from '../src/shared/bot';
import { type GameState, applyAction, distances, newGame, validate } from '../src/shared/rules';

/** Deterministic random numbers so the tests always play the same games. */
function seeded(seed: number) {
  let x = seed >>> 0;
  return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 2 ** 32; };
}

const fast = { budgetMs: 1e9, maxDepth: 2 };

describe('bots without walls', () => {
  const bots = [
    ...(['easy', 'medium', 'hard', 'champion'] as const).map(level =>
      (s: GameState) => chooseAction(s, level, () => 0.3)),
    (s: GameState) => think(s, { ...fast, rng: () => 0.3 }).action,
  ];

  it('keeps advancing even when the opponent will finish next turn', () => {
    for (const n of [2, 4] as const) {
      const s = newGame(n);
      s.wallsLeft.fill(0);
      s.pawns[0] = { x: 4, y: 5 };
      s.pawns[1] = n === 2 ? { x: 1, y: 7 } : { x: 7, y: 4 };
      for (const bot of bots) expect(bot(s)).toEqual({ type: 'move', x: 4, y: 4 });
    }
  });

  it('chooses the equally short route that denies a jump while the opponent still has walls', () => {
    const s = newGame(2);
    s.wallsLeft[0] = 0;
    s.h[2 * 8 + 4] = 1;
    s.pawns = [{ x: 4, y: 5 }, { x: 4, y: 3 }];
    for (const bot of bots) expect(bot(s)).toEqual({ type: 'move', x: 3, y: 5 });
  });

  it('follows the parallel formation goal for the second seat', () => {
    const s = newGame(4, 'Parallel');
    s.turn = 1;
    s.wallsLeft.fill(0);
    for (const bot of bots) expect(bot(s)).toEqual({ type: 'move', x: 2, y: 7 });
  });

  it('takes winning jumps straight ahead and diagonally at the edge', () => {
    const s = newGame(2);
    s.wallsLeft.fill(0);
    s.pawns = [{ x: 4, y: 2 }, { x: 4, y: 1 }];
    for (const bot of bots) expect(bot(s)).toEqual({ type: 'move', x: 4, y: 0 });
    s.pawns = [{ x: 4, y: 1 }, { x: 4, y: 0 }];
    s.v[4] = 1;
    for (const bot of bots) expect(bot(s)).toEqual({ type: 'move', x: 3, y: 0 });
  });
});

describe('champion bot', () => {
  it('spends the last wall to prevent a loss even at depth one', () => {
    const s = newGame(2);
    s.pawns = [{ x: 2, y: 4 }, { x: 4, y: 7 }];
    s.wallsLeft = [1, 0];
    const a = think(s, { maxDepth: 1 }).action;
    expect(validate(s, 0, a)).toBeNull();
    applyAction(s, 0, a);
    expect(distances(s)[1]).toBeGreaterThan(1);
  });

  it('wins a pawn race where taking the other shortest route gives the opponent a win', () => {
    const s = newGame(2);
    s.wallsLeft.fill(0);
    s.pawns = [{ x: 1, y: 4 }, { x: 3, y: 3 }];
    for (const k of [23, 9, 20, 55, 15, 61]) s.h[k] = 1;
    for (const k of [6, 16, 3, 57, 7, 51, 5, 41, 27, 32]) s.v[k] = 1;
    const win = think(s, fast);
    expect(win.action).toEqual({ type: 'move', x: 2, y: 4 });
    expect(win.depth).toBe(11);
    applyAction(s, 0, { type: 'move', x: 1, y: 3 });
    expect(think(s, fast).score).toBeGreaterThan(99000);
  });

  it('only plays legal moves, in 2 and 4 player games', () => {
    for (const n of [2, 4] as const) {
      const rng = seeded(n);
      const s: GameState = newGame(n);
      // Easy bots shake the board up; the champion plays one seat.
      while (s.winner === null && s.ply < 160) {
        const a = s.turn === 0 ? think(s, { ...fast, rng }).action : chooseAction(s, 'easy', rng);
        expect(validate(s, s.turn, a)).toBeNull();
        applyAction(s, s.turn, a);
      }
    }
  });

  it('takes a win in one', () => {
    const s = newGame(2);
    s.pawns[0] = { x: 2, y: 1 };
    expect(think(s, fast).action).toEqual({ type: 'move', x: 2, y: 0 });
  });

  it('walls an opponent who is about to win', () => {
    const s = newGame(2);
    s.pawns[0] = { x: 4, y: 6 };
    s.pawns[1] = { x: 1, y: 7 };
    const a = think(s, fast).action;
    expect(a.type).toBe('wall');
    const after = structuredClone(s);
    applyAction(after, 0, a);
    expect(distances(after)[1]).toBeGreaterThan(1);
  });

  it('stays inside its time budget', () => {
    const s = newGame(2);
    const t0 = Date.now();
    think(s, { budgetMs: 150 });
    expect(Date.now() - t0).toBeLessThan(600);
  });

  it('beats the hard bot', () => {
    let wins = 0;
    for (let g = 0; g < 2; g++) {
      const s = newGame(2);
      const rng = seeded(g + 7);
      const champ = g % 2;
      while (s.winner === null && s.ply < 300) {
        const a = s.turn === champ ? think(s, { budgetMs: 1e9, maxDepth: 4, rng }).action : chooseAction(s, 'hard', rng);
        applyAction(s, s.turn, a);
      }
      if (s.winner === champ) wins++;
    }
    expect(wins).toBe(2);
  }, 60_000);
});
