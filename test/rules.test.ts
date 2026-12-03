import { describe, expect, it } from 'vitest';
import {
  type GameState, newGame, pawnMoves, play, validate, forfeit, distances, canPlaceWall,
} from '../src/shared/rules';
import { chooseAction } from '../src/shared/bot';

const sorted = (ps: { x: number; y: number }[]) =>
  ps.map((p) => `${p.x},${p.y}`).sort();

function put(s: GameState, seat: number, ...walls: [number, number, 'h' | 'v'][]) {
  for (const [x, y, o] of walls) {
    const i = y * 8 + x;
    (o === 'h' ? s.h : s.v)[i] = 1;
    s.walls.push({ x, y, o, by: seat });
  }
}

describe('setup', () => {
  it('2p starts and walls', () => {
    const s = newGame(2);
    expect(s.pawns).toEqual([{ x: 4, y: 8 }, { x: 4, y: 0 }]);
    expect(s.wallsLeft).toEqual([10, 10]);
    expect(distances(s)).toEqual([8, 8]);
  });
  it('4p starts and walls', () => {
    const s = newGame(4);
    expect(s.pawns).toEqual([{ x: 4, y: 8 }, { x: 0, y: 4 }, { x: 4, y: 0 }, { x: 8, y: 4 }]);
    expect(s.wallsLeft).toEqual([5, 5, 5, 5]);
    expect(distances(s)).toEqual([8, 8, 8, 8]);
  });
});

describe('pawn moves', () => {
  it('basic moves from start', () => {
    const s = newGame(2);
    expect(sorted(pawnMoves(s, 0))).toEqual(sorted([{ x: 3, y: 8 }, { x: 5, y: 8 }, { x: 4, y: 7 }]));
  });
  it('walls block moves', () => {
    const s = newGame(2);
    put(s, 1, [3, 7, 'h']); // blocks (3,7)-(3,8) and (4,7)-(4,8)
    expect(sorted(pawnMoves(s, 0))).toEqual(sorted([{ x: 3, y: 8 }, { x: 5, y: 8 }]));
  });
  it('straight jump', () => {
    const s = newGame(2);
    s.pawns = [{ x: 4, y: 5 }, { x: 4, y: 4 }];
    expect(sorted(pawnMoves(s, 0))).toContain('4,3');
    expect(sorted(pawnMoves(s, 0))).not.toContain('4,4');
  });
  it('diagonal jump when wall behind', () => {
    const s = newGame(2);
    s.pawns = [{ x: 4, y: 5 }, { x: 4, y: 4 }];
    put(s, 1, [4, 3, 'h']); // wall between (4,3) and (4,4)
    expect(sorted(pawnMoves(s, 0))).toEqual(sorted([
      { x: 3, y: 5 }, { x: 5, y: 5 }, { x: 4, y: 6 }, { x: 3, y: 4 }, { x: 5, y: 4 },
    ]));
  });
  it('diagonal jump when board edge behind', () => {
    const s = newGame(2);
    s.pawns = [{ x: 4, y: 1 }, { x: 4, y: 0 }];
    expect(sorted(pawnMoves(s, 0))).toEqual(sorted([
      { x: 3, y: 1 }, { x: 5, y: 1 }, { x: 4, y: 2 }, { x: 3, y: 0 }, { x: 5, y: 0 },
    ]));
  });
  it('diagonal blocked by side wall', () => {
    const s = newGame(2);
    s.pawns = [{ x: 4, y: 1 }, { x: 4, y: 0 }];
    put(s, 1, [4, 0, 'v']); // blocks (4,0)-(5,0) and (4,1)-(5,1)
    expect(sorted(pawnMoves(s, 0))).toEqual(sorted([
      { x: 3, y: 1 }, { x: 4, y: 2 }, { x: 3, y: 0 },
    ]));
  });
  it('cannot jump over a pawn through a wall between them', () => {
    const s = newGame(2);
    s.pawns = [{ x: 4, y: 5 }, { x: 4, y: 4 }];
    put(s, 1, [4, 4, 'h']); // wall between rows 4 and 5 at cols 4,5
    expect(sorted(pawnMoves(s, 0))).not.toContain('4,3');
    expect(sorted(pawnMoves(s, 0))).not.toContain('3,4');
  });
  it('4p: pawn behind pawn forces diagonal', () => {
    const s = newGame(4);
    s.pawns = [{ x: 4, y: 5 }, { x: 4, y: 4 }, { x: 4, y: 3 }, { x: 8, y: 4 }];
    expect(sorted(pawnMoves(s, 0))).toEqual(sorted([
      { x: 3, y: 5 }, { x: 5, y: 5 }, { x: 4, y: 6 }, { x: 3, y: 4 }, { x: 5, y: 4 },
    ]));
  });
  it('forfeited pawns are not obstacles', () => {
    const s = newGame(4);
    s.pawns = [{ x: 4, y: 5 }, { x: 4, y: 4 }, { x: 0, y: 0 }, { x: 8, y: 4 }];
    s.out[1] = true;
    expect(sorted(pawnMoves(s, 0))).toContain('4,4');
  });
});

