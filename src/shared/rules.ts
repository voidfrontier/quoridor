// Quoridor rules engine shared by the client (local play, previews, bots)
// and the server (authoritative validation).
//
// Coordinates: cells are (x, y) with x = column 0..8 (left to right) and
// y = row 0..8 (top to bottom). Walls are anchored on the intersection
// at the bottom-right corner of cell (x, y), x and y in 0..7, and are two
// cells long:
//   - horizontal 'h' at (x, y) blocks moves between rows y and y+1 for
//     columns x and x+1
//   - vertical 'v' at (x, y) blocks moves between columns x and x+1 for
//     rows y and y+1

export const SIZE = 9;
export const WSIZE = SIZE - 1; // 8 wall anchors per axis

export type Orientation = 'h' | 'v';
export interface Pos { x: number; y: number }
export interface Wall { x: number; y: number; o: Orientation }
export interface PlacedWall extends Wall { by: number }

export type Action =
  | { type: 'move'; x: number; y: number }
  | { type: 'wall'; x: number; y: number; o: Orientation };

export type PlayerCount = 2 | 4;

export type Formation = 'Opposite' | 'Adjacent' | 'Parallel';
// Clockwise board seats (south, west, north, east) mapped to lobby slots A1,A2,B1,B2.
export const slots: Record<Formation, number[]> = {
  Opposite: [1, 3, 0, 2], Adjacent: [2, 1, 0, 3], Parallel: [2, 3, 0, 1],
};
export function team(f: Formation, seat: number) { return slots[f][seat] < 2 ? 'A' : 'B'; }
export function won(s: GameState, seat: number) {
  return s.winner !== null && !s.out[seat] && (s.formation ? team(s.formation, seat) === team(s.formation, s.winner) : s.winner === seat);
}

export interface GameState {
  formation?: Formation;
  n: PlayerCount;
  /** Pawn position per seat. */
  pawns: Pos[];
  /** Walls remaining per seat. */
  wallsLeft: number[];
  /** Placed walls in order, for rendering. */
  walls: PlacedWall[];
  /** Fast lookup grids, WSIZE*WSIZE, 1 = wall anchored there. */
  h: number[];
  v: number[];
  /** Seat whose turn it is. */
  turn: number;
  /** Seats that forfeited or left (their pawn is removed from the board). */
  out: boolean[];
  winner: number | null;
  ply: number;
}

/** Goal side for each seat. 2p: seat0 bottom→top, seat1 top→bottom.
 *  4p (clockwise): seat0 bottom, seat1 left, seat2 top, seat3 right. */
export type Goal = 'top' | 'bottom' | 'left' | 'right';

export function goalOf(n: PlayerCount, seat: number, f?: Formation): Goal {
  if (f === 'Parallel') return seat < 2 ? 'top' : 'bottom';
  if (n === 2) return seat === 0 ? 'top' : 'bottom';
  return (['top', 'right', 'bottom', 'left'] as Goal[])[seat];
}

export function startOf(n: PlayerCount, seat: number, f?: Formation): Pos {
  if (f === 'Parallel') return { x: [6, 2, 2, 6][seat], y: seat < 2 ? 8 : 0 };
  const mid = (SIZE - 1) / 2;
  if (n === 2) return seat === 0 ? { x: mid, y: SIZE - 1 } : { x: mid, y: 0 };
  return [
    { x: mid, y: SIZE - 1 },
    { x: 0, y: mid },
    { x: mid, y: 0 },
    { x: SIZE - 1, y: mid },
  ][seat];
}

export function wallsPerPlayer(n: PlayerCount): number {
  return n === 2 ? 10 : 5;
}

export function isGoal(goal: Goal, x: number, y: number): boolean {
  switch (goal) {
    case 'top': return y === 0;
    case 'bottom': return y === SIZE - 1;
    case 'left': return x === 0;
    case 'right': return x === SIZE - 1;
  }
}

export function newGame(n: PlayerCount, formation?: Formation): GameState {
  const game: GameState = {
    n,
    pawns: [],
    wallsLeft: new Array(n).fill(wallsPerPlayer(n)),
    walls: [],
    h: new Array(WSIZE * WSIZE).fill(0),
    v: new Array(WSIZE * WSIZE).fill(0),
    turn: 0,
    out: new Array(n).fill(false),
    winner: null,
    ply: 0,
  };
  setupPawns(game, formation);
  return game;
}

/** Called only on fresh boards, after any lobby seating has been resolved. */
export function setupPawns(game: GameState, formation?: Formation) {
  if (game.n === 4 && formation) game.formation = formation;
  game.pawns = Array.from({ length: game.n }, (_, i) => startOf(game.n, i, game.formation));
}

export function cloneState(s: GameState): GameState {
  return {
    n: s.n, ...(s.formation && { formation: s.formation }),
    pawns: s.pawns.map((p) => ({ x: p.x, y: p.y })),
    wallsLeft: s.wallsLeft.slice(),
    walls: s.walls.map((w) => ({ ...w })),
    h: s.h.slice(),
    v: s.v.slice(),
    turn: s.turn,
    out: s.out.slice(),
    winner: s.winner,
    ply: s.ply,
  };
}

