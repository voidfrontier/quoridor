import { checkedReplay, lifetime, readReplayBody, replaySeat } from '../shared/replay-transfer';
import { replayProof } from './replay-proof';
import type { Replay } from '../shared/replay';
import { encodePortrait } from '../shared/community';

function reply(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
}

function publicReplay(r: Replay, includeOutfits = false): Replay {
  return {
    version: r.version,
    first: r.first,
    started: r.started,
    reactions: r.reactions,
    names: r.names,
    info: {
      mode: r.info!.mode,
      formation: r.info!.formation,
      champion: r.info!.champion,
      seats: r.info!.seats.map((seat) => replaySeat(seat, includeOutfits || (r.info?.mode === 'bot' && !!r.info.champion))),
    },
    events: r.events.map((e) => {
      if (e.t !== 'play') return e;
      const { x, y } = e.a;
      return { ...e, a: e.a.type === 'wall' ? { type: 'wall', x, y, o: e.a.o } : { type: 'move', x, y } };
    }),
  };
}

export async function community(req: Request, db: D1Database) {
  const url = new URL(req.url);
  const now = Date.now();
  const missing = () => reply({ error: 'unavailable' }, 404);
  if (url.pathname === '/api/community' && req.method === 'GET') {
    const before = Number(url.searchParams.get('before') ?? Number.MAX_SAFE_INTEGER);
    const cursor = url.searchParams.get('id') ?? '';
    if (!Number.isSafeInteger(before) || cursor.length > 36) return reply({}, 400);
    const { results } = await db
      .prepare(
        `SELECT public_id AS id, published, summary FROM replays
       WHERE published IS NOT NULL AND expires > ? AND (published, public_id) < (?, ?)
       ORDER BY published DESC, public_id DESC LIMIT 21`,
      )
      .bind(now, before, cursor)
      .all<{ id: string; published: number; summary: string }>();
    return reply({
      more: results.length > 20,
      entries: results
        .slice(0, 20)
        .map(({ id, published, summary }) => ({ id, published, ...JSON.parse(summary) })),
    });
  }
  const id = url.pathname.match(/^\/api\/community\/([a-f0-9-]{36})$/)?.[1];
  if (!id) return missing();
  if (req.method === 'GET') {
    const row = await db
      .prepare('SELECT data, summary FROM replays WHERE public_id = ? AND published IS NOT NULL AND expires > ?')
      .bind(id, now)
      .first<{ data: string; summary: string }>();
    if (!row) return missing();
    const { portraits, includeOutfits } = JSON.parse(row.summary);
    return reply({ ...publicReplay(JSON.parse(row.data), includeOutfits === true), portraits });
  }
  if (req.method !== 'PUT' && req.method !== 'DELETE') return reply({}, 405);
  const key = req.headers.get('Authorization')?.match(/^Bearer ([a-f0-9-]{36})$/)?.[1];
  if (!key) return reply({}, 403);
  if (req.method === 'DELETE') {
    // New uploads have no legacy Share link to keep alive.
    const removed = await db
      .prepare('DELETE FROM replays WHERE code=? AND publisher=? AND publish_keys IS NULL')
      .bind(id, key)
      .run();
    if (removed.meta.changes) return reply({ ok: true });
    const result = await db
      .prepare(
        'UPDATE replays SET publisher=NULL, public_id=NULL, published=NULL, summary=NULL WHERE code=? AND publisher=? AND expires>?',
      )
      .bind(id, key, now)
      .run();
    return result.meta.changes ? reply({ ok: true }) : missing();
  }
  if (req.body) {
    let replay: Replay;
    let expires: number;
    let includeOutfits = false;
    let portraits: (string | null)[] | undefined;
    try {
      const input = await readReplayBody(req.body);
      expires = input.expires;
      if (!Number.isSafeInteger(expires) || expires <= now || expires > now + lifetime + 60000)
        return missing();
      if (input.replay.info?.mode === 'bot') {
        // Local IDs use a separate namespace from server UUIDv4 matches.
        if (id[14] !== 'b' || expires !== input.replay.started + lifetime) return missing();
        replay = checkedReplay(input.replay);
      } else {
        if (
          typeof input.proof !== 'string' ||
          !(await replayProof(db, id, key, expires, input.replay, input.proof))
        )
          return missing();
        includeOutfits = input.includeOutfits === true;
        replay = publicReplay(input.replay, includeOutfits);
      }
      // Older clients did not include appearance in their publish consent.
      // Only new explicit opt-in uploads expose a compact portrait summary.
      if (input.includePortraits === true) {
        const source = replay.info!.mode === 'bot' ? replay : input.replay;
        const encoded = replay.names.map((_, i) => encodePortrait(source.info?.seats[i]?.cos));
        if (encoded.some(Boolean)) portraits = encoded;
      }
    } catch {
      return reply({ error: 'invalid_replay' }, 400);
    }
    const summary = {
      names: replay.names,
      mode: replay.info!.mode,
      team: !!replay.info!.formation,
      ...(includeOutfits ? { includeOutfits } : {}),
      ...(portraits ? { portraits } : {}),
      moves: replay.events.filter((e) => e.t === 'play').length,
      ms: replay.events.at(-1)?.ms ?? 0,
    };
    const result = await db
      .prepare(
        'INSERT INTO replays(code,expires,data,publisher,public_id,published,summary) VALUES(?,?,?,?,?,?,?) ON CONFLICT(code) DO NOTHING',
      )
      .bind(id, expires, JSON.stringify(replay), key, crypto.randomUUID(), now, JSON.stringify(summary))
      .run();
    if (!result.meta.changes) {
      const existing = await db
        .prepare('SELECT publisher,expires FROM replays WHERE code=?')
        .bind(id)
        .first<{ publisher: string; expires: number }>();
      if (existing?.publisher !== key) return reply({ error: 'already_published' }, 409);
      expires = existing.expires;
    }
    return reply({ expires });
  }
  // Pre-migration Quick Matches retain their original unlisted links.
  const row = await db
    .prepare('SELECT data,publish_keys,publisher,expires FROM replays WHERE code=? AND expires>?')
    .bind(id, now)
    .first<{ data: string; publish_keys: string | null; publisher: string | null; expires: number }>();
  if (!row || !row.publish_keys || !JSON.parse(row.publish_keys).includes(key)) return missing();
  const r: Replay = JSON.parse(row.data);
  if (r.info?.mode !== 'quick') return missing();
  if (row.publisher !== key) {
    const summary = {
      names: r.names,
      moves: r.events.filter((e) => e.t === 'play').length,
      ms: r.events.at(-1)?.ms ?? 0,
    };
    const result = await db
      .prepare(
        'UPDATE replays SET publisher=?, public_id=?, published=?, summary=? WHERE code=? AND publisher IS NULL AND expires>?',
      )
      .bind(key, crypto.randomUUID(), now, JSON.stringify(summary), id, now)
      .run();
    if (!result.meta.changes) return reply({ error: 'already_published' }, 409);
  }
  return reply({ expires: row.expires });
}
