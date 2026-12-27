import { describe, expect, it } from 'vitest';
import type { Mark, Target } from '../src/shared/protocol';
import { toggle } from '../src/shared/team';
import { teamHints } from '../src/client/game/team-hints';

const pawns = [{ x: 4, y: 8 }, { x: 0, y: 4 }, { x: 4, y: 0 }, { x: 8, y: 4 }];
const wall: Target = { type: 'wall', x: 2, y: 3, o: 'h' };
const move: Target = { type: 'move', x: 4, y: 4 };
const pawn: Target = { type: 'pawn', seat: 3 };

describe('numbered team hints', () => {
  it('numbers active hints per sender despite interleaved server order', () => {
    let marks: Mark[] = [];
    marks = toggle(marks, 0, wall);
    marks = toggle(marks, 2, move);
    marks = toggle(marks, 0, pawn);
    expect(teamHints(marks, pawns).map(({ seat, number, target }) => ({ seat, number, target }))).toEqual([
      { seat: 0, number: 1, target: wall },
      { seat: 0, number: 2, target: pawn },
      { seat: 2, number: 1, target: move },
    ]);
    marks = toggle(marks, 0, wall);
    expect(teamHints(marks, pawns).map(({ seat, number, target }) => ({ seat, number, target }))).toEqual([
      { seat: 0, number: 1, target: pawn },
      { seat: 2, number: 1, target: move },
    ]);
  });

  it('renumbers the three active hints when the fourth replaces the oldest', () => {
    let marks: Mark[] = [];
    for (const target of [wall, move, pawn, { type: 'move', x: 3, y: 4 } as Target]) marks = toggle(marks, 0, target);
    expect(teamHints(marks, pawns).map(h => h.number)).toEqual([1, 2, 3]);
    expect(teamHints(marks, pawns).map(h => h.target)).not.toContainEqual(wall);
  });

  it('keeps sender identity and separates badge positions for shared and perpendicular walls', () => {
    const marks: Mark[] = [
      { seat: 2, target: wall },
      { seat: 0, target: wall },
      { seat: 0, target: { type: 'wall', x: 2, y: 3, o: 'v' } },
    ];
    const hints = teamHints(marks, pawns);
    expect(hints.map(h => h.inner)).toEqual([false, false, true]);
    expect(new Set(hints.map(h => h.id)).size).toBe(3);
    expect(new Set(hints.map(h => `${h.badgeX},${h.badgeY}`)).size).toBe(3);
  });

  it('separates markers on a pawn and the square beneath it', () => {
    const hints = teamHints([
      { seat: 0, target: pawn },
      { seat: 2, target: { type: 'move', ...pawns[3] } },
    ], pawns);
    expect(hints[0].badgeX).not.toBe(hints[1].badgeX);
    expect(hints.every(h => h.badgeY < 0)).toBe(true);
  });

  it('preserves mark identity and numbering on repeated snapshots', () => {
    const marks: Mark[] = [{ seat: 0, target: wall }, { seat: 2, target: move }];
    expect(teamHints(marks, pawns)).toEqual(teamHints([...marks].reverse(), pawns));
  });
});
