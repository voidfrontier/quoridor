// Quoridor bots: easy / medium / hard. Pure functions over GameState so they
// run the same in the browser (solo, hotseat helpers) and on the server
// (filling empty seats, taking over for disconnected players, timeouts).
//
// 'champion' is the level above hard. Its real brain is shared/brain.ts, which runs in a
// Web Worker in the browser only (see client/champion.ts). It is never used online.

import {
  type Action, type GameState, type Pos, type Wall, WSIZE,
  applyAction, canPlaceWall, cloneState, distanceToGoal, goalOf, pawnMoves,
  shortestPath, team,
} from './rules';

export type BotLevel = 'easy' | 'medium' | 'hard' | 'champion';

/** Levels a room on the server may seat (the champion thinks too hard for Workers CPU limits). */
export const ONLINE_BOT_LEVELS: readonly BotLevel[] = ['easy', 'medium', 'hard'];

type Rng = () => number;

/** Best pawn step along the shortest path (the "auto move" on timeouts). */
export function bestPawnMove(s: GameState, seat: number): Action {
  const goal = goalOf(s.n, seat, s.formation);
  let best: Pos | null = null;
  let bestD = Infinity;
  for (const m of pawnMoves(s, seat)) {
    const d = distanceToGoal(s.h, s.v, m.x, m.y, goal);
    if (d >= 0 && d < bestD) { bestD = d; best = m; }
  }
  // pawnMoves is never empty in practice (a pawn always has a reachable cell),
  // but fall back to staying legal by picking any move.
  const m = best ?? pawnMoves(s, seat)[0];
  return { type: 'move', x: m.x, y: m.y };
}

/** Walls that cut an edge on someone's shortest path, plus walls around their pawn. */
export function candidateWalls(s: GameState, seat: number, targets: number[]): Wall[] {
  if (s.wallsLeft[seat] <= 0) return [];
  const seen = new Set<string>();
  const out: Wall[] = [];
  const add = (x: number, y: number, o: 'h' | 'v') => {
    if (x < 0 || y < 0 || x >= WSIZE || y >= WSIZE) return;
    const k = `${x},${y},${o}`;
    if (seen.has(k)) return;
    seen.add(k);
    const w: Wall = { x, y, o };
    if (canPlaceWall(s, seat, w)) out.push(w);
  };
  for (const t of targets) {
    const p = s.pawns[t];
    const path = shortestPath(s.h, s.v, p.x, p.y, goalOf(s.n, t, s.formation));
    if (!path) continue;
    // Walls blocking the first few steps matter most.
    for (let i = 0; i < Math.min(path.length - 1, 5); i++) {
      const a = path[i], b = path[i + 1];
      if (a.x === b.x) {
        const y = Math.min(a.y, b.y);
        add(a.x, y, 'h'); add(a.x - 1, y, 'h');
      } else {
        const x = Math.min(a.x, b.x);
        add(x, a.y, 'v'); add(x, a.y - 1, 'v');
      }
    }
    for (let dx = -1; dx <= 0; dx++) for (let dy = -1; dy <= 0; dy++) {
      add(p.x + dx, p.y + dy, 'h'); add(p.x + dx, p.y + dy, 'v');
    }
  }
  return out;
}

function activeOpponents(s: GameState, seat: number): number[] {
  const r: number[] = [];
  for (let i = 0; i < s.n; i++) if (i !== seat && !s.out[i]) r.push(i);
  return r;
}

export const EVAL = { wallWeight: 4 };

/** Without walls, keep the shortest safe routes. Let deeper searches break ties. */
export function raceMoves(s: GameState): Pos[] {
  const seat = s.turn;
  const goal = goalOf(s.n, seat, s.formation);
  const opponents = activeOpponents(s, seat).filter(o =>
    !s.formation || team(s.formation, o) !== team(s.formation, seat));
  const next = cloneState(s);
  const ranked = pawnMoves(s, seat).map(move => {
    const distance = distanceToGoal(s.h, s.v, move.x, move.y, goal);
    next.pawns[seat] = move;
    // Recompute legal replies with the pawn in place, including diagonal jumps.
    let reply = Infinity;
    for (const o of opponents) {
      for (const p of pawnMoves(next, o)) {
        const d = distanceToGoal(s.h, s.v, p.x, p.y, goalOf(s.n, o, s.formation));
        if (d >= 0) reply = Math.min(reply, d);
      }
    }
    const priority = distance === 0 ? 0 : reply === 0 ? 2 : 1;
    return { move, priority, distance: distance < 0 ? Infinity : distance, reply };
  });
  const compare = (a: typeof ranked[number], b: typeof ranked[number]) =>
    a.priority - b.priority || a.distance - b.distance || b.reply - a.reply;
  ranked.sort(compare);
  return ranked.filter(r => !compare(r, ranked[0])).map(r => r.move);
}

/** Static evaluation from `seat`'s point of view. Larger is better. */
export function evaluate(s: GameState, seat: number): number {
  if (s.winner !== null) return s.winner === seat ? 10000 - s.ply : -10000 + s.ply;
  const myP = s.pawns[seat];
  const myD = distanceToGoal(s.h, s.v, myP.x, myP.y, goalOf(s.n, seat, s.formation));
  let oppBest = Infinity;
  let oppWalls = 0;
  for (const o of activeOpponents(s, seat)) {
    const p = s.pawns[o];
    const d = distanceToGoal(s.h, s.v, p.x, p.y, goalOf(s.n, o, s.formation));
    if (d < oppBest) { oppBest = d; oppWalls = s.wallsLeft[o]; }
  }
  if (oppBest === Infinity) oppBest = 20;
  // Being on the move is worth about half a step.
  const tempo = s.turn === seat ? 0.5 : -0.5;
  const wallsDiff = (s.wallsLeft[seat] - oppWalls) * EVAL.wallWeight;
  return (oppBest - myD) * 10 + tempo * 10 + wallsDiff;
}

