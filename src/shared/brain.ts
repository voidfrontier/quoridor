// The Champion bot: a real search engine, far stronger than the 'hard' bot.
//
// It works on its own compact board (typed arrays, make/unmake, no allocation in the hot
// path) and searches with iterative deepening alpha-beta under a time budget, so its cost
// on a phone is capped no matter how complex the position gets.
//
// 2 players: plain minimax. 4 players: "best reply search" — on the opponents' layer only
// the single most damaging reply from any one opponent is played, which keeps the tree
// small and works well for multi-player games.
//
// Runs in a Web Worker in the browser (see client/botworker.ts); it is never run on the
// server, where Workers CPU limits would not allow it.

import { type Action, type GameState, type Goal, goalOf } from './rules';
import { raceMoves } from './bot';

const S = 9;
const W = 8;
const CELLS = S * S;
// Edge bits on a cell: which neighbour steps are blocked by a wall.
const UP = 1, RIGHT = 2, DOWN = 4, LEFT = 8;
const WIN = 100_000;
const RANK2 = [0.7, 0.3];

const GOAL_CODE: Record<Goal, number> = { top: 0, right: 1, bottom: 2, left: 3 };

/** Move codes: 0..80 pawn to cell, 128 + o*64 + anchor for a wall (o 0 = h, 1 = v). */
const WALL = 128;

/** Static evaluation knobs (score unit: 10 = one step in the race). */
export interface BrainTuning {
  /** Value of the k-th wall still in hand (index 0 = first wall). */
  wallValue: number[];
  /** Best-reply cap: how many moves to look at per node below the root. */
  width: number;
  /** 4 players: weight of the race against the 1st, 2nd and 3rd closest opponent. */
  rank3: number[];
  /** 4 players: extra weight on opponents who would finish before the bot, near the end. */
  urgency: number;
}

export const DEFAULT_TUNING: BrainTuning = {
  // Tuned in self-play against the 'hard' bot: the last walls in hand are worth a lot, so the
  // Champion never runs dry while the opponent still has walls to trap it with.
  wallValue: [35, 25, 18, 14, 12, 11, 10, 10, 10, 10],
  width: 14,
  rank3: [0.6, 0.25, 0.15],
  urgency: 4,
};

export interface ThinkOptions {
  /** Wall-clock budget in ms (default 700). */
  budgetMs?: number;
  /** Stop after this depth even with time left (default 12). */
  maxDepth?: number;
  now?: () => number;
  rng?: () => number;
  tuning?: BrainTuning;
}

export interface ThinkResult {
  action: Action;
  /** Deepest fully searched depth. */
  depth: number;
  /** Score of the chosen move from the bot's view (10 = one step ahead). */
  score: number;
  nodes: number;
}

class Board {
  n = 2;
  active = 2;
  pawn = new Int16Array(4);
  out = new Uint8Array(4);
  walls = new Int8Array(4);
  goal = new Uint8Array(4);
  h = new Uint8Array(W * W);
  v = new Uint8Array(W * W);
  blk = new Uint8Array(CELLS);
  turn = 0;

  static from(s: GameState): Board {
    const b = new Board();
    b.n = s.n;
    for (let i = 0; i < s.n; i++) {
      b.pawn[i] = s.pawns[i].y * S + s.pawns[i].x;
      b.out[i] = s.out[i] ? 1 : 0;
      b.walls[i] = s.wallsLeft[i];
      b.goal[i] = GOAL_CODE[goalOf(s.n, i, s.formation)];
    }
    b.active = s.out.filter((o) => !o).length;
    for (let k = 0; k < W * W; k++) {
      if (s.h[k]) b.toggleWall(0, k);
      if (s.v[k]) b.toggleWall(1, k);
    }
    b.turn = s.turn;
    return b;
  }

  /** Sets or clears a wall (walls never overlap, so each edge belongs to at most one wall). */
  toggleWall(o: number, k: number) {
    const x = k % W, y = (k / W) | 0;
    const a = y * S + x;
    if (o === 0) {
      this.h[k] ^= 1;
      this.blk[a] ^= DOWN; this.blk[a + 1] ^= DOWN;
      this.blk[a + S] ^= UP; this.blk[a + S + 1] ^= UP;
    } else {
      this.v[k] ^= 1;
      this.blk[a] ^= RIGHT; this.blk[a + S] ^= RIGHT;
      this.blk[a + 1] ^= LEFT; this.blk[a + S + 1] ^= LEFT;
    }
  }

