import { type GameState, won } from '../shared/rules';

type MatchEnd = 'finished' | 'abandoned';
type MatchResult = 'win' | 'loss' | 'abandoned' | 'n/a';
type Outcome = MatchResult | 'surrender';
type OutcomeReason = 'explicit_leave' | 'confirmed_resign' | 'winner' | 'unfinished';

interface TerminalMatch {
  event: 'match_ended' | 'match_abandoned';
  result: MatchResult;
  outcome: Outcome;
  outcome_reason: OutcomeReason;
}

/** One terminal analytics event per observed match, even when results and destroy run
 * consecutively. Keep the legacy event/result classification for old dashboards. */
export class MatchAnalytics {
  private running = false;
  private explicitSurrender = false;

  get active() { return this.running; }

  begin(active: boolean) {
    this.running = active;
    this.explicitSurrender = false;
  }

  /** Only the confirmed Leave button counts, not opening/dismissing its dialog,
   * a connection failure, a spectator leaving or a shared-device game quitting. */
  confirmLeave(state: GameState, viewer: number | null) {
    if (this.running && viewer !== null && state.winner === null && !state.out[viewer]) {
      this.explicitSurrender = true;
    }
  }

  finish(how: MatchEnd, state: GameState, viewer: number | null, resignRequested = false): TerminalMatch | null {
    if (!this.running) return null;
    this.running = false;
    const winLoss = viewer === null ? 'n/a' : won(state, viewer) ? 'win' : 'loss';
    const result = how === 'abandoned' ? 'abandoned' : winLoss;
    const event = how === 'finished' ? 'match_ended' : 'match_abandoned';
    // A Give up & watch request must also have an authoritative eliminated seat.
    const confirmedResign = resignRequested && viewer !== null && state.out[viewer];
    if (this.explicitSurrender) return { event, result, outcome: 'surrender', outcome_reason: 'explicit_leave' };
    if (confirmedResign) return { event, result, outcome: 'surrender', outcome_reason: 'confirmed_resign' };
    // The winning action may already be authoritative when the screen is destroyed
    // before its animation/results overlay has finished. Don't lose that outcome.
    if (state.winner !== null) return { event, result, outcome: winLoss, outcome_reason: 'winner' };
    return { event, result, outcome: 'abandoned', outcome_reason: 'unfinished' };
  }
}