const inBoard = (x: number, y: number) => x >= 0 && y >= 0 && x < SIZE && y < SIZE;
const wi = (x: number, y: number) => y * WSIZE + x;
const hAt = (h: ArrayLike<number>, x: number, y: number) =>
  x >= 0 && y >= 0 && x < WSIZE && y < WSIZE && h[wi(x, y)] === 1;

/** True if a wall blocks a single orthogonal step from (x,y) by (dx,dy). */
export function blocked(
  h: ArrayLike<number>, v: ArrayLike<number>,
  x: number, y: number, dx: number, dy: number,
): boolean {
  if (dy === 1) return hAt(h, x, y) || hAt(h, x - 1, y);
  if (dy === -1) return hAt(h, x, y - 1) || hAt(h, x - 1, y - 1);
  if (dx === 1) return hAt(v, x, y) || hAt(v, x, y - 1);
  if (dx === -1) return hAt(v, x - 1, y) || hAt(v, x - 1, y - 1);
  return true;
}

export const DIRS: ReadonlyArray<readonly [number, number]> = [
  [0, -1], [1, 0], [0, 1], [-1, 0],
];

function occupant(s: GameState, x: number, y: number): number {
  for (let i = 0; i < s.n; i++) {
    if (!s.out[i] && s.pawns[i].x === x && s.pawns[i].y === y) return i;
  }
  return -1;
}

/** Legal pawn destinations for `seat`, including straight and diagonal jumps. */
export function pawnMoves(s: GameState, seat: number): Pos[] {
  const out: Pos[] = [];
  const seen = new Set<number>();
  const push = (x: number, y: number) => {
    const k = y * SIZE + x;
    if (!seen.has(k)) { seen.add(k); out.push({ x, y }); }
  };
  const { x, y } = s.pawns[seat];
  for (const [dx, dy] of DIRS) {
    const nx = x + dx, ny = y + dy;
    if (!inBoard(nx, ny) || blocked(s.h, s.v, x, y, dx, dy)) continue;
    if (occupant(s, nx, ny) < 0) { push(nx, ny); continue; }
    // Adjacent pawn: try to jump straight over it.
    const jx = nx + dx, jy = ny + dy;
    const canStraight = inBoard(jx, jy) && !blocked(s.h, s.v, nx, ny, dx, dy);
    if (canStraight && occupant(s, jx, jy) < 0) { push(jx, jy); continue; }
    // Straight jump impossible (wall, edge, or another pawn): diagonal jumps.
    const perps: Array<[number, number]> = dx === 0 ? [[-1, 0], [1, 0]] : [[0, -1], [0, 1]];
    for (const [px, py] of perps) {
      const dxx = nx + px, dyy = ny + py;
      if (!inBoard(dxx, dyy) || blocked(s.h, s.v, nx, ny, px, py)) continue;
      if (occupant(s, dxx, dyy) >= 0) continue;
      if (dxx === x && dyy === y) continue;
      push(dxx, dyy);
    }
  }
  return out;
}

/** Shortest path length (ignoring pawns) from (x,y) to the goal side, or -1. */
export function distanceToGoal(
  h: ArrayLike<number>, v: ArrayLike<number>, x: number, y: number, goal: Goal,
): number {
  const path = shortestPath(h, v, x, y, goal);
  return path ? path.length - 1 : -1;
}

const qbuf = new Int16Array(SIZE * SIZE);
const prev = new Int16Array(SIZE * SIZE);

/** BFS shortest path (list of cells from start to goal, inclusive), ignoring pawns. */
export function shortestPath(
  h: ArrayLike<number>, v: ArrayLike<number>, sx: number, sy: number, goal: Goal,
): Pos[] | null {
  prev.fill(-2);
  let head = 0, tail = 0;
  const start = sy * SIZE + sx;
  qbuf[tail++] = start;
  prev[start] = -1;
  // Explore toward the goal first so ties prefer forward paths.
  const order = dirOrder(goal);
  while (head < tail) {
    const cur = qbuf[head++];
    const cx = cur % SIZE, cy = (cur / SIZE) | 0;
    if (isGoal(goal, cx, cy)) {
      const path: Pos[] = [];
      let k = cur;
      while (k !== -1) { path.push({ x: k % SIZE, y: (k / SIZE) | 0 }); k = prev[k]; }
      return path.reverse();
    }
    for (const [dx, dy] of order) {
      const nx = cx + dx, ny = cy + dy;
      if (!inBoard(nx, ny)) continue;
      const nk = ny * SIZE + nx;
      if (prev[nk] !== -2) continue;
      if (blocked(h, v, cx, cy, dx, dy)) continue;
      prev[nk] = cur;
      qbuf[tail++] = nk;
    }
  }
  return null;
}

