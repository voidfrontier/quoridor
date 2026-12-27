import { cloneState, play, type Action, type GameState } from '../../shared/rules';

// A saved queue can execute without making the board interactive while waiting.
export function premoveMode(mine: boolean, planning: boolean, count: number) {
  return {
    interactive: mine || planning,
    execute: mine && !planning && count > 0,
    label: planning
      ? count ? mine ? 'Play' : 'Done Planning' : 'Cancel'
      : mine ? 'Plan' : count ? 'Edit' : 'Plan Next Moves',
  };
}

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
