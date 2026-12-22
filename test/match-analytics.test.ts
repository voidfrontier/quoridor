import { describe, expect, it } from 'vitest';
import { MatchAnalytics } from '../src/client/match-analytics';
import { newGame } from '../src/shared/rules';

function activeMatch() {
  const analytics = new MatchAnalytics();
  analytics.begin(true);
  return analytics;
}

describe('match analytics outcome', () => {
  it('preserves win and loss on finished matches, including team wins', () => {
    const game = newGame(2);
    game.winner = 0;
    expect(activeMatch().finish('finished', game, 0)).toEqual({
      event: 'match_ended', result: 'win', outcome: 'win', outcome_reason: 'winner',
    });
    expect(activeMatch().finish('finished', game, 1)).toEqual({
      event: 'match_ended', result: 'loss', outcome: 'loss', outcome_reason: 'winner',
    });
    const teamGame = newGame(4, 'Parallel');
    teamGame.winner = 0;
    expect(activeMatch().finish('finished', teamGame, 1)?.outcome).toBe('win');
    expect(activeMatch().finish('finished', teamGame, 2)?.outcome).toBe('loss');
  });

  it('classifies a confirmed Leave during a personal match as surrender, preserving legacy abandon', () => {
    const game = newGame(2);
    const analytics = activeMatch();
    analytics.confirmLeave(game, 0);
    expect(analytics.finish('abandoned', game, 0)).toEqual({
      event: 'match_abandoned', result: 'abandoned', outcome: 'surrender', outcome_reason: 'explicit_leave',
    });
    expect(analytics.finish('abandoned', game, 0)).toBeNull();
  });

  it('does not infer a surrender from destroying an unfinished game or leaving as a shared-device player', () => {
    const game = newGame(2);
    expect(activeMatch().finish('abandoned', game, 0)).toEqual({
      event: 'match_abandoned', result: 'abandoned', outcome: 'abandoned', outcome_reason: 'unfinished',
    });
    const shared = activeMatch();
    shared.confirmLeave(game, null);
    expect(shared.finish('abandoned', game, null)?.outcome).toBe('abandoned');
    game.out[0] = true;
    const eliminated = activeMatch();
    eliminated.confirmLeave(game, 0);
    expect(eliminated.finish('abandoned', game, 0)?.outcome).toBe('abandoned');
  });

  it('distinguishes an acknowledged Give up & watch from an unconfirmed request', () => {
    const game = newGame(4);
    game.winner = 1;
    expect(activeMatch().finish('finished', game, 0, true)?.outcome).toBe('loss');
    game.out[0] = true;
    expect(activeMatch().finish('finished', game, 0, true)).toEqual({
      event: 'match_ended', result: 'loss', outcome: 'surrender', outcome_reason: 'confirmed_resign',
    });
    expect(activeMatch().finish('abandoned', game, 0, true)?.outcome).toBe('surrender');
  });

  it('retains the decided result if the screen exits before the results animation completes', () => {
    const game = newGame(2);
    game.winner = 0;
    const analytics = activeMatch();
    analytics.confirmLeave(game, 0);
    expect(analytics.finish('abandoned', game, 0)).toEqual({
      event: 'match_abandoned', result: 'abandoned', outcome: 'win', outcome_reason: 'winner',
    });
  });

  it('never emits a second terminal result and resets explicit surrender on a rematch', () => {
    const analytics = activeMatch();
    const game = newGame(2);
    analytics.confirmLeave(game, 0);
    expect(analytics.finish('abandoned', game, 0)?.outcome).toBe('surrender');
    expect(analytics.active).toBe(false);
    expect(analytics.finish('finished', game, 0)).toBeNull();
    analytics.begin(true);
    game.winner = 1;
    expect(analytics.finish('finished', game, 0)?.outcome).toBe('loss');
    expect(analytics.finish('abandoned', game, 0)).toBeNull();
  });

  it('reports n/a without an individual viewer, and no event for an inactive match', () => {
    const game = newGame(2);
    game.winner = 1;
    expect(activeMatch().finish('finished', game, null)).toEqual({
      event: 'match_ended', result: 'n/a', outcome: 'n/a', outcome_reason: 'winner',
    });
    const inactive = new MatchAnalytics();
    inactive.begin(false);
    expect(inactive.finish('abandoned', game, null)).toBeNull();
  });
});