describe('walls', () => {
  it('rejects overlap and crossing', () => {
    const s = newGame(2);
    expect(play(s, 0, { type: 'wall', x: 3, y: 3, o: 'h' })).toBeNull();
    expect(validate(s, 1, { type: 'wall', x: 3, y: 3, o: 'h' })).toBe('illegal_wall');
    expect(validate(s, 1, { type: 'wall', x: 4, y: 3, o: 'h' })).toBe('illegal_wall');
    expect(validate(s, 1, { type: 'wall', x: 2, y: 3, o: 'h' })).toBe('illegal_wall');
    expect(validate(s, 1, { type: 'wall', x: 3, y: 3, o: 'v' })).toBe('illegal_wall');
    expect(validate(s, 1, { type: 'wall', x: 5, y: 3, o: 'h' })).toBeNull();
    expect(validate(s, 1, { type: 'wall', x: 3, y: 4, o: 'v' })).toBeNull();
  });
  it('rejects out of range and junk', () => {
    const s = newGame(2);
    expect(validate(s, 0, { type: 'wall', x: 8, y: 0, o: 'h' })).toBe('illegal_wall');
    expect(validate(s, 0, { type: 'wall', x: -1, y: 0, o: 'h' })).toBe('illegal_wall');
    expect(validate(s, 0, { type: 'wall', x: 1.5, y: 0, o: 'h' })).toBe('illegal_wall');
    expect(validate(s, 0, { type: 'wall', x: 1, y: 0, o: 'x' as 'h' })).toBe('illegal_wall');
    expect(validate(s, 0, { type: 'nope' } as never)).toBe('bad_action');
  });
  it('rejects walls that cut every path', () => {
    const s = newGame(2);
    // Box seat 1 (at 4,0) in: walls along row 0/1 boundary and a vertical one.
    put(s, 0, [0, 0, 'h'], [2, 0, 'h'], [4, 0, 'h'], [6, 0, 'h']);
    // Only gap: column 8 between rows 0 and 1. Closing it with a vertical wall at x=7 rows 0..1
    expect(canPlaceWall(s, 0, { x: 7, y: 0, o: 'v' })).toBe(false);
    expect(validate(s, 0, { type: 'wall', x: 7, y: 0, o: 'v' })).toBe('illegal_wall');
  });
  it('wall count runs out', () => {
    const s = newGame(2);
    s.wallsLeft[0] = 0;
    expect(validate(s, 0, { type: 'wall', x: 0, y: 0, o: 'h' })).toBe('no_walls_left');
  });
});

describe('turns and winning', () => {
  it('enforces turn order and detects win', () => {
    const s = newGame(2);
    expect(validate(s, 1, { type: 'move', x: 4, y: 1 })).toBe('not_your_turn');
    s.pawns[0] = { x: 0, y: 1 };
    expect(play(s, 0, { type: 'move', x: 0, y: 0 })).toBeNull();
    expect(s.winner).toBe(0);
    expect(validate(s, 1, { type: 'move', x: 4, y: 1 })).toBe('game_over');
  });
  it('4p forfeit skips seat and last player standing wins', () => {
    const s = newGame(4);
    forfeit(s, 1);
    expect(play(s, 0, { type: 'move', x: 4, y: 7 })).toBeNull();
    expect(s.turn).toBe(2);
    forfeit(s, 2);
    expect(s.turn).toBe(3);
    expect(s.winner).toBeNull();
    forfeit(s, 3);
    expect(s.winner).toBe(0);
  });
});

describe('bots', () => {
  for (const n of [2, 4] as const) {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      it(`${level} bots finish a ${n}p game with legal moves`, () => {
        const s = newGame(n);
        let seed = 42;
        const rng = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
        for (let i = 0; i < 400 && s.winner === null; i++) {
          const a = chooseAction(s, level, rng);
          expect(play(s, s.turn, a)).toBeNull();
        }
        expect(s.winner).not.toBeNull();
      }, 60000);
    }
  }
  it('hard beats easy in most 2p games', () => {
    let hardWins = 0;
    for (let g = 0; g < 6; g++) {
      const s = newGame(2);
      let seed = 7 + g;
      const rng = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      const hardSeat = g % 2;
      for (let i = 0; i < 400 && s.winner === null; i++) {
        const a = chooseAction(s, s.turn === hardSeat ? 'hard' : 'easy', rng);
        play(s, s.turn, a);
      }
      if (s.winner === hardSeat) hardWins++;
    }
    expect(hardWins).toBeGreaterThanOrEqual(5);
  }, 120000);
  it('hard bot move is fast enough', () => {
    const s = newGame(2);
    const t = performance.now();
    chooseAction(s, 'hard');
    expect(performance.now() - t).toBeLessThan(1500);
  });
});
