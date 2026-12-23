import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it, vi } from 'vitest';
import { badgeApi, badgePlayer, verifiedRewards } from '../src/server/achievements';
import { hallOfFame, leaderboard, recordMatch } from '../src/server/db';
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
        all: () => ({ results: stmt.all() }),
        bind(...values) {
          const args = query.includes('?1')
            ? [Object.fromEntries(values.map((v, i) => ['?' + (i + 1), v]))]
            : values;
          return {
            all: () => ({ results: stmt.all(...args) }),
            first: async () => stmt.get(...args),
            run: async () => stmt.run(...args),
          };
        },
      };
    },
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = [];
        // Synchronous SQLite batches model D1 serializing concurrent transactions.
        for (const stmt of statements) results.push(stmt.all());
        sql.exec('COMMIT');
        return results;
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
it('counts both teammates without changing Elo even on a retried write', async () => {
  const { DB, sql } = database();
  const result = { ...match, size: 4, seats: ['a', 'b', 'c', 'd'].map(pid => ({ pid, name: pid, bot: false })), winners: [0, 2] };
  await recordMatch({ DB }, result);
  await recordMatch({ DB }, result);
  expect(sql.prepare('SELECT games,wins,rating FROM players ORDER BY id').all()).toEqual([1, 0, 1, 0].map(wins => ({ games: 1, wins, rating: 1000 })));
  sql.close();
});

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
    await room.endGame();
    await room.commit();
    await drain();
  }
  async function retry() {
    clock.mockReturnValue(storage.at);
    await (await restore()).alarm();
    await drain();
  }
  return { ...env, storage, finish, retry, clock, room, drain };
}
it.each(['matches', 'ack'])('recovers %s failure after eviction', async (target) => {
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
  expect(!!job.match).toBe(true);
  expect(!!job.replay).toBe(false);
  if (target !== 'ack') sql.exec('DROP TRIGGER fail');
  await retry();
  expect(counts(sql)).toEqual([1, 2, 2, 0]);
  expect(sql.prepare("SELECT games,rating FROM players WHERE id='a'").get()).toEqual({
    games: 1,
    rating: 1016,
  });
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
  expect(counts(sql)).toEqual([0, 0, 0, 0]);
  for (let i = 1; i <= 11; i++) {
    const previous = storage.at;
    await retry();
    expect(storage.at - previous).toBe(Math.min(3600000, 5000 * 2 ** i));
  }
  sql.exec('DROP TRIGGER fail');
  await retry();
  expect(counts(sql)).toEqual([2, 4, 2, 0]);
  await retry();
  expect(storage.saved).toBeNull();
});

it('does not archive an unpublished Quick Match', async () => {
  const {sql,finish} = await fixture();
  await finish();
  expect(counts(sql)).toEqual([1,2,2,0]);
});

