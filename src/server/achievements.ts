import { AWARDS, REWARDS, type BadgeId, type BadgeProgress } from '../shared/achievements';
import { isValidPid } from '../shared/protocol';

export interface Contribution {
  player: string;
  walls: number;
  jumps: number;
  wallless: boolean;
  gmWin?: boolean;
}

function token(req: Request) {
  return req.headers.get('Cookie')?.match(/(?:^|;\s*)qp_badges=([a-f0-9-]{36})(?:;|$)/)?.[1];
}

// Do not store the cookie in the room, replay, or public profile.
export async function badgePlayer(req: Request, pid: string) {
  const secret = token(req);
  if (!secret) return undefined;
  return digestKey(secret + ':' + pid);
}

// A separate, one-way capability authorizes card controls only. Never return the badge key.
export function hallProof(owner: string) {
  return digestKey('hall-export-v1:' + owner);
}

async function digestKey(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export async function badgeApi(req: Request, db: D1Database) {
  const url = new URL(req.url);
  const headers = new Headers({ 'Cache-Control': 'private, no-store' });
  if (req.method === 'POST') {
    const secure = url.protocol === 'https:' ? '; Secure' : '';
    const value = token(req) ?? crypto.randomUUID();
    headers.set('Set-Cookie', `qp_badges=${value}; Path=/api/; HttpOnly; SameSite=Strict; Max-Age=31536000${secure}`);
    const pid = url.searchParams.get('pid');
    if (isValidPid(pid)) headers.set('X-Hall-Proof', await hallProof(await digestKey(value + ':' + pid)));
    return new Response(null, { status: 204, headers });
  }
  if (req.method !== 'GET') return new Response(null, { status: 405, headers });
  const pid = url.searchParams.get('pid');
  if (!isValidPid(pid)) return new Response(null, { status: 400, headers });
  const key = await badgePlayer(req, pid);
  const empty: BadgeProgress = { walls: 0, jumps: 0, wallless: 0, earned: [] };
  if (!key) return Response.json(empty, { headers });
  const rows = await db.prepare(
    `SELECT t.walls, t.jumps, t.wallless, c.achievement_id AS badge
     FROM achievement_totals t LEFT JOIN achievement_claims c ON t.player_id = c.player_id
     WHERE t.player_id = ?1`,
  ).bind(key).all<Omit<BadgeProgress, 'earned'> & { badge: BadgeId | null }>();
  const { walls, jumps, wallless } = rows.results[0] ?? empty;
  return Response.json({ walls, jumps, wallless, earned: rows.results.flatMap(r => r.badge ? [r.badge] : []) }, { headers });
}

// Run these statements inside recordMatch's D1 batch, never as separate writes.
export function badgeStatements(db: D1Database, result: string, ended: number, c: Contribution) {
  const args = [result, c.player, c.walls, c.jumps, Number(c.wallless)];
  return [
    db.prepare(
      `INSERT INTO achievement_totals (player_id, walls, jumps, wallless)
       SELECT ?2, ?3, ?4, ?5 FROM matches m WHERE m.result_id = ?1 AND NOT EXISTS (
         SELECT 1 FROM achievement_contributions WHERE match_id = m.id AND player_id = ?2
       )
       ON CONFLICT(player_id) DO UPDATE SET
         walls = walls + excluded.walls, jumps = jumps + excluded.jumps, wallless = wallless + excluded.wallless`,
    ).bind(...args),
    db.prepare(
      `INSERT INTO achievement_contributions (match_id, player_id, walls, jumps, wallless)
       SELECT id, ?2, ?3, ?4, ?5 FROM matches WHERE result_id = ?1
       ON CONFLICT(match_id, player_id) DO NOTHING`,
    ).bind(...args),
    db.prepare(
      `WITH awards(id, metric, target) AS (VALUES
         ${AWARDS.map(b => `('${b.id}', '${b.metric}', ${b.target})`).join(', ')}
       )
       INSERT INTO achievement_claims (player_id, achievement_id, match_id, earned_at)
       SELECT ?2, a.id, m.id, ?3 FROM matches m, achievement_totals t, awards a
       WHERE m.result_id = ?1 AND t.player_id = ?2
         AND CASE a.metric WHEN 'walls' THEN t.walls WHEN 'jumps' THEN t.jumps WHEN 'wallless' THEN t.wallless WHEN 'gmWin' THEN ?4 END >= a.target
       ON CONFLICT(player_id, achievement_id) DO NOTHING RETURNING achievement_id`,
    ).bind(result, c.player, ended, Number(!!c.gmWin)),
  ];
}

export async function verifiedRewards(db: D1Database, player: string, params: URLSearchParams) {
  const requested = REWARDS.filter(r => params.get(r.kind) === r.id);
  const look: { title?: string; pet?: string } = {};
  if (!requested.length) return look;
  try {
    const claims = await db.prepare('SELECT achievement_id FROM achievement_claims WHERE player_id = ?1')
      .bind(player).all<{ achievement_id: string }>();
    for (const r of requested) {
      if (claims.results.some(c => c.achievement_id === r.id)) look[r.kind] = r.id;
    }
  } catch { /* A reward lookup failure must not block joining a game. */ }
  return look;
}
