import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { community } from '../src/server/community';

function setup() {
  const sql = new DatabaseSync(':memory:');
  for (const file of readdirSync('migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort())
    sql.exec(readFileSync('migrations/' + file, 'utf8'));
  const db = {
    prepare(query) {
      const stmt = sql.prepare(query);
      return {
        bind: (...args) => ({
          first: (column) => stmt.get(...args)?.[column] ?? stmt.get(...args),
          all: () => ({ results: stmt.all(...args) }),
          run: () => ({ meta: stmt.run(...args) }),
        }),
      };
    },
  };
  const key = crypto.randomUUID(),
    other = crypto.randomUUID();
  function insert(mode = 'quick') {
    const code = crypto.randomUUID();
    const data = {
      version: 2,
      first: 0,
      started: 123,
      names: ['Gilang', 'Alex'],
      info: { mode, seats: [{ bot: false, cos: { hat: 'Secret' } }, { bot: false }] },
      events: [
        { t: 'play', seat: 0, a: { type: 'move', x: 4, y: 1, extra: 'Secret' }, ms: 200 },
        { t: 'out', seat: 1, ms: 1000 },
      ],
      reactions: 0,
    };
    sql
      .prepare('INSERT INTO replays(code,expires,data,publish_keys) VALUES(?,?,?,?)')
      .run(code, Date.now() + 60000, JSON.stringify(data), JSON.stringify([key, other]));
    return code;
  }
  const request = (path = '', method = 'GET', token) =>
    community(
      new Request('https://local/api/community' + path, {
        method,
        headers: token ? { Authorization: 'Bearer ' + token } : {},
      }),
      db,
    );
  return { sql, insert, request, key, other };
}

it('requires participant access, preserves unlisted data and restricts removal to the publisher', async () => {
  const { sql, insert, request, key, other } = setup();
  const code = insert(),
    path = '/' + code;
  expect((await (await request()).json()).entries).toEqual([]);
  expect((await request(path, 'PUT')).status).toBe(403);
  expect((await request(path, 'PUT', crypto.randomUUID())).ok).toBe(false);
  expect((await request('/' + insert('friends'), 'PUT', key)).ok).toBe(false);
  expect((await request(path, 'PUT', key)).ok).toBe(true);
  expect((await request(path, 'PUT', other)).status).toBe(409);
  const list = await (await request()).json();
  const entry = list.entries[0];
  expect(entry).toMatchObject({ names: ['Gilang', 'Alex'], moves: 1, ms: 1000 });
  const publicPath = '/' + entry.id;
  const replay = await (await request(publicPath)).json();
  expect(replay.names).toEqual(['Gilang', 'Alex']);
  for (const value of [code, key, other, 'Secret'])
    expect(JSON.stringify([list, replay])).not.toContain(value);
  expect((await request(path, 'DELETE', other)).ok).toBe(false);
  expect((await request(path, 'DELETE', key)).ok).toBe(true);
  expect((await request(publicPath)).status).toBe(404);
  expect(sql.prepare('SELECT data FROM replays WHERE code=?').get(code).data).toContain('Gilang');
  sql.close();
});

it('paginates latest publications and immediately excludes expired matches', async () => {
  const { sql, insert, request, key } = setup();
  for (let i = 0; i < 21; i++) await request('/' + insert(), 'PUT', key);
  const page = await (await request()).json();
  expect(page.more).toBe(true);
  const last = page.entries.at(-1);
  const next = await (await request('?before=' + last.published + '&id=' + last.id)).json();
  expect(next.entries).toHaveLength(1);
  expect(new Set([...page.entries, ...next.entries].map((e) => e.id)).size).toBe(21);
  sql.exec('UPDATE replays SET expires=0');
  expect((await request('/' + last.id)).status).toBe(404);
  expect((await (await request()).json()).entries).toEqual([]);
  sql.close();
});