function badgeMatch(round, walls, jumps, wallless = false) {
  return {
    ...match, resultId: round,
    seats: [{ ...match.seats[0], contribution: { player: 'device', walls, jumps, wallless } }, match.seats[1]],
  };
}
it('commits exactly one contribution and claim under simultaneous retries and rematches', async () => {
  const env = database();
  const totals = () => env.sql.prepare('SELECT walls, jumps, wallless FROM achievement_totals').get();
  for (let i = 0; i < 49; i++) await recordMatch(env, badgeMatch('r' + i, 10, 1));
  const last = badgeMatch('r49', 10, 1);
  const claims = await Promise.all([recordMatch(env, last), recordMatch(env, last)]);
  expect(claims.flat()).toHaveLength(1);
  expect(claims.flat()[0].ids.sort()).toEqual(['architect', 'leap']);
  expect(totals()).toEqual({ walls: 500, jumps: 50, wallless: 0 });
  expect(await recordMatch(env, badgeMatch('r50', 0, 0, true))).toEqual([
    { player: 'device', pid: 'a', ids: ['warrior'] },
  ]);
  expect(await recordMatch(env, badgeMatch('r51', 0, 0, true))).toEqual([]);
  expect(totals()).toEqual({ walls: 500, jumps: 50, wallless: 2 });
  expect(env.sql.prepare('SELECT count(*) n FROM achievement_claims').get().n).toBe(3);
  expect(env.sql.prepare('SELECT count(*) n FROM achievement_contributions').get().n).toBe(52);
});
it('rolls back a badge failure and recovers a lost acknowledgement after eviction', async () => {
  const { room, sql, DB, finish, retry } = await fixture();
  room.data.seats[0].badgeKey = 'device';
  sql.exec("CREATE TRIGGER fail BEFORE INSERT ON achievement_claims BEGIN SELECT RAISE(ABORT,'offline'); END");
  await finish();
  expect(counts(sql)).toEqual([0, 0, 0, 0]);
  expect(sql.prepare('SELECT * FROM achievement_totals').get()).toBeUndefined();
  sql.exec('DROP TRIGGER fail');
  const batch = DB.batch;
  vi.spyOn(DB, 'batch').mockImplementationOnce(async statements => {
    await batch(statements);
    throw Error('lost ack');
  });
  await retry();
  await retry();
  expect(sql.prepare('SELECT wallless FROM achievement_totals').get().wallless).toBe(1);
  expect(sql.prepare('SELECT count(*) n FROM achievement_claims').get().n).toBe(1);
  expect(counts(sql)).toEqual([1, 2, 2, 0]);
});
it('counts manual jumps including diagonal ones, reverses undo and ignores bot and auto actions', async () => {
  const { room } = await fixture(false);
  room.data.seats[0].badgeKey = 'device';
  room.startGame();
  const d = room.data;
  d.game.pawns[1].y = 7;
  await room.applyAndBroadcast(0, { type: 'move', x: 4, y: 6 }, false);
  expect(d.counters[0].jumps).toBe(1);
  room.doUndo(0);
  expect(d.counters[0].jumps).toBe(0);
  d.game.pawns[0].y = 1;
  d.game.pawns[1].y = 0;
  await room.applyAndBroadcast(0, { type: 'move', x: 3, y: 0 }, false);
  expect(d.pending[0].match.seats[0].contribution.jumps).toBe(1);
  room.startGame();
  d.game.pawns[0].y = 1;
  await room.applyAndBroadcast(1, { type: 'move', x: 4, y: 2 }, true);
  d.seats[0].bot = true;
  d.seats[0].takeover = true;
  await room.applyAndBroadcast(0, { type: 'wall', x: 4, y: 3, o: 'h' }, false);
  expect(d.counters).toEqual([{ walls: 0, jumps: 0 }, { walls: 0, jumps: 0 }]);
  await room.endGame();
  expect(d.pending[1].match.seats[0].contribution).toBeUndefined();
});
it('never transfers a live round to a different browser on reconnect', async () => {
  const { room } = await fixture(false);
  room.seatFor('a', 'a', undefined, false, 'first');
  room.startGame();
  room.seatFor('a', 'a', undefined, false, 'first');
  expect(room.data.owners[0]).toBe('first');
  room.seatFor('a', 'a', undefined, false, 'other');
  await room.forfeitSeat(1);
  expect(room.data.pending[0].match.seats[0].contribution).toBeUndefined();
});
it('requires both the badge cookie and guest ID and keeps progress private', async () => {
  const env = database();
  const url = 'https://local.test/api/achievements?pid=guest-123';
  const session = await badgeApi(new Request(url, { method: 'POST' }), env.DB);
  const header = session.headers.get('set-cookie');
  expect(header).toContain('HttpOnly');
  const cookie = header.split(';')[0];
  const req = new Request(url, { headers: { cookie } });
  const m = badgeMatch('round', 0, 1, true);
  m.seats[0].contribution.player = await badgePlayer(req, 'guest-123');
  await recordMatch(env, m);
  const result = await badgeApi(req, env.DB);
  expect(result.headers.get('cache-control')).toContain('no-store');
  expect(await result.json()).toEqual({ walls: 0, jumps: 1, wallless: 1, earned: ['warrior'] });
  for (const other of [new Request(url), new Request(url + '4', { headers: { cookie } })]) {
    expect((await (await badgeApi(other, env.DB)).json()).earned).toEqual([]);
  }
});

it('claims the entire Kingslayer set once, independently of wallless wins', async () => {
  const env = database();
  const match = badgeMatch('duel', 1, 0);
  match.seats[0].contribution.gmWin = true;
  const [award] = await recordMatch(env, match);
  expect(award.ids.sort()).toEqual(['gm-slayer', 'kingslayer', 'royal-tyrant']);
  expect(await recordMatch(env, match)).toEqual([]);
  expect(await recordMatch(env, { ...match, resultId: 'second' })).toEqual([]);
  const params = new URLSearchParams('title=gm-slayer&pet=royal-tyrant');
  expect(await verifiedRewards(env.DB, 'device', params)).toEqual({ title: 'gm-slayer', pet: 'royal-tyrant' });
  expect(await verifiedRewards(env.DB, 'other', params)).toEqual({});
});