  fits(o: number, k: number): boolean {
    if (this.h[k] || this.v[k]) return false;
    const x = k % W, y = (k / W) | 0;
    if (o === 0) return !(x > 0 && this.h[k - 1]) && !(x < W - 1 && this.h[k + 1]);
    return !(y > 0 && this.v[k - W]) && !(y < W - 1 && this.v[k + W]);
  }

  nextSeat(seat: number): number {
    for (let d = 1; d <= this.n; d++) {
      const c = (seat + d) % this.n;
      if (!this.out[c]) return c;
    }
    return seat;
  }

  occupied(c: number): boolean {
    for (let i = 0; i < this.n; i++) if (!this.out[i] && this.pawn[i] === c) return true;
    return false;
  }
}

const isGoalCell = (g: number, c: number) =>
  g === 0 ? c < S : g === 2 ? c >= CELLS - S : g === 3 ? c % S === 0 : c % S === S - 1;

// Shared BFS scratch.
const queue = new Int16Array(CELLS);
const seen = new Uint32Array(CELLS);
const prev = new Int16Array(CELLS);
const depthOf = new Int8Array(CELLS);
let stamp = 1;
const STEP = [-S, 1, S, -1];
const BIT = [UP, RIGHT, DOWN, LEFT];

/** Steps from `seat`'s pawn to its goal side (pawns ignored), -1 if cut off. */
function dist(b: Board, seat: number): number {
  return bfs(b, b.pawn[seat], b.goal[seat]);
}

function bfs(b: Board, start: number, g: number): number {
  if (isGoalCell(g, start)) return 0;
  const st = ++stamp;
  let head = 0, tail = 0;
  queue[tail++] = start;
  seen[start] = st;
  depthOf[start] = 0;
  prev[start] = -1;
  const blk = b.blk;
  while (head < tail) {
    const c = queue[head++];
    const bl = blk[c];
    const x = c % S;
    for (let d = 0; d < 4; d++) {
      if (bl & BIT[d]) continue;
      if (d === 0 && c < S) continue;
      if (d === 2 && c >= CELLS - S) continue;
      if (d === 1 && x === S - 1) continue;
      if (d === 3 && x === 0) continue;
      const nc = c + STEP[d];
      if (seen[nc] === st) continue;
      seen[nc] = st;
      prev[nc] = c;
      depthOf[nc] = depthOf[c] + 1;
      if (isGoalCell(g, nc)) { lastEnd = nc; return depthOf[nc]; }
      queue[tail++] = nc;
    }
  }
  lastEnd = -1;
  return -1;
}
let lastEnd = -1;

// Wall anchors that block a step, by direction from cell (x, y).
function addBlockers(out: Set<number>, c: number, nc: number) {
  const x = c % S, y = (c / S) | 0;
  const push = (o: number, ax: number, ay: number) => {
    if (ax >= 0 && ay >= 0 && ax < W && ay < W) out.add(WALL + o * 64 + ay * W + ax);
  };
  const d = nc - c;
  if (d === S) { push(0, x, y); push(0, x - 1, y); }
  else if (d === -S) { push(0, x, y - 1); push(0, x - 1, y - 1); }
  else if (d === 1) { push(1, x, y); push(1, x, y - 1); }
  else { push(1, x - 1, y); push(1, x - 1, y - 1); }
}

/** Every wall slot that cuts an edge on `seat`'s current shortest path. */
function pathBlockers(b: Board, seat: number, out: Set<number>) {
  if (dist(b, seat) <= 0) return;
  let c = lastEnd;
  while (prev[c] !== -1) { addBlockers(out, prev[c], c); c = prev[c]; }
}

