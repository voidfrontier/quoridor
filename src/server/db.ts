// D1 access: guest profiles, Elo-style rating and match history.
import type { Env } from './env';

export interface MatchRecord {
  code: string;
  size: number;
  matchmade: boolean;
  seats: { pid: string | null; name: string; bot: boolean }[];
  winner: number | null;
  plies: number;
  startedAt: number;
}

const expected = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400));

/** Rating changes per seat. Only games between at least two humans are rated. */
export function ratingChanges(
  ratings: (number | null)[], winner: number | null,
): number[] {
  const out = ratings.map(() => 0);
  const humans = ratings.map((r, i) => (r === null ? -1 : i)).filter((i) => i >= 0);
  if (winner === null || ratings[winner] === null || humans.length < 2) return out;
  const k = ratings.length === 2 ? 32 : 16;
  for (const i of humans) {
    if (i === winner) continue;
    const d = Math.round(k * (1 - expected(ratings[winner]!, ratings[i]!)));
    out[winner] += d;
    out[i] -= d;
  }
  return out;
}

export async function recordMatch(env: Env, m: MatchRecord): Promise<void> {
  if (!env.DB) return;
  const now = Date.now();
  const humans = m.seats
    .map((s, seat) => ({ ...s, seat }))
    .filter((s): s is typeof s & { pid: string } => !!s.pid);

  // Make sure every human has a profile, then read ratings.
  if (humans.length) {
    await env.DB.batch(humans.map((h) => env.DB.prepare(
      `INSERT INTO players (id, name, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`,
    ).bind(h.pid, h.name, now)));
  }
  const ratings: (number | null)[] = m.seats.map(() => null);
  if (humans.length) {
    const rows = await env.DB.prepare(
      `SELECT id, rating FROM players WHERE id IN (${humans.map(() => '?').join(',')})`,
    ).bind(...humans.map((h) => h.pid)).all<{ id: string; rating: number }>();
    for (const h of humans) {
      ratings[h.seat] = rows.results.find((r) => r.id === h.pid)?.rating ?? 1000;
    }
  }
  const deltas = ratingChanges(ratings, m.winner);

  const res = await env.DB.prepare(
    `INSERT INTO matches (room_code, size, matchmade, winner_seat, plies, players, started_at, ended_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) RETURNING id`,
  ).bind(
    m.code, m.size, m.matchmade ? 1 : 0, m.winner, m.plies,
    JSON.stringify(m.seats.map((s) => ({ name: s.name, bot: s.bot }))),
    m.startedAt || now, now,
  ).first<{ id: number }>();
  const matchId = res?.id;
  if (!matchId || !humans.length) return;

  await env.DB.batch(humans.flatMap((h) => {
    const won = m.winner === h.seat ? 1 : 0;
    return [
      env.DB.prepare(
        `UPDATE players SET rating = MAX(0, rating + ?2), games = games + 1, wins = wins + ?3,
         updated_at = ?4 WHERE id = ?1`,
      ).bind(h.pid, deltas[h.seat], won, now),
      env.DB.prepare(
        `INSERT OR IGNORE INTO match_players (match_id, player_id, seat, won, rating_change)
         VALUES (?1, ?2, ?3, ?4, ?5)`,
      ).bind(matchId, h.pid, h.seat, won, deltas[h.seat]),
    ];
  }));
}

export async function leaderboard(env: Env) {
  const rows = await env.DB.prepare(
    `SELECT name, rating, games, wins FROM players WHERE games > 0
     ORDER BY rating DESC, wins DESC LIMIT 20`,
  ).all();
  return rows.results;
}

export async function profile(env: Env, pid: string) {
  const p = await env.DB.prepare(
    `SELECT name, rating, games, wins FROM players WHERE id = ?1`,
  ).bind(pid).first();
  if (!p) return null;
  const recent = await env.DB.prepare(
    `SELECT m.size, m.ended_at AS endedAt, mp.won, mp.rating_change AS ratingChange, m.players
     FROM match_players mp JOIN matches m ON m.id = mp.match_id
     WHERE mp.player_id = ?1 ORDER BY mp.match_id DESC LIMIT 10`,
  ).bind(pid).all();
  return { ...p, recent: recent.results };
}