it('grants each tier once, checks private ownership and backfills existing totals', async () => {
  const env = database();
  const params = new URLSearchParams('title=warrior2&pet=warrior3');
  for (let i = 0; i < 5; i++) await recordMatch(env, badgeMatch('tier' + i, 0, 0, true));
  expect(await verifiedRewards(env.DB, 'device', params)).toEqual({ title: 'warrior2' });
  for (let i = 5; i < 9; i++) await recordMatch(env, badgeMatch('tier' + i, 0, 0, true));
  const last = badgeMatch('tier9', 1500, 150, true);
  const [award] = await recordMatch(env, last);
  expect(award.ids.sort()).toEqual(['architect', 'architect2', 'architect3', 'leap', 'leap2', 'leap3', 'warrior3']);
  expect(await recordMatch(env, last)).toEqual([]);
  expect(await verifiedRewards(env.DB, 'other', params)).toEqual({});
  expect(await verifiedRewards(env.DB, 'device', new URLSearchParams('title=warrior3&pet=warrior2'))).toEqual({});
  env.sql.exec("DELETE FROM achievement_claims WHERE achievement_id GLOB '*[23]'");
  const migration = readFileSync('migrations/0006_wardrobe_rewards.sql', 'utf8');
  env.sql.exec(migration);
  env.sql.exec(migration);
  expect(env.sql.prepare('SELECT COUNT(*) AS n FROM achievement_claims').get().n).toBe(9);
  expect(await verifiedRewards(env.DB, 'device', params)).toEqual({ title: 'warrior2', pet: 'warrior3' });
  env.sql.close();
});

it('ranks online results once, skips short games and expires missing UTC days', async () => {
  const { DB, sql } = database();
  const day = 86400000;
  const play = (id, d, plies = 9) => recordMatch({ DB }, { ...match, resultId: id, endedAt: day * d, plies });
  await play('short', 1, 4);
  expect((await hallOfFame({ DB }, day)).level).toBeNull();
  await play('one', 2);
  await play('one', 2);
  await play('two', 2);
  await play('three', 3);
  expect(sql.prepare("SELECT online_xp, streak FROM players WHERE id='a'").get()).toEqual({ online_xp: 180, streak: 2 });
  expect((await hallOfFame({ DB }, day * 4)).streak.value).toBe(2);
  expect((await hallOfFame({ DB }, day * 5)).streak).toBeNull();
  await play('five', 5);
  expect((await hallOfFame({ DB }, day * 5)).streak.value).toBe(1);
  sql.close();
});

it('excludes a verified GM from all public winners even after returning without GM mode', async () => {
  const { DB, sql } = database();
  await recordMatch({ DB }, { ...match, seats: [{ ...match.seats[0], gm: true }, match.seats[1]] });
  await recordMatch({ DB }, { ...match, resultId: 'next' });
  expect((await leaderboard({ DB })).map(row => row.name)).toEqual(['b']);
  const hall = await hallOfFame({ DB }, 2);
  expect(Object.values(hall).map(row => row.name)).toEqual(['b', 'b', 'b']);
  expect(hall.level.value).toBe(2);
  sql.close();
});

it('keeps the outfit public but restricts all three export controls to the original badge session', async () => {
  const { DB, sql } = database();
  const first = badgeMatch('first', 0, 0);
  first.seats[0].outfit = { hat: 'wizard', wings: 'feather', skin: 'lava' };
  await recordMatch({ DB }, first);
  const publicHall = await hallOfFame({ DB }, 2);
  expect(JSON.stringify(publicHall)).not.toContain('device');
  for (const winner of Object.values(publicHall)) {
    expect(winner.mine).toBeUndefined();
    expect(winner.outfit).toMatchObject(first.seats[0].outfit);
  }
  const other = badgeMatch('next-session', 0, 0);
  other.seats[0].contribution.player = 'other';
  await recordMatch({ DB }, other);
  const owner = await hallOfFame({ DB }, 2, 'device');
  const viewer = await hallOfFame({ DB }, 2, 'other');
  for (const category of ['champion', 'level', 'streak']) {
    expect(owner[category].mine).toBe(true);
    expect(viewer[category].mine).toBeUndefined();
  }
  sql.close();
});