/** Legal pawn destinations (same jump rules as rules.ts). */
function pawnMoves(b: Board, seat: number, out: number[]) {
  const c = b.pawn[seat];
  const bl = b.blk;
  const can = (cell: number, d: number) => {
    if (bl[cell] & BIT[d]) return false;
    const x = cell % S;
    if (d === 0) return cell >= S;
    if (d === 2) return cell < CELLS - S;
    if (d === 1) return x < S - 1;
    return x > 0;
  };
  for (let d = 0; d < 4; d++) {
    if (!can(c, d)) continue;
    const nc = c + STEP[d];
    if (!b.occupied(nc)) { if (!out.includes(nc)) out.push(nc); continue; }
    if (can(nc, d) && !b.occupied(nc + STEP[d])) { if (!out.includes(nc + STEP[d])) out.push(nc + STEP[d]); continue; }
    for (const p of d % 2 === 0 ? [1, 3] : [0, 2]) {
      if (!can(nc, p)) continue;
      const dc = nc + STEP[p];
      if (dc === c || b.occupied(dc)) continue;
      if (!out.includes(dc)) out.push(dc);
    }
  }
}

interface Undo { seat: number; code: number; from: number; turn: number }

class Engine {
  me: number;
  nodes = 0;
  deadline: number;
  stopped = false;
  private dists = new Int16Array(4);
  private ts = new Float64Array(3);

  constructor(public b: Board, private t: BrainTuning, readonly now: () => number, budget: number) {
    this.me = b.turn;
    this.deadline = now() + budget;
  }

  make(seat: number, code: number, nextTurn: number): Undo {
    const u: Undo = { seat, code, from: this.b.pawn[seat], turn: this.b.turn };
    if (code < WALL) this.b.pawn[seat] = code;
    else { this.b.toggleWall((code - WALL) >> 6, (code - WALL) & 63); this.b.walls[seat]--; }
    this.b.turn = nextTurn;
    return u;
  }

  unmake(u: Undo) {
    if (u.code < WALL) this.b.pawn[u.seat] = u.from;
    else { this.b.toggleWall((u.code - WALL) >> 6, (u.code - WALL) & 63); this.b.walls[u.seat]++; }
    this.b.turn = u.turn;
  }

  /** Score from the bot's view; NaN when some pawn is cut off (illegal wall). */
  evaluate(ply: number): number {
    const b = this.b, me = this.me;
    for (let i = 0; i < b.n; i++) {
      if (b.out[i]) continue;
      const d = dist(b, i);
      if (d < 0) return NaN;
      if (d === 0) return i === me ? WIN - ply : -WIN + ply;
      this.dists[i] = d;
    }
    // Plies until each player could finish, in real turn order from whoever moves now.
    const m = b.active;
    let off = 0, seat = b.turn;
    let myT = 0, bestT = Infinity, bestSeat = -1, oppWalls = 0, no = 0;
    const ts = this.ts;
    for (let k = 0; k < m; k++) {
      const t = (this.dists[seat] - 1) * m + off;
      if (seat === me) myT = t;
      else {
        oppWalls += b.walls[seat];
        ts[no++] = t;
        if (t < bestT) { bestT = t; bestSeat = seat; }
      }
      off++;
      seat = b.nextSeat(seat);
    }
    let score: number;
    if (no <= 1) score = ((bestT - myT) * 10) / m;
    else {
      // Several opponents: the leader matters most, but slowing the others is worth
      // something too (otherwise walling one of three racers looks pointless).
      ts.subarray(0, no).sort();
      const wts = no === 2 ? RANK2 : this.t.rank3;
      score = 0;
      for (let k = 0; k < no; k++) score += (wts[k] * (ts[k] - myT) * 10) / m;
      // Someone about to finish ahead of the bot is an emergency, not just a few points.
      for (let k = 0; k < no; k++) {
        if (ts[k] >= myT) break;
        score -= (((myT - ts[k]) * 10) / m) * (this.t.urgency / (1 + ts[k] / m));
      }
    }
    const wv = this.t.wallValue;
    for (let k = 0; k < b.walls[me]; k++) score += wv[k] ?? 1;
    const leadWalls = bestSeat >= 0 ? b.walls[bestSeat] : 0;
    for (let k = 0; k < leadWalls; k++) score -= wv[k] ?? 1;
    if (b.n === 2) {
      // A pure race with no walls left on the other side is decided already.
      if (oppWalls === 0 && myT < bestT) score += 2000;
      if (b.walls[me] === 0 && bestT < myT) score -= 2000;
    }
    return score;
  }

