import { packReplay, unpackReplay, lifetime } from '../src/shared/replay-transfer';
import { replayProof } from '../src/server/replay-proof';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { community } from '../src/server/community';
import { decodePortrait } from '../src/shared/community';
import { communityRecording } from '../src/client/recordings';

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
  const request = (path = '', method = 'GET', token, body) =>
    community(
      new Request('https://local/api/community' + path, {
        method,
        body: JSON.stringify(body),
        headers: token ? { Authorization: 'Bearer ' + token } : {},
      }),
      db,
    );
  return { db, sql, insert, request, key, other };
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

function champion() {
  const events = [];
  function move(seat, x, y) {
    events.push({ t: 'play', seat, ms: events.length, auto: false, a: { type: 'move', x, y } });
  }
  move(0, 4, 7);
  events.push({ t: 'undo', seat: 0, ms: 1, state: { bad: true } });
  for (let i = 1; i <= 8; i++) {
    move(0, 4, 8 - i);
    if (i < 8) move(1, 3, i - 1);
  }
  return {
    version: 2,
    started: Date.now(),
    names: ['Guest', 'Champ'],
    first: 0,
    reactions: 0,
    info: { mode: 'bot', champion: true, seats: [{ bot: false, cos: { hat: 'private' } }, { bot: true }] },
    events,
  };
}

it('round trips Champion links and validates local uploads before writing D1', async () => {
  const { request, sql, key, other } = setup();
  const replay = champion();
  const unpacked = await unpackReplay(await packReplay(replay));
  expect(unpacked.events[1].state.ply).toBe(0);
  expect(JSON.stringify(unpacked)).not.toContain('private');
  const path = '/' + crypto.randomUUID().replace(/^(.{14})4/, '$1b');
  const expires = replay.started + lifetime;
  const upload = (r) => request(path, 'PUT', key, { replay: r, expires });
  for (const r of [
    { ...replay, info: { ...replay.info, champion: false } },
    { ...replay, events: replay.events.slice(0, -1) },
    { ...replay, events: [{ ...replay.events[0], seat: 1 }, ...replay.events] },
  ])
    expect((await upload(r)).ok).toBe(false);
  expect(sql.prepare('SELECT count(*) n FROM replays').get().n).toBe(0);
  expect((await upload(replay)).ok).toBe(true);
  expect((await upload(replay)).ok).toBe(true);
  const { entries } = await (await request()).json();
  expect(entries).toHaveLength(1);
  expect(entries[0].mode).toBe('bot');
  expect((await (await request('/' + entries[0].id)).json()).info.champion).toBe(true);
  expect((await request(path, 'DELETE', other)).ok).toBe(false);
  expect((await request(path, 'DELETE', key)).ok).toBe(true);
  expect(sql.prepare('SELECT count(*) n FROM replays').get().n).toBe(0);
  sql.close();
});

it('keeps recorded Champion looks in links and public reads while dropping unknown fields', async () => {
  const { request, sql, key } = setup();
  const replay = champion();
  const player = {
    hat: 'party', wall: 'candy', dance: 'prism', skin: 'lava', outfit: 'scarf', wings: 'feather',
    pet: 'jellypal', face: 'blush', title: 'leap2', aura: 'volt', trail: 'echo', spawn: 'portal', victory: 'nova',
  };
  const bot = { hat: 'classic', wall: 'classic', dance: 'classic', skin: 'gojo' };
  replay.info.seats[0].cos = { ...player, private: 'hidden' };
  replay.info.seats[1].cos = { ...bot, title: 'invalid', wings: 'invalid' };
  const expected = [{ bot: false, cos: player }, { bot: true, cos: bot }];
  const link = await packReplay(replay);
  const path = '/' + crypto.randomUUID().replace(/^(.{14})4/, '$1b');
  expect((await request(path, 'PUT', key, { replay, expires: replay.started + lifetime, includePortraits: true })).ok).toBe(true);
  replay.info.seats[0].cos.skin = 'holo';
  expect((await unpackReplay(link)).info.seats).toEqual(expected);
  const [entry] = (await (await request()).json()).entries;
  expect(entry.portraits.map(decodePortrait)).toEqual([
    { hat: 'party', wall: 'classic', dance: 'classic', skin: 'lava', outfit: 'scarf', wings: 'feather',
      pet: 'jellypal', face: 'blush', aura: 'volt' }, bot,
  ]);
  const published = await (await request('/' + entry.id)).json();
  expect(published.info.seats).toEqual(expected);
  expect(communityRecording(published, entry.portraits).replay.info.seats).toEqual(expected);
  sql.close();
});

