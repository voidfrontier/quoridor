// Per-client observed match attempt, not a global room/game identifier.
// Bounded telemetry: one first action, at most 24 progress checkpoints, one
// rematch request, and aggregate friction counts on the existing terminal event.
export type MatchStartReason = 'initial' | 'rematch' | 'rejoin';
export type GameplayAction = 'move' | 'wall';
export type RematchSource = 'results' | 'replay';
const CHECKPOINT_EVERY = 5;
const MAX_CHECKPOINT = 120;
const rejectionReasons = ['illegal_move', 'illegal_wall', 'no_walls_left', 'stale', 'not_your_turn'] as const;
type Rejection = typeof rejectionReasons[number];

interface Attempt {
  id: string;
  reason: MatchStartReason;
  started: number;
  startingPly: number;
  players: number;
  previousId?: string;
  previousOutcome?: string;
  previousRematchRequested?: boolean;
  firstActionMs: number | null;
  moves: number;
  walls: number;
  autoTurns: number;
  invalidMoves: number;
  invalidWalls: number;
  rejections: Record<Rejection, number>;
  lastCheckpoint: number;
  ended: number | null;
  outcome?: string;
  rematchRequested: boolean;
}

export class MatchLifecycle {
  private attempt: Attempt | null = null;

  begin(id: string, now: number, startingPly: number, players: number, reason: MatchStartReason) {
    const previous = this.attempt;
    const rematch = reason === 'rematch' && previous?.ended != null ? previous : undefined;
    this.attempt = {
      id, reason, started: now, startingPly, players,
      previousId: rematch?.id,
      previousOutcome: rematch?.outcome,
      previousRematchRequested: rematch?.rematchRequested,
      firstActionMs: null, moves: 0, walls: 0, autoTurns: 0, invalidMoves: 0, invalidWalls: 0,
      rejections: { illegal_move: 0, illegal_wall: 0, no_walls_left: 0, stale: 0, not_your_turn: 0 },
      lastCheckpoint: Math.floor(startingPly / players / CHECKPOINT_EVERY) * CHECKPOINT_EVERY,
      ended: null, rematchRequested: false,
    };
  }

  get props() {
    const a = this.attempt;
    return a ? {
      match_attempt_id: a.id,
      start_reason: a.reason,
      starting_ply: a.startingPly,
      previous_match_attempt_id: a.previousId,
      previous_outcome: a.previousOutcome,
      previous_rematch_requested: a.previousRematchRequested,
    } : {};
  }

  private get activeAttempt() {
    return this.attempt?.ended === null ? this.attempt : null;
  }

  /** Count only committed gameplay actions, never hover or an unconfirmed wall preview.
   * beforePly belongs to the accepted session event, not to the possibly newer UI state.
   */
  played(beforePly: number, action: GameplayAction, local: boolean, auto: boolean, now: number) {
    const a = this.activeAttempt;
    if (!a) return {};
    const ply = beforePly + 1;
    const elapsed = Math.max(0, Math.round(now - a.started));
    let first: { action_type: GameplayAction; first_action_ms: number; ply: number } | undefined;
    if (local) {
      if (auto) a.autoTurns++;
      else {
        if (action === 'move') a.moves++;
        else a.walls++;
        if (a.firstActionMs === null) {
          a.firstActionMs = elapsed;
          first = { action_type: action, first_action_ms: elapsed, ply };
        }
      }
    }

    const rounds = Math.floor(ply / a.players);
    const checkpoint = Math.floor(rounds / CHECKPOINT_EVERY) * CHECKPOINT_EVERY;
    // Only report a boundary crossed by an observed action. Undoing and replaying the
    // same ply cannot repeat a checkpoint; reconnect state jumps don't invent past ones.
    if (checkpoint > a.lastCheckpoint && checkpoint <= MAX_CHECKPOINT &&
        Math.floor(beforePly / a.players) < checkpoint) {
      a.lastCheckpoint = checkpoint;
      return {
        first,
        progress: { checkpoint_round: checkpoint, completed_rounds: rounds, ply, elapsed_ms: elapsed, ...this.summary },
      };
    }
    return { first };
  }

  invalid(action: GameplayAction) {
    const a = this.activeAttempt;
    if (!a) return;
    if (action === 'move') a.invalidMoves++;
    else a.invalidWalls++;
  }

  rejected(code: string) {
    const a = this.activeAttempt;
    if (!a || !rejectionReasons.includes(code as Rejection)) return;
    a.rejections[code as Rejection]++;
  }

  get summary() {
    const a = this.attempt;
    if (!a) return {};
    const r = a.rejections;
    return {
      first_action_ms: a.firstActionMs,
      accepted_local_moves: a.moves,
      accepted_local_walls: a.walls,
      auto_local_turns: a.autoTurns,
      invalid_moves: a.invalidMoves,
      invalid_walls: a.invalidWalls,
      action_rejections: Object.values(r).reduce((sum, count) => sum + count, 0),
      rejected_illegal_move: r.illegal_move,
      rejected_illegal_wall: r.illegal_wall,
      rejected_no_walls_left: r.no_walls_left,
      rejected_stale: r.stale,
      rejected_not_your_turn: r.not_your_turn,
    };
  }

  finish(outcome: string, now: number) {
    const a = this.activeAttempt;
    if (!a) return;
    a.outcome = outcome;
    a.ended = now;
  }

  /** Once per observed finished attempt, even if the request is retried.
   * Tracks a request, not a successful rematch; the following start has a new id.
   */
  requestRematch(source: RematchSource, now: number) {
    const a = this.attempt;
    if (!a || a.ended === null || a.rematchRequested) return null;
    a.rematchRequested = true;
    return {
      source, previous_outcome: a.outcome,
      ms_since_result: Math.max(0, Math.round(now - a.ended)),
    };
  }
}