  /**
   * Moves for one node with their static scores, best first for whoever chooses.
   * max: the bot moves. min: every active opponent's moves (best reply search).
   */
  gen(max: boolean, ply: number, cap: number): Array<{ seat: number; code: number; v: number }> {
    const b = this.b, me = this.me;
    const res: Array<{ seat: number; code: number; v: number }> = [];
    const movers: number[] = [];
    if (max) movers.push(me);
    else for (let i = 0; i < b.n; i++) if (i !== me && !b.out[i]) movers.push(i);
    const nextAfter = (seat: number) => (b.n === 2 ? b.nextSeat(seat) : max ? b.nextSeat(me) : me);
    const cells: number[] = [];
    for (const seat of movers) {
      cells.length = 0;
      pawnMoves(b, seat, cells);
      for (const c of cells) {
        const u = this.make(seat, c, nextAfter(seat));
        const v = this.evaluate(ply + 1);
        this.unmake(u);
        this.nodes++;
        if (!Number.isNaN(v)) res.push({ seat, code: c, v });
      }
      if (b.walls[seat] <= 0) continue;
      const slots = new Set<number>();
      if (max) { for (let i = 0; i < b.n; i++) if (i !== me && !b.out[i]) pathBlockers(b, i, slots); }
      else pathBlockers(b, me, slots);
      for (const code of slots) {
        const o = (code - WALL) >> 6, k = (code - WALL) & 63;
        if (!b.fits(o, k)) continue;
        const u = this.make(seat, code, nextAfter(seat));
        const v = this.evaluate(ply + 1);
        this.unmake(u);
        this.nodes++;
        if (!Number.isNaN(v)) res.push({ seat, code, v });
      }
    }
    res.sort(max ? (a, c) => c.v - a.v : (a, c) => a.v - c.v);
    if (res.length > cap) {
      // Keep every pawn move of the mover(s) near the top plus the best walls.
      const keep = res.slice(0, cap);
      for (const r of res.slice(cap)) if (r.code < WALL && keep.filter((x) => x.code < WALL).length < 3) keep.push(r);
      return keep;
    }
    return res;
  }

  search(depth: number, alpha: number, beta: number, max: boolean, ply: number): number {
    if ((++this.nodes & 255) === 0 && this.now() > this.deadline) this.stopped = true;
    if (this.stopped) return 0;
    const moves = this.gen(max, ply, this.t.width);
    if (!moves.length) return this.evaluate(ply);
    if (depth <= 1 || Math.abs(moves[0].v) >= WIN - 1000) return moves[0].v;
    const b = this.b;
    let best = max ? -Infinity : Infinity;
    for (const mv of moves) {
      const next = b.n === 2 ? b.nextSeat(mv.seat) : max ? b.nextSeat(this.me) : this.me;
      const u = this.make(mv.seat, mv.code, next);
      const won = mv.code < WALL && isGoalCell(b.goal[mv.seat], mv.code);
      const v = won ? mv.v : this.search(depth - 1, alpha, beta, !max, ply + 1);
      this.unmake(u);
      if (this.stopped) return 0;
      if (max) { if (v > best) best = v; if (best > alpha) alpha = best; }
      else { if (v < best) best = v; if (best < beta) beta = best; }
      if (alpha >= beta) break;
    }
    return best;
  }
}

/**
 * 4 players. A paranoid tree (everyone against the bot) makes it timid, so instead each
 * root move is followed by a few rounds in which every player, the bot too, plays its own
 * greedy best (walls on whoever leads, steps toward its goal). Opponents who gang up on
 * the leader, or race, both come out of that naturally. More rounds while time lasts.
 */
function think4(e: Engine, root: Array<{ seat: number; code: number; v: number }>, maxRounds: number, rng: () => number): ThinkResult {
  const b = e.b, me = e.me;
  let bestCode = root[0].code, bestScore = root[0].v, done = 1;
  const cands = root.slice(0, 16);
  for (let rounds = 1; rounds <= maxRounds; rounds++) {
    let iterBest = -Infinity, iterCode = -1;
    for (const mv of cands) {
      const stack: Undo[] = [e.make(me, mv.code, b.nextSeat(me))];
      let v = mv.v;
      // Every player in turn order, `rounds` times round the table (ending before the bot's turn).
      for (let step = 0; step < rounds * b.active - 1 && Math.abs(v) < WIN - 1000; step++) {
        const seat = b.turn;
        e.me = seat;
        const reply = e.gen(true, 1, 999)[0];
        e.me = me;
        if (!reply) break;
        stack.push(e.make(seat, reply.code, b.nextSeat(seat)));
        // Judge the line by its worst moment: a rival who nearly wins on the way counts.
        v = Math.min(v, e.evaluate(1));
        if (e.stopped || e.now() > e.deadline) { e.stopped = true; break; }
      }
      while (stack.length) e.unmake(stack.pop()!);
      if (e.stopped) break;
      // Blend in the immediate score a little: a good move now beats a guessed future.
      v = v * 0.8 + mv.v * 0.2 + rng() * 0.2;
      if (v > iterBest) { iterBest = v; iterCode = mv.code; }
    }
    if (e.stopped) break;
    bestCode = iterCode; bestScore = iterBest; done = rounds;
  }
  e.me = me;
  return { action: toAction(bestCode), depth: done, score: bestScore, nodes: e.nodes };
}