it('accepts Champion dialogue only from the local bot in Share and Publish', async () => {
  const { request, sql, key } = setup();
  const replay = champion();
  const lines = ['Nah, I’d win.', 'Just warming up~', 'Yowaimoo~', 'Can’t reach me~', 'Missed me~'];
  replay.events.unshift(...lines.map((e) => ({ t: 'emote', seat: 1, ms: 0, e })));
  replay.reactions = lines.length;
  const path = '/' + crypto.randomUUID().replace(/^(.{14})4/, '$1b');
  const upload = () => request(path, 'PUT', key, { replay, expires: replay.started + lifetime });
  const first = replay.events[0];
  first.seat = 0;
  expect((await upload()).status).toBe(400);
  first.seat = 1;
  first.e = 'Arbitrary text';
  expect((await upload()).status).toBe(400);
  first.e = lines[0];
  const shared = await unpackReplay(await packReplay(replay));
  expect(shared.events.slice(0, lines.length).map((e) => e.e)).toEqual(lines);
  expect((await upload()).status).toBe(200);
  const [entry] = (await (await request()).json()).entries;
  const published = await (await request('/' + entry.id)).json();
  expect(published.events).toEqual(shared.events);
  sql.close();
});

it('binds online uploads to match, participant, expiry and exact replay including team formation', async () => {
  const { db, sql, key, other, request } = setup();
  const code = crypto.randomUUID();
  const replay = {
    version: 2,
    started: Date.now(),
    first: 0,
    names: ['A', 'B', 'C', 'D'],
    reactions: 0,
    info: { mode: 'friends', formation: 'Parallel', seats: [{ bot: false, cos: { hat: 'starlight-crown', wings: 'starlight-wings', skin: 'gojo', wall: 'candy', trail: 'echo', title: 'private' } }, ...Array(3).fill({ bot: false })] },
    events: [
      { t: 'out', seat: 0, ms: 5 },
      { t: 'out', seat: 1, ms: 10 },
    ],
  };
  const expires = replay.started + lifetime;
  const proof = await replayProof(db, code, key, expires, replay);
  const body = { replay, expires, proof, includePortraits: true };
  const upload = (token, data) => request('/' + code, 'PUT', token, data);
  expect((await upload(other, body)).ok).toBe(false);
  expect((await upload(key, { ...body, expires: expires - 1 })).ok).toBe(false);
  expect((await upload(key, { ...body, replay: { ...replay, first: 1 } })).ok).toBe(false);
  expect((await request('/' + crypto.randomUUID(), 'PUT', key, body)).ok).toBe(false);
  expect((await upload(key, body)).ok).toBe(true);
  const entry = (await (await request()).json()).entries[0];
  expect(entry.team).toBe(true);
  expect(decodePortrait(entry.portraits[0])).toEqual({ hat: 'starlight-crown', wall: 'classic', dance: 'classic', wings: 'starlight-wings', skin: 'gojo' });
  expect(entry.portraits.slice(1)).toEqual([null, null, null]);
  expect(JSON.stringify(entry)).not.toContain('private');
  const published = await (await request('/' + entry.id)).json();
  const watched = communityRecording(published, entry.portraits);
  expect(watched.replay.info.seats.map((seat) => seat.cos)).toEqual(entry.portraits.map(decodePortrait));
  expect(watched.replay.info.formation).toBe('Parallel');
  expect(published.info.seats[0].cos).toBeUndefined();
  expect(communityRecording(published, undefined).replay.info.seats[0].cos).toBeUndefined();
  expect(published.portraits).toEqual(entry.portraits);
  const shared = await unpackReplay(await packReplay(replay));
  expect(shared.info.formation).toBe('Parallel');
  expect(shared.info.seats[0].cos).toEqual({ ...decodePortrait(entry.portraits[0]), wall: 'candy', trail: 'echo' });
  expect(shared.info.seats[1]).toEqual({ bot: false });
  expect((await request('/' + code, 'DELETE', key)).ok).toBe(true);
  expect((await upload(key, { ...body, includeOutfits: true })).ok).toBe(true);
  const [next] = (await (await request()).json()).entries;
  expect((await request('/' + entry.id)).status).toBe(404);
  const direct = await (await request('/' + next.id)).json();
  expect(direct.info.seats).toEqual(shared.info.seats);
  expect(JSON.stringify(direct)).not.toContain('private');
  sql.close();
});
