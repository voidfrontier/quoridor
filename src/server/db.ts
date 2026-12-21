// D1 access: guest profiles, Elo-style rating and match history.
import type { BadgeId } from '../shared/achievements';
import { badgeStatements, type Contribution } from './achievements';
import type { Env } from './env';

export interface MatchRecord {
  resultId: string;
  endedAt: number;
  code: string;
  size: number;
  matchmade: boolean;
  seats: { pid: string | null; name: string; bot: boolean; contribution?: Contribution }[];
  winner: number | null;
  plies: number;
  multiplier?: number;
  startedAt: number;
  /** Present for unrated Team Battle, excluding forfeited seats. */
  winners?: number[];
}

const expected = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400));

/** Rating changes per seat. Only games between at least two humans are rated. */
export function ratingChanges(
  ratings: (number | null)[], winner: number | null, multiplier = 1,
): number[] {
  const out = ratings.map(() => 0);
  const humans = ratings.map((r, i) => (r === null ? -1 : i)).filter((i) => i >= 0);
  if (winner === null || ratings[winner] === null || humans.length < 2) return out;
  const k = ratings.length === 2 ? 32 * multiplier : 16;
  for (const i of humans) {
    if (i === winner) continue;
    const d = Math.round(k * (1 - expected(ratings[winner]!, ratings[i]!)));
    out[winner] += d;
    out[i] -= d;
  }
  return out;
}

export async function recordMatch(env: Env, m: MatchRecord) {
  const now = m.endedAt;
  const humans = m.seats
    .map((s, seat) => ({ ...s, seat }))
    .filter((s): s is typeof s & { pid: string } => !!s.pid);

  const ratings: (number | null)[] = m.seats.map(() => null);
  if (humans.length) {
    const rows = await env.DB.prepare(
      `SELECT id, rating FROM players WHERE id IN (${humans.map(() => '?').join(',')})`,
    ).bind(...humans.map((h) => h.pid)).all<{ id: string; rating: number }>();
    for (const h of humans) {
      ratings[h.seat] = rows.results.find((r) => r.id === h.pid)?.rating ?? 1000;
    }
  }
  const deltas = ratingChanges(ratings, m.winners ? null : m.winner, m.multiplier);

  const insert = await env.DB.prepare(
    `INSERT INTO matches (room_code, size, matchmade, winner_seat, plies, players, started_at, ended_at, result_id)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) ON CONFLICT(result_id) DO NOTHING`,
  ).bind(
    m.code, m.size, m.matchmade ? 1 : 0, m.winner, m.plies,
    JSON.stringify(m.seats.map((s) => ({ name: s.name, bot: s.bot }))),
    m.startedAt || now, now, m.resultId,
  );

  // The history row is the per-player receipt. D1 executes this whole batch
  // transactionally, so a lost response can safely replay every statement.
  const statements = [insert];
  const claims: { index: number; pid: string; player: string }[] = [];
  for (const h of humans) {
    const won = (m.winners ? m.winners.includes(h.seat) : m.winner === h.seat) ? 1 : 0;
    statements.push(
      env.DB.prepare(
        `INSERT INTO players (id, name, rating, games, wins, created_at, updated_at)
         SELECT ?1, ?2, MAX(0, 1000 + ?3), 1, ?4, ?5, ?5
         WHERE NOT EXISTS (
           SELECT 1 FROM match_players
           WHERE match_id = (SELECT id FROM matches WHERE result_id = ?6) AND player_id = ?1
         )
         ON CONFLICT(id) DO UPDATE SET
           name = CASE WHEN players.updated_at <= ?5 THEN excluded.name ELSE players.name END,
           rating = MAX(0, players.rating + ?3), games = players.games + 1,
           wins = players.wins + ?4, updated_at = MAX(players.updated_at, ?5)`,
      ).bind(h.pid, h.name, deltas[h.seat], won, now, m.resultId),
      env.DB.prepare(
        `INSERT INTO match_players (match_id, player_id, seat, won, rating_change)
         SELECT id, ?2, ?3, ?4, ?5 FROM matches WHERE result_id = ?1
         ON CONFLICT(match_id, player_id) DO NOTHING`,
      ).bind(m.resultId, h.pid, h.seat, won, deltas[h.seat]),
    );
    if (m.winner !== null && !h.bot && h.contribution) {
      statements.push(...badgeStatements(env.DB, m.resultId, now, h.contribution));
      claims.push({ index: statements.length - 1, player: h.contribution.player, pid: h.pid });
    }
  }
  const results = await env.DB.batch<{ achievement_id: BadgeId }>(statements);
  return claims.flatMap(({ index, player, pid }) => {
    const ids = results[index].results.map(row => row.achievement_id);
    return ids.length ? [{ player, pid, ids }] : [];
  });
}

export async function leaderboard(env: Env) {
  const rows = await env.DB.prepare(
    `SELECT name, rating, games, wins FROM players WHERE games > 0
     ORDER BY rating DESC, wins DESC LIMIT 20`,
  ).all();
  return rows.results;
}

export async function profile(env: Env, pid: string) {
  const row = await env.DB.prepare(
    `SELECT p.name, p.rating, p.games, p.wins,
       (SELECT json_group_array(json_object('id', id, 'title', title, 'ended', ended))
          FROM (SELECT id,title,ended FROM cups WHERE champion=?1 ORDER BY ended DESC LIMIT 10)) AS trophies
     FROM (SELECT ?1 AS pid) AS guest LEFT JOIN players p ON p.id=guest.pid`,
  ).bind(pid).first<{ name: string | null; rating: number; games: number; wins: number; trophies: string }>();
  if (!row) return null;
  const trophies = JSON.parse(row.trophies);
  if (!row.name && !trophies.length) return null;
  const p = row.name ? row : { rating: 1000, games: 0, wins: 0 };
  const recent = await env.DB.prepare(
    `SELECT m.size, m.ended_at AS endedAt, mp.won, mp.rating_change AS ratingChange, m.players
     FROM match_players mp JOIN matches m ON m.id = mp.match_id
     WHERE mp.player_id = ?1 ORDER BY mp.match_id DESC LIMIT 10`,
  ).bind(pid).all();
  return { ...p, trophies, recent: recent.results };
}