function dirOrder(goal: Goal): ReadonlyArray<readonly [number, number]> {
  switch (goal) {
    case 'top': return [[0, -1], [-1, 0], [1, 0], [0, 1]];
    case 'bottom': return [[0, 1], [-1, 0], [1, 0], [0, -1]];
    case 'left': return [[-1, 0], [0, -1], [0, 1], [1, 0]];
    case 'right': return [[1, 0], [0, -1], [0, 1], [-1, 0]];
  }
}

/** Wall is inside the grid and doesn't overlap or cross an existing wall. */
export function wallFits(s: Pick<GameState, 'h' | 'v'>, w: Wall): boolean {
  const { x, y, o } = w;
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (x < 0 || y < 0 || x >= WSIZE || y >= WSIZE) return false;
  if (s.h[wi(x, y)] || s.v[wi(x, y)]) return false; // same anchor, crossing or identical
  if (o === 'h') return !hAt(s.h, x - 1, y) && !hAt(s.h, x + 1, y);
  return !hAt(s.v, x, y - 1) && !hAt(s.v, x, y + 1);
}

/** Every active player can still reach their goal with this wall added. */
export function wallKeepsPaths(s: GameState, w: Wall): boolean {
  const grid = w.o === 'h' ? s.h : s.v;
  const k = wi(w.x, w.y);
  grid[k] = 1;
  let ok = true;
  for (let i = 0; i < s.n && ok; i++) {
    if (s.out[i]) continue;
    const p = s.pawns[i];
    if (distanceToGoal(s.h, s.v, p.x, p.y, goalOf(s.n, i, s.formation)) < 0) ok = false;
  }
  grid[k] = 0;
  return ok;
}

export function canPlaceWall(s: GameState, seat: number, w: Wall): boolean {
  if (w.o !== 'h' && w.o !== 'v') return false;
  if (s.wallsLeft[seat] <= 0) return false;
  return wallFits(s, w) && wallKeepsPaths(s, w);
}

export type ValidationError =
  | 'game_over' | 'not_your_turn' | 'bad_action' | 'illegal_move'
  | 'no_walls_left' | 'illegal_wall';

export function validate(s: GameState, seat: number, a: Action): ValidationError | null {
  if (s.winner !== null) return 'game_over';
  if (s.turn !== seat || s.out[seat]) return 'not_your_turn';
  if (!a || typeof a !== 'object') return 'bad_action';
  if (a.type === 'move') {
    if (!Number.isInteger(a.x) || !Number.isInteger(a.y)) return 'bad_action';
    return pawnMoves(s, seat).some((p) => p.x === a.x && p.y === a.y) ? null : 'illegal_move';
  }
  if (a.type === 'wall') {
    if (s.wallsLeft[seat] <= 0) return 'no_walls_left';
    return canPlaceWall(s, seat, a) ? null : 'illegal_wall';
  }
  return 'bad_action';
}

/** Next active seat after `seat`, or `seat` if nobody else is active. */
export function nextSeat(s: GameState, seat: number): number {
  for (let k = 1; k <= s.n; k++) {
    const c = (seat + k) % s.n;
    if (!s.out[c]) return c;
  }
  return seat;
}

/** Applies an already-validated action in place. */
export function applyAction(s: GameState, seat: number, a: Action): void {
  if (a.type === 'move') {
    s.pawns[seat] = { x: a.x, y: a.y };
    if (isGoal(goalOf(s.n, seat, s.formation), a.x, a.y)) s.winner = seat;
  } else {
    (a.o === 'h' ? s.h : s.v)[wi(a.x, a.y)] = 1;
    s.walls.push({ x: a.x, y: a.y, o: a.o, by: seat });
    s.wallsLeft[seat]--;
  }
  s.ply++;
  if (s.winner === null) s.turn = nextSeat(s, seat);
}

/** Validates and applies. Returns an error code or null on success. */
export function play(s: GameState, seat: number, a: Action): ValidationError | null {
  const err = validate(s, seat, a);
  if (err) return err;
  applyAction(s, seat, a);
  return null;
}

/** Removes a seat from play (forfeit or left). Ends the game if one active seat remains. */
export function forfeit(s: GameState, seat: number): void {
  if (s.winner !== null || s.out[seat]) return;
  s.out[seat] = true;
  const active = s.out.map((o, i) => (o ? -1 : i)).filter((i) => i >= 0);
  if (active.length === 1 || (s.formation && active.every(i => team(s.formation!, i) === team(s.formation!, active[0])))) { s.winner = active[0]; return; }
  if (s.turn === seat) s.turn = nextSeat(s, seat);
}

/** Steps left for each seat (-1 for seats that are out). */
export function distances(s: GameState): number[] {
  return s.pawns.map((p, i) =>
    s.out[i] ? -1 : distanceToGoal(s.h, s.v, p.x, p.y, goalOf(s.n, i, s.formation)),
  );
}
