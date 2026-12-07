// Web Worker for the Champion bot, so its search never blocks animations or input.
import { think } from '../shared/brain';
import type { GameState } from '../shared/rules';

interface Ask { id: number; state: GameState; budgetMs: number }

self.onmessage = (e: MessageEvent<Ask>) => {
  const { id, state, budgetMs } = e.data;
  const r = think(state, { budgetMs });
  (self as unknown as Worker).postMessage({ id, action: r.action });
};
