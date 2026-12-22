// The Champion bot's moves, worked out off the main thread.
//
// The search has a hard time budget per move, so a phone works for at most that long once
// per champion turn and then idles (it does not heat up the way an endless search would).
// If Web Workers are unavailable it falls back to a shorter search on the main thread.

import { think } from '../shared/brain';
import type { Action, GameState } from '../shared/rules';

/** Think time per move. The game's normal "bot is thinking" pause hides most of it. */
export const CHAMPION_BUDGET_MS = 600;

let worker: Worker | null | undefined;
let seq = 0;
export interface ChampionTiming {
  durationMs: number;
  execution: 'worker' | 'main_thread_fallback';
}
type OnTiming = (timing: ChampionTiming) => void;
const waiting = new Map<number, {
  state: GameState; done: (a: Action) => void; started?: number; onTiming?: OnTiming;
}>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./champion.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; action: Action }>) => {
      const w = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (w?.started !== undefined) w.onTiming?.({
        durationMs: performance.now() - w.started, execution: 'worker',
      });
      w?.done(e.data.action);
    };
    worker.onerror = () => {
      // The worker died: finish whatever was waiting here and stop using it.
      worker?.terminate();
      worker = null;
      for (const [id, w] of waiting) { waiting.delete(id); w.done(fallback(w.state, w.onTiming)); }
    };
  } catch {
    worker = null;
  }
  return worker;
}

function fallback(s: GameState, onTiming?: OnTiming): Action {
  const started = onTiming ? performance.now() : undefined;
  const a = think(s, { budgetMs: 250 }).action;
  if (started !== undefined) onTiming?.({
    durationMs: performance.now() - started, execution: 'main_thread_fallback',
  });
  return a;
}

/** The Champion's move for whoever is on turn in `s`. Optional timing is
 * delivered when the response arrives, before the session's "thinking" pause.
 * Worker timing includes dispatch/queue/startup; fallback measures compute only.
 */
export function championMove(s: GameState, onTiming?: OnTiming): Promise<Action> {
  const started = onTiming ? performance.now() : undefined;
  const w = getWorker();
  if (!w) return Promise.resolve(fallback(s, onTiming));
  const id = ++seq;
  return new Promise((done) => {
    waiting.set(id, { state: s, done, started, onTiming });
    w.postMessage({ id, state: s, budgetMs: CHAMPION_BUDGET_MS });
  });
}
