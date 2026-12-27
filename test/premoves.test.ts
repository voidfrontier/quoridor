import { expect, it } from 'vitest';
import { newGame, play, type Action } from '../src/shared/rules';
import { premoveMode, project } from '../src/client/game/premoves';

it('keeps the board inactive until Plan and preserves saved moves until our turn', () => {
  expect(premoveMode(false, false, 0)).toEqual({ interactive: false, execute: false, label: 'Plan Next Moves' });
  expect(premoveMode(false, true, 1)).toEqual({ interactive: true, execute: false, label: 'Done Planning' });
  expect(premoveMode(false, false, 1)).toEqual({ interactive: false, execute: false, label: 'Edit' });
  expect(premoveMode(true, false, 1).execute).toBe(true);
  expect(premoveMode(true, false, 0)).toEqual({ interactive: true, execute: false, label: 'Plan' });
  expect(premoveMode(true, true, 1)).toEqual({ interactive: true, execute: false, label: 'Play' });
});

const move = (y: number, x = 4): Action => ({ type: 'move', x, y });
const wall: Action = { type: 'wall', x: 3, y: 5, o: 'h' };

it('reserves walls and stops at the first blocked action without changing live state', () => {
  const state = newGame(2);
  state.turn = 1;
  const { board, valid } = project(state, 0, [move(7), wall, move(6), move(5), move(6, 3)]);
  expect(valid).toBe(3);
  expect(board.wallsLeft[0]).toBe(9);
  expect(state).toEqual({ ...newGame(2), turn: 1 });
});

it('truncates a crossing wall and its dependent moves after an opponent plays', () => {
  const state = newGame(4, 'Adjacent');
  const plan = [move(7, state.pawns[0].x), wall];
  expect(project(state, 0, plan).valid).toBe(2);
  state.turn = 1;
  expect(play(state, 1, { ...wall, o: 'v' })).toBeNull();
  expect(project(state, 0, plan).valid).toBe(1);
});

it('supports long plans, stops at victory and rechecks jumps', () => {
  const state = newGame(2);
  const cycle = [move(7), move(8)];
  expect(project(state, 0, Array(100).fill(cycle).flat()).valid).toBe(200);
  state.pawns[0].y = 2;
  state.pawns[1].y = 1;
  expect(project(state, 0, [move(0), move(1)]).valid).toBe(1);
  state.pawns[1].x = 3;
  expect(project(state, 0, [move(0)]).valid).toBe(0);
});

it('cannot spend the last wall twice, even with a move in between', () => {
  const state = newGame(2);
  state.wallsLeft[0] = 1;
  const result = project(state, 0, [wall, move(7), { ...wall, x: 0 }]);
  expect(result.valid).toBe(2);
  expect(result.board.wallsLeft[0]).toBe(0);
  expect(state.wallsLeft[0]).toBe(1);
});

it('allows a diagonal jump only while the straight jump is blocked', () => {
  const state = newGame(2);
  state.pawns[1].y = 7;
  const diagonal = move(7, 3);
  expect(project(state, 0, [diagonal]).valid).toBe(0);
  expect(project(state, 0, [{ ...wall, y: 6 }, diagonal]).valid).toBe(2);
});
