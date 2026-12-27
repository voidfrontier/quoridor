import { cloneState, play, type Action, type GameState } from '../../shared/rules';

// Each action is a future turn of this seat. Opponents stay where last seen.
export function project(state: GameState, seat: number, actions: readonly Action[]) {
  const board = cloneState(state);
  board.turn = seat;
  let valid = 0;
  for (const action of actions) {
    if (play(board, seat, action)) break;
    board.turn = seat;
    valid++;
  }
  return { board, valid };
}
