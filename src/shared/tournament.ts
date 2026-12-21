export const formats = [
  'Single elimination',
  'Double elimination',
  'Round robin',
  'Swiss',
  'Groups + knockout',
] as const;
export const modes = ['Public', 'Private', 'Approval', 'Invite only'];
export const seeds = ['Random', 'Manual', 'Rating', 'Top seeds + random', 'Separate clubs'];
export const starters = ['Alternate', 'Random', 'Previous loser', 'First seed'];
export interface Entrant {
  key: string;
  name: string;
  rating: number;
  club?: string;
  checked: boolean;
  pending: boolean;
  wins: number;
  losses: number;
  points: number;
  byes: number;
  opponents: number[];
  group?: number;
  groupLosses?: number;
  locked?: boolean;
}
export interface Duel {
  a: number;
  b: number;
  lane: string;
  score: number[];
  target: number;
  factor: number;
  first: number;
  room?: string;
  winner?: number;
  walk?: boolean;
  blocked?: boolean;
}
export interface Cup {
  id: string;
  title: string;
  format: number;
  access: number;
  start: number;
  wait: number;
  seed: number;
  starter: number;
  targets: number[];
  bronze: boolean;
  phase: 'Open' | 'Live' | 'Finished' | 'Cancelled';
  players: Entrant[];
  round: number;
  games: Duel[];
  podium: number[];
  stage: string;
  order: number[];
  knockout: boolean;
}
export function shuffle<T>(a: T[]) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export function rank(c: Cup) {
  const p = c.players;
  return [...c.order].sort(
    (a, b) => p[b].points - p[a].points || p[b].wins - p[a].wins || p[a].losses - p[b].losses,
  );
}
function league(ids: number[], r: number) {
  const a = [...ids];
  if (a.length % 2) a.push(-1);
  if (r >= a.length - 1) return [];
  const n = a.length - 1;
  const at = (i: number) => (i === 0 ? a[0] : a[1 + ((i - 1 + r) % n)]);
  return Array.from({ length: a.length / 2 }, (_, i) => [at(i), at(n - i)]).filter(
    ([x, y]) => x >= 0 && y >= 0,
  );
}
export function advance(c: Cup) {
  const p = c.players,
    n = p.length;
  let prev = c.games;
  c.games = [];
  const add = (a: number, b: number, lane: string, factor = 1.25) => {
    const round = c.round;
    c.games.push({
      a,
      b,
      lane,
      score: [0, 0],
      first: c.starter === 3 ? 0 : Math.floor(Math.random() * 2),
      target: c.targets[round] || c.targets.at(-1) || 1,
      factor: n < 8 ? 1 : factor,
    });
  };
  const finish = (ids: number[]) => {
    c.games = prev;
    c.phase = 'Finished';
    c.podium = ids.slice(0, 3);
    c.stage = 'Podium';
  };
  if (c.format === 2 || (c.format === 4 && !c.knockout)) {
    const groups = c.format === 2 ? 1 : Math.max(1, Math.floor(n / 4));
    const pools = Array.from({ length: groups }, () => [] as number[]);
    c.order.forEach((id, i) => {
      p[id].group = i % groups;
      pools[i % groups].push(id);
    });
    pools.forEach((pool, i) =>
      league(pool, c.round).forEach(([a, b]) => add(a, b, groups === 1 ? 'League' : 'Group ' + (i + 1))),
    );
    if (!c.games.length) {
      const sorted = rank(c);
      if (c.format === 2) return finish(sorted);
      const qualified = new Set(
        pools.flatMap((_, i) => sorted.filter((id) => p[id].group === i).slice(0, 2)),
      );
      c.order = sorted.filter((id) => qualified.has(id));
      c.knockout = true;
      prev = [];
      c.podium = sorted.filter((id) => !qualified.has(id)).slice(0, 1);
      c.order.forEach((id) => {
        p[id].groupLosses = p[id].losses;
        p[id].losses = 0;
      });
    }
  } else if (c.format === 3) {
    if (c.round >= Math.ceil(Math.log2(n))) return finish(rank(c));
    const pool = rank(c);
    if (n % 2) {
      const bye = [...pool].reverse().find((i) => !p[i].byes) ?? pool.at(-1)!;
      pool.splice(pool.indexOf(bye), 1);
      p[bye].byes++;
      p[bye].points++;
    }
    while (pool.length) {
      const a = pool.shift()!,
        idx = pool.findIndex((b) => !p[a].opponents.includes(b));
      const b = pool.splice(Math.max(0, idx), 1)[0];
      add(a, b, 'Swiss');
      p[a].opponents.push(b);
      p[b].opponents.push(a);
    }
  }
  if (c.format < 2 || c.knockout) {
    const double = c.format === 1,
      alive = c.order.filter((i) => p[i].losses < (double ? 2 : 1));
    const eliminated = prev
      .filter((g) => g.lane !== 'Bronze')
      .map((g) => (g.winner === g.a ? g.b : g.a))
      .filter((i) => !alive.includes(i));
    const bronze = prev.find((g) => g.lane === 'Bronze');
    if (alive.length === 1)
      return finish([...alive, ...eliminated, ...(bronze ? [bronze.winner!] : c.podium)]);
    if (eliminated.length) c.podium = eliminated;
    if (alive.length === 2) {
      add(alive[0], alive[1], 'Final', 2.5);
      if (!double && c.bronze && eliminated.length === 2) add(eliminated[0], eliminated[1], 'Bronze', 2);
    } else {
      const pair = (pool: number[], lane: string) => {
        if (pool.length < 2) return;
        const count = pool.length - 2 ** Math.floor(Math.log2(pool.length - 1));
        for (let i = 0; i < count; i++) {
          const a = pool[pool.length - 2 * count + i];
          const j = pool.length - 1 - i;
          if (c.seed === 4 && p[a].club && p[a].club === p[pool[j]].club) {
            const k = pool.findIndex(
              (id, k) => k >= pool.length - count && k < j && p[id].club !== p[a].club,
            );
            if (k >= 0) [pool[k], pool[j]] = [pool[j], pool[k]];
          }
          add(
            a,
            pool[j],
            lane,
            alive.length <= 4 ? 2 : alive.length <= 8 ? 1.75 : alive.length <= 16 ? 1.5 : 1.25,
          );
        }
      };
      pair(
        alive.filter((i) => !p[i].losses),
        'Winners',
      );
      if (double)
        pair(
          alive.filter((i) => p[i].losses === 1),
          'Losers',
        );
    }
  }
  c.round++;
  c.stage = 'Round ' + c.round;
}
export function result(c: Cup, g: Duel, w: number, walk = false) {
  if (g.winner !== undefined || ![g.a, g.b].includes(w)) throw Error('Invalid result');
  const side = w === g.a ? 0 : 1;
  delete g.room;
  delete g.blocked;
  if (!walk && ++g.score[side] < g.target) {
    g.first =
      c.starter === 0
        ? 1 - g.first
        : c.starter === 1
          ? Math.floor(Math.random() * 2)
          : c.starter === 2
            ? 1 - side
            : 0;
    return false;
  }
  g.winner = w;
  g.walk = walk;
  c.players[w].wins++;
  c.players[w].points++;
  c.players[side ? g.a : g.b].losses++;
  return true;
}
