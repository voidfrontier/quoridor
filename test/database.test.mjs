import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it, vi } from 'vitest';
import { recordMatch } from '../src/server/db';
import { Room } from '../src/server/room';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(ctx, env) {
      Object.assign(this, { ctx, env });
    }
  },
}));

afterEach(() => vi.restoreAllMocks());

function database() {
  const sql = new DatabaseSync(':memory:');
  for (const file of readdirSync('migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    sql.exec(readFileSync('migrations/' + file, 'utf8'));
  }
  const DB = {
    prepare(query) {
      const stmt = sql.prepare(query);
      return {
        bind(...values) {
          const args = query.includes('?1')
            ? [Object.fromEntries(values.map((v, i) => ['?' + (i + 1), v]))]
            : values;
          return {
            all: async () => ({ results: stmt.all(...args) }),
            first: async () => stmt.get(...args),
            run: async () => stmt.run(...args),
          };
        },
      };
    },
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        for (const stmt of statements) await stmt.run();
        sql.exec('COMMIT');
      } catch (err) {
        sql.exec('ROLLBACK');
        throw err;
      }
    },
  };
  return { sql, DB };
}
const match = {
  resultId: 'round-one',
  code: 'ABCDE',
  size: 2,
  matchmade: true,
  seats: ['a', 'b'].map((pid) => ({ pid, name: pid, bot: false })),
  startedAt: 1,
  endedAt: 2,
  winner: 0,
  plies: 9,
};
function counts(sql) {
  return ['matches', 'match_players', 'players', 'replays'].map(
    (t) => sql.prepare('SELECT count(*) n FROM ' + t).get().n,
  );
}
it('rolls back the whole result on a history failure', async () => {
  const env = database();
  env.sql.exec("CREATE TRIGGER fail BEFORE INSERT ON match_players BEGIN SELECT RAISE(ABORT,'offline'); END");
  await expect(recordMatch(env, match)).rejects.toThrow('offline');
  expect(counts(env.sql)).toEqual([0, 0, 0, 0]);
});
it('applies a retry once and distinguishes a rematch', async () => {
  const env = database();
  await recordMatch(env, match);
  await recordMatch(env, match);
  expect(counts(env.sql)).toEqual([1, 2, 2, 0]);
  expect(env.sql.prepare('SELECT rating,games,wins FROM players ORDER BY id').all()).toEqual([
    { rating: 1016, games: 1, wins: 1 },
    { rating: 984, games: 1, wins: 0 },
  ]);
  await recordMatch(env, { ...match, resultId: 'round-two' });
  expect(counts(env.sql)).toEqual([2, 4, 2, 0]);
});

async function fixture(matchmade = true) {
  const env = database();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1000000);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const jobs = [];
  const storage = {
    get: async () => structuredClone(storage.saved),
    put: async (_, v) => {
      storage.saved = structuredClone(v);
    },
    getAlarm: async () => storage.at ?? null,
    setAlarm: async (at) => {
      storage.at = at;
    },
    deleteAlarm: async () => {
      storage.at = null;
    },
    deleteAll: async () => {
      storage.saved = null;
    },
  };
  async function restore() {
    let ready;
    const room = new Room(
      {
        storage,
        blockConcurrencyWhile: (fn) => {
          ready = fn();
        },
        getWebSockets: () => [],
        waitUntil: (p) => jobs.push(p),
      },
      env,
    );
    await ready;
    vi.spyOn(room, 'sendLive').mockImplementation(() => {});
    return room;
  }
  const room = await restore();
  await room.init({ code: 'ABCDE', size: 2, matchmade, reserved: match.seats });
  for (const pid of ['a', 'b']) room.seatFor(pid, pid, undefined, false);
  async function drain() {
    while (jobs.length) await jobs.shift();
  }
  async function finish() {
    room.startGame();
    room.data.game.winner = 0;
    room.endGame();
    await room.commit();
    await drain();
  }
  async function retry() {
    clock.mockReturnValue(storage.at);
    await (await restore()).alarm();
    await drain();
  }
  return { ...env, storage, finish, retry, clock };
}
it.each(['matches', 'replays', 'ack'])('recovers %s failure after eviction', async (target) => {
  const { sql, DB, finish, retry, storage } = await fixture();
  if (target === 'ack') {
    const batch = DB.batch;
    vi.spyOn(DB, 'batch').mockImplementationOnce(async (statements) => {
      await batch(statements);
      throw Error('ack');
    });
  } else
    sql.exec('CREATE TRIGGER fail BEFORE INSERT ON ' + target + " BEGIN SELECT RAISE(ABORT,'offline'); END");
  await finish();
  expect(storage.at).toBe(1005000);
  const job = storage.saved.pending[0];
  expect(!!job.match).toBe(target !== 'replays');
  expect(!!job.replay).toBe(target === 'replays');
  if (target !== 'ack') sql.exec('DROP TRIGGER fail');
  await retry();
  expect(counts(sql)).toEqual([1, 2, 2, 1]);
  expect(sql.prepare("SELECT games,rating FROM players WHERE id='a'").get()).toEqual({
    games: 1,
    rating: 1016,
  });
  expect(sql.prepare('SELECT expires FROM replays').get().expires).toBe(1000000 + 30 * 86400000);
});
it('keeps private replays off D1', async () => {
  const { sql, finish } = await fixture(false);
  await finish();
  expect(counts(sql)).toEqual([1, 2, 2, 0]);
});

it('retains both rounds through idle cleanup and caps backoff at one hour', async () => {
  const { sql, finish, retry, storage } = await fixture();
  sql.exec("CREATE TRIGGER fail BEFORE INSERT ON matches BEGIN SELECT RAISE(ABORT,'offline'); END");
  await finish();
  await finish();
  expect(counts(sql)).toEqual([0, 0, 0, 2]);
  for (let i = 1; i <= 11; i++) {
    const previous = storage.at;
    await retry();
    expect(storage.at - previous).toBe(Math.min(3600000, 5000 * 2 ** i));
  }
  sql.exec('DROP TRIGGER fail');
  await retry();
  expect(counts(sql)).toEqual([2, 4, 2, 2]);
  await retry();
  expect(storage.saved).toBeNull();
});

it('drops an expired replay instead of renewing its link', async () => {
  const { sql, finish, retry, storage } = await fixture();
  sql.exec("CREATE TRIGGER fail BEFORE INSERT ON replays BEGIN SELECT RAISE(ABORT,'offline'); END");
  await finish();
  sql.exec('DROP TRIGGER fail');
  storage.at += 31 * 86400000;
  await retry();
  expect(counts(sql)).toEqual([1, 2, 2, 0]);
  expect(storage.saved.pending).toBeUndefined();
});