it('joins late UTC days across multiple gaps without crediting repeats or short games', async () => {
  const env = database();
  const play = (day, id = String(day), plies = 9) => recordMatch(env, {
    ...match, resultId: id, endedAt: day * 86400000, plies,
  });
  for (const day of [1, 3, 2]) await play(day);
  const current = () => env.sql.prepare("SELECT streak,play_day FROM players WHERE id='a'").get();
  expect(current()).toEqual({ streak: 3, play_day: 3 });
  for (const day of [7, 8, 5, 4, 5]) await play(day);
  await play(6, 'short', 2);
  expect(current()).toEqual({ streak: 2, play_day: 8 });
  await play(6);
  await play(6);
  await play(8, 'another');
  expect(current()).toEqual({ streak: 8, play_day: 8 });
  expect(env.sql.prepare('SELECT COUNT(*) n FROM hall_days').get().n).toBe(16);
  env.sql.close();
});

it('recovers card controls after cookie loss without granting badge access', async () => {
  const env = database();
  const url = 'https://local.test/api/achievements?pid=guest-123';
  const session = await badgeApi(new Request(url, { method: 'POST' }), env.DB);
  const proof = session.headers.get('X-Hall-Proof');
  const cookie = session.headers.get('Set-Cookie').split(';')[0];
  const owner = await badgePlayer(new Request(url, { headers: { cookie } }), 'guest-123');
  expect(proof).toBeTruthy();
  expect(proof).not.toBe(owner);
  const round = badgeMatch('recover', 1, 0);
  round.seats[0].contribution.player = owner;
  await recordMatch(env, round);
  expect((await hallOfFame(env, 2, undefined, 'level', proof)).level.mine).toBe(true);
  expect((await hallOfFame(env, 2, undefined, 'level', 'invalid')).level.mine).toBeUndefined();
  const other = await badgeApi(new Request(url, { method: 'POST' }), env.DB);
  expect((await hallOfFame(env, 2, undefined, 'level', other.headers.get('X-Hall-Proof'))).level.mine).toBeUndefined();
  expect(await badgePlayer(new Request(url, { headers: { 'X-Hall-Proof': proof } }), 'guest-123')).toBeUndefined();
  env.sql.close();
});

it('upgrades pre-Hall profiles without replacing rating or inventing XP', () => {
  const db = new DatabaseSync(':memory:');
  for (const file of readdirSync('migrations').filter(f => f.endsWith('.sql') && f < '0008').sort()) {
    db.exec(readFileSync('migrations/' + file, 'utf8'));
  }
  db.exec("INSERT INTO players VALUES ('legacy','Legacy',1200,10,7,1,2)");
  db.exec(readFileSync('migrations/0008_hall_of_fame.sql', 'utf8'));
  db.exec(readFileSync('migrations/0009_hall_owner.sql', 'utf8'));
  db.exec(`
    INSERT INTO players(id,name,created_at,updated_at,play_day,streak) VALUES ('winner','Hero',1,2,9,3);
    INSERT INTO matches(id,room_code,size,matchmade,winner_seat,plies,players,started_at,ended_at,result_id)
      VALUES (1,'ABCDE',2,1,1,10,'[]',1,2,'legacy-duel');
    INSERT INTO match_players VALUES (1,'legacy',0,0,-16),(1,'winner',1,1,16);
    INSERT INTO achievement_claims VALUES ('private','kingslayer',1,2);
  `);
  db.exec(readFileSync('migrations/0010_hall_history.sql', 'utf8'));
  expect(db.prepare('SELECT id FROM players WHERE is_gm=1').all()).toEqual([{ id: 'legacy' }]);
  expect(db.prepare('SELECT day FROM hall_days ORDER BY day').all()).toEqual([{ day: 7 }, { day: 8 }, { day: 9 }]);
  expect(db.prepare("SELECT name FROM sqlite_master WHERE name='players_rating'").get()).toBeUndefined();
  expect(db.prepare("SELECT rating,online_xp,streak FROM players WHERE id='legacy'").get()).toEqual({ rating: 1200, online_xp: 0, streak: 0 });
  db.close();
});
