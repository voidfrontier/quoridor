import type { Replay } from '../shared/replay';

function reply(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
}

function publicReplay(r: Replay): Replay {
  return {
    version: r.version,
    first: r.first,
    started: r.started,
    reactions: r.reactions,
    names: r.names,
    info: { mode: 'quick', seats: r.info!.seats.map(({ bot }) => ({ bot })) },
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
    const data = await db
      .prepare('SELECT data FROM replays WHERE public_id = ? AND expires > ?')
      .bind(id, now)
      .first<string>('data');
    return data ? reply(publicReplay(JSON.parse(data))) : missing();
  }
  if (req.method !== 'PUT' && req.method !== 'DELETE') return reply({}, 405);
  const key = req.headers.get('Authorization')?.match(/^Bearer ([a-f0-9-]{36})$/)?.[1];
  if (!key) return reply({}, 403);
  if (req.method === 'DELETE') {
    const result = await db
      .prepare(
        'UPDATE replays SET publisher=NULL, public_id=NULL, published=NULL, summary=NULL WHERE code=? AND publisher=? AND expires>?',
      )
      .bind(id, key, now)
      .run();
    return result.meta.changes ? reply({ ok: true }) : missing();
  }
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