function legalActions(s: GameState, seat: number, withWalls: boolean): Action[] {
  const acts: Action[] = pawnMoves(s, seat).map((m) => ({ type: 'move', x: m.x, y: m.y }));
  if (withWalls) {
    for (const w of candidateWalls(s, seat, activeOpponents(s, seat))) acts.push({ type: 'wall', ...w });
  }
  return acts;
}

function after(s: GameState, seat: number, a: Action): GameState {
  const c = cloneState(s);
  applyAction(c, seat, a);
  return c;
}

/** 2-player alpha-beta search. */
function alphaBeta(s: GameState, me: number, depth: number, alpha: number, beta: number): number {
  if (depth === 0 || s.winner !== null) return evaluate(s, me);
  const seat = s.turn;
  const acts = legalActions(s, seat, true);
  if (seat === me) {
    let v = -Infinity;
    for (const a of acts) {
      v = Math.max(v, alphaBeta(after(s, seat, a), me, depth - 1, alpha, beta));
      alpha = Math.max(alpha, v);
      if (alpha >= beta) break;
    }
    return v;
  }
  let v = Infinity;
  for (const a of acts) {
    v = Math.min(v, alphaBeta(after(s, seat, a), me, depth - 1, alpha, beta));
    beta = Math.min(beta, v);
    if (alpha >= beta) break;
  }
  return v;
}

function pick<T>(arr: T[], rng: Rng): T {
  return arr[Math.floor(rng() * arr.length)];
}

/** Choose an action for the current seat. */
export function chooseAction(s: GameState, level: BotLevel, rng: Rng = Math.random): Action {
  const seat = s.turn;
  const race = s.wallsLeft[seat] === 0 ? raceMoves(s) : null;
  const opps = activeOpponents(s, seat);
  const canBlock = opps.some(o => s.wallsLeft[o] > 0);
  if (race && ((!canBlock && race.length === 1) || level === 'easy' || level === 'medium')) {
    return { type: 'move', ...race[0] };
  }

  // Always take an immediate win.
  for (const m of pawnMoves(s, seat)) {
    if (distanceToGoal(s.h, s.v, m.x, m.y, goalOf(s.n, seat, s.formation)) === 0) {
      return { type: 'move', x: m.x, y: m.y };
    }
  }

  if (level === 'easy') {
    const r = rng();
    if (r < 0.2 && s.wallsLeft[seat] > 0) {
      const walls = candidateWalls(s, seat, opps);
      if (walls.length) return { type: 'wall', ...pick(walls, rng) };
    }
    if (r < 0.35) {
      const moves = pawnMoves(s, seat);
      return { type: 'move', ...pick(moves, rng) };
    }
    return bestPawnMove(s, seat);
  }

  if (level === 'medium') {
    // Greedy one-ply with a little noise so it isn't perfectly predictable.
    const acts = legalActions(s, seat, true);
    let best: Action = bestPawnMove(s, seat);
    let bestV = -Infinity;
    for (const a of acts) {
      const v = evaluate(after(s, seat, a), seat) + rng() * 4 - (a.type === 'wall' ? 2 : 0);
      if (v > bestV) { bestV = v; best = a; }
    }
    return best;
  }

  // hard (and the champion's synchronous stand-in)
  // When walls can still change the route, search detours too and prefer
  // progress on tied scores. A full pawn step is worth ten points.
  const acts: Action[] = race && !canBlock ? race.map(m => ({ type: 'move', ...m })) : legalActions(s, seat, true);
  const progress = (a: Action) => race?.some(m => m.x === a.x && m.y === a.y) ? 1 : 0;
  if (s.n === 2) {
    // Order: pawn moves first (cheap and usually good) for better pruning.
    let best: Action = bestPawnMove(s, seat);
    let bestV = -Infinity;
    let alpha = -Infinity;
    const depth = 3;
    for (const a of acts) {
      const s1 = after(s, seat, a);
      // Break search ties toward immediate progress so the bot never dithers.
      const v = alphaBeta(s1, seat, depth - 1, alpha, Infinity)
        + evaluate(s1, seat) * 0.02 + progress(a) + rng() * 0.01;
      if (v > bestV) { bestV = v; best = a; }
      alpha = Math.max(alpha, bestV - 5);
    }
    return best;
  }
  // 4 players: one-ply plus a look at the most dangerous opponent's best reply.
  let best: Action = bestPawnMove(s, seat);
  let bestV = -Infinity;
  for (const a of acts) {
    const s1 = after(s, seat, a);
    let v = evaluate(s1, seat);
    if (s1.winner === null) {
      const nx = s1.turn;
      const reply = chooseAction(s1, 'medium', () => 0.5);
      v = Math.min(v, evaluate(after(s1, nx, reply), seat));
    }
    v += progress(a) + rng() * 0.01;
    if (v > bestV) { bestV = v; best = a; }
  }
  return best;
}
