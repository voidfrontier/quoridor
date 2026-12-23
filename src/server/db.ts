// D1 access: guest profiles, Elo-style rating and match history.
import { cleanCosmetics, levelFor, xpForGame, type Cosmetics } from '../shared/cosmetics';
import type { HallOfFame, Honoree } from '../shared/hall';
import type { BadgeId } from '../shared/achievements';
import { badgeStatements, type Contribution } from './achievements';
import type { Env } from './env';

export interface MatchRecord {
  resultId: string;
  endedAt: number;
  code: string;
  size: number;
  matchmade: boolean;
  seats: { pid: string | null; name: string; bot: boolean; gm?: boolean; takeover?: boolean; outfit?: Cosmetics; contribution?: Contribution }[];
  winner: number | null;
  plies: number;
  startedAt: number;
  /** Present for unrated Team Battle, excluding forfeited seats. */
  winners?: number[];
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
  const deltas = ratingChanges(ratings, m.winners ? null : m.winner);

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
    const xp = m.winner === null || h.bot || h.takeover || h.gm ? 0 : xpForGame({
      mode: 'online', players: m.size, rounds: Math.ceil(m.plies / m.size), won: !!won, firstWinToday: false,
    }).reduce((sum, line) => sum + line.xp, 0);
    statements.push(
      env.DB.prepare(
        `INSERT INTO players (id, name, rating, games, wins, created_at, updated_at,
           is_gm, online_xp, streak, play_day, outfit, hall_owner)
         SELECT ?1, ?2, MAX(0, 1000 + ?3), 1, ?4, ?5, ?5, ?7, ?8, ?9, ?10, ?11, ?12
         WHERE NOT EXISTS (
           SELECT 1 FROM match_players
           WHERE match_id = (SELECT id FROM matches WHERE result_id = ?6) AND player_id = ?1
         )
         ON CONFLICT(id) DO UPDATE SET
           name = CASE WHEN players.updated_at <= ?5 THEN excluded.name ELSE players.name END,
           is_gm = MAX(players.is_gm, excluded.is_gm),
           hall_owner = COALESCE(players.hall_owner, excluded.hall_owner),
           outfit = CASE WHEN players.updated_at <= ?5 THEN excluded.outfit ELSE players.outfit END,
           online_xp = players.online_xp + excluded.online_xp,
           streak = CASE
             WHEN excluded.play_day <= players.play_day THEN players.streak
             WHEN excluded.play_day = players.play_day + 1 THEN players.streak + 1
             ELSE 1 END,
           play_day = MAX(players.play_day, excluded.play_day),
           rating = MAX(0, players.rating + ?3), games = players.games + 1,
           wins = players.wins + ?4, updated_at = MAX(players.updated_at, ?5)`,
      ).bind(h.pid, h.name, deltas[h.seat], won, now, m.resultId, h.gm ? 1 : 0,
        xp, xp ? 1 : 0, xp ? Math.floor(now / 86400000) : -1, JSON.stringify(h.outfit ?? {}), h.contribution?.player ?? null),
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
    `SELECT name, rating, games, wins FROM players WHERE games > 0 AND is_gm = 0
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

// Two indexed day lookups keep yesterday's streak alive until today's UTC cutoff.
export async function hallOfFame(env: Env, now = Date.now(), viewer?: string): Promise<HallOfFame> {
  const day = Math.floor(now / 86400000);
  const streak = env.DB.prepare(
    'SELECT name, hall_owner, outfit, streak AS value FROM players WHERE is_gm = 0 AND streak > 0 AND play_day = ?1 ORDER BY streak DESC, id LIMIT 1',
  );
  const [rating, xp, today, yesterday] = await env.DB.batch<{ name: string; outfit: string | null; value: number; hall_owner: string | null }>([
    env.DB.prepare('SELECT name, hall_owner, outfit, rating AS value FROM players WHERE games > 0 AND is_gm = 0 ORDER BY rating DESC, wins DESC, id LIMIT 1'),
    env.DB.prepare('SELECT name, hall_owner, outfit, online_xp AS value FROM players WHERE online_xp > 0 AND is_gm = 0 ORDER BY online_xp DESC, id LIMIT 1'),
    streak.bind(day), streak.bind(day - 1),
  ]);
  function winner(result: typeof rating, level = false): Honoree | null {
    const row = result.results[0];
    return row ? {
      name: row.name, outfit: cleanCosmetics(JSON.parse(row.outfit ?? '{}')),
      ...(viewer && row.hall_owner === viewer ? { mine: true } : {}),
      value: level ? levelFor(row.value) : row.value,
    } : null;
  }
  return {
    champion: winner(rating), level: winner(xp, true),
    streak: winner((today.results[0]?.value ?? 0) >= (yesterday.results[0]?.value ?? 0) ? today : yesterday),
  };
}