function toAction(code: number): Action {
  if (code < WALL) return { type: 'move', x: code % S, y: (code / S) | 0 };
  const o = (code - WALL) >> 6, k = (code - WALL) & 63;
  return { type: 'wall', x: k % W, y: (k / W) | 0, o: o === 0 ? 'h' : 'v' };
}

/** Pick the Champion bot's move for whoever is on turn. */
export function think(s: GameState, opts: ThinkOptions = {}): ThinkResult {
  const now = opts.now ?? (() => Date.now());
  const rng = opts.rng ?? Math.random;
  const t = opts.tuning ?? DEFAULT_TUNING;
  const b = Board.from(s);
  const e = new Engine(b, t, now, opts.budgetMs ?? 700);
  const me = e.me;
  const next = (seat: number) => b.nextSeat(seat);

  // Root moves: all of them, ordered by static score.
  let root = e.gen(true, 0, 999);
  const race = s.wallsLeft[me] === 0 ? raceMoves(s).map(p => p.y * S + p.x) : [];
  const canBlock = s.wallsLeft.some((count, i) => i !== me && !s.out[i] && count > 0);
  if (race.length) {
    if (!canBlock) root = root.filter(m => race.includes(m.code));
    else {
      // Keep detours available against future walls. The 4p rollout blends
      // 20% of this score into its result, enough to outweigh random noise.
      for (const m of root) if (race.includes(m.code)) m.v += 1;
      root.sort((a, b) => b.v - a.v);
    }
  }
  if (!root.length) {
    // Should not happen (a pawn can always move), but stay legal.
    const cells: number[] = [];
    pawnMoves(b, me, cells);
    return { action: toAction(cells[0]), depth: 0, score: 0, nodes: e.nodes };
  }
  let bestCode = root[0].code, bestScore = root[0].v, done = 1;
  if (root.length === 1 || root[0].v >= WIN - 1000) return { action: toAction(bestCode), depth: 1, score: bestScore, nodes: e.nodes };

  if (b.n === 4) return think4(e, root, opts.maxDepth ?? 2, rng);

  const maxDepth = opts.maxDepth ?? 12;
  for (let depth = 2; depth <= maxDepth; depth += 2) {
    let alpha = -Infinity, iterBest = -Infinity, iterCode = -1;
    const scored: Array<{ seat: number; code: number; v: number }> = [];
    for (const mv of root) {
      const u = e.make(me, mv.code, next(me));
      const won = mv.code < WALL && isGoalCell(b.goal[me], mv.code);
      // Tiny noise so equal moves vary between games; never enough to change a real choice.
      const bonus = canBlock && race.includes(mv.code) ? 0.25 : 0;
      const v = (won ? mv.v : e.search(depth - 1, alpha - bonus, Infinity, false, 1)) + bonus + rng() * 0.2;
      e.unmake(u);
      if (e.stopped) break;
      scored.push({ ...mv, v });
      if (v > iterBest) { iterBest = v; iterCode = mv.code; }
      if (v > alpha) alpha = v;
    }
    if (e.stopped) {
      // A partly searched depth still counts if its best move beat the previous choice.
      if (iterCode >= 0 && iterCode !== bestCode && iterBest > bestScore + 5) { bestCode = iterCode; bestScore = iterBest; }
      break;
    }
    bestCode = iterCode; bestScore = iterBest; done = depth;
    // Best first for the next, deeper pass (moves cut by alpha keep their old order below).
    root = scored.sort((a, c) => c.v - a.v);
    if (Math.abs(bestScore) >= WIN - 1000) break;
  }
  return { action: toAction(bestCode), depth: done, score: bestScore, nodes: e.nodes };
}
