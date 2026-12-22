import { describe, expect, it } from 'vitest';
import { MatchLifecycle } from '../src/client/match-lifecycle';

function attempt(players = 2, startingPly = 0, reason: 'initial' | 'rejoin' = 'initial') {
  const lifecycle = new MatchLifecycle();
  lifecycle.begin('attempt-a', 100, startingPly, players, reason);
  return lifecycle;
}

describe('match lifecycle analytics', () => {
  it('tags one observed attempt and records its first manually accepted local action once', () => {
    const life = attempt();
    expect(life.props).toMatchObject({ match_attempt_id: 'attempt-a', start_reason: 'initial', starting_ply: 0 });
    expect(life.played(0, 'move', false, false, 120).first).toBeUndefined();
    expect(life.played(1, 'move', true, true, 130).first).toBeUndefined();
    expect(life.played(2, 'wall', true, false, 175).first).toEqual({
      action_type: 'wall', first_action_ms: 75, ply: 3,
    });
    expect(life.played(3, 'move', true, false, 220).first).toBeUndefined();
    expect(life.summary).toMatchObject({
      first_action_ms: 75, accepted_local_moves: 1, accepted_local_walls: 1, auto_local_turns: 1,
    });
  });

  it('reports each five-round checkpoint once, even after undo and replay of a ply', () => {
    const life = attempt();
    life.invalid('wall');
    expect(life.played(8, 'wall', false, false, 300).progress).toBeUndefined();
    expect(life.played(9, 'move', true, false, 400).progress).toMatchObject({
      checkpoint_round: 5, completed_rounds: 5, ply: 10, elapsed_ms: 300,
      invalid_walls: 1, accepted_local_moves: 1,
    });
    expect(life.played(9, 'move', true, false, 500).progress).toBeUndefined();
    expect(life.played(19, 'wall', false, false, 600).progress).toMatchObject({ checkpoint_round: 10 });
  });

  it('uses total players for the checkpoint and caps volume even for long games', () => {
    const life = attempt(4);
    const rounds: number[] = [];
    for (let before = 0; before < 540; before++) {
      const result = life.played(before, 'move', false, false, 200 + before);
      if (result.progress) rounds.push(result.progress.checkpoint_round);
    }
    expect(rounds).toHaveLength(24);
    expect(rounds[0]).toBe(5);
    expect(rounds.at(-1)).toBe(120);
  });

  it('does not backfill earlier checkpoints on a rejoin or state jump', () => {
    const life = attempt(2, 17, 'rejoin');
    expect(life.props).toMatchObject({ starting_ply: 17, start_reason: 'rejoin' });
    expect(life.played(17, 'move', false, false, 200).progress).toBeUndefined();
    // A sync jumped past round 10 without observed actions.
    expect(life.played(24, 'wall', true, false, 300)).toMatchObject({
      first: { first_action_ms: 200, action_type: 'wall', ply: 25 },
    });
    expect(life.played(24, 'wall', true, false, 300).progress).toBeUndefined();
    expect(life.played(29, 'wall', false, false, 400).progress).toMatchObject({ checkpoint_round: 15 });
  });

  it('aggregates local invalid inputs and allowlisted session rejections separately', () => {
    const life = attempt();
    life.invalid('move');
    life.invalid('wall');
    life.invalid('wall');
    life.rejected('illegal_move');
    life.rejected('stale');
    life.rejected('not_your_turn');
    life.rejected('unrelated_error');
    expect(life.summary).toMatchObject({
      first_action_ms: null, invalid_moves: 1, invalid_walls: 2,
      action_rejections: 3, rejected_illegal_move: 1, rejected_illegal_wall: 0,
      rejected_no_walls_left: 0, rejected_stale: 1, rejected_not_your_turn: 1,
    });
  });

  it('freezes summaries at completion and ignores unobserved or late actions', () => {
    const life = new MatchLifecycle();
    expect(life.props).toEqual({});
    expect(life.played(0, 'move', true, false, 100)).toEqual({});
    expect(life.requestRematch('results', 100)).toBeNull();
    life.begin('attempt-a', 100, 0, 2, 'initial');
    expect(life.requestRematch('results', 110)).toBeNull();
    life.played(0, 'move', true, false, 120);
    life.finish('win', 200);
    const summary = life.summary;
    life.played(1, 'wall', true, false, 300);
    life.invalid('wall');
    life.rejected('stale');
    life.finish('loss', 400);
    expect(life.summary).toEqual(summary);
    expect(life.requestRematch('results', 500)).toEqual({
      source: 'results', previous_outcome: 'win', ms_since_result: 300,
    });
  });

  it('counts at most one rematch request and links the next attempt to its previous outcome', () => {
    const life = attempt();
    life.finish('surrender', 200);
    expect(life.requestRematch('replay', 250)).toMatchObject({ source: 'replay', previous_outcome: 'surrender' });
    expect(life.requestRematch('results', 300)).toBeNull();
    life.begin('attempt-b', 400, 0, 2, 'rematch');
    expect(life.props).toMatchObject({
      match_attempt_id: 'attempt-b', start_reason: 'rematch', previous_match_attempt_id: 'attempt-a',
      previous_outcome: 'surrender', previous_rematch_requested: true,
    });
    expect(life.summary).toMatchObject({ first_action_ms: null, accepted_local_moves: 0, invalid_moves: 0, action_rejections: 0 });
    expect(life.played(0, 'move', true, false, 420).first?.first_action_ms).toBe(20);
  });

  it('distinguishes a successful rematch without a locally observed request and permits a new request', () => {
    const life = attempt();
    life.finish('loss', 200);
    life.begin('attempt-b', 300, 0, 2, 'rematch');
    expect(life.props).toMatchObject({ previous_match_attempt_id: 'attempt-a', previous_rematch_requested: false });
    life.finish('win', 400);
    expect(life.requestRematch('results', 500)?.previous_outcome).toBe('win');
  });
});
