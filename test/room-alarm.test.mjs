import { afterEach, expect, it, vi } from 'vitest';
import { Room } from '../src/server/room';
import { RECONNECT_MS, TURN_MS } from '../src/shared/protocol';
import { LIVE_REFRESH_MS } from '../src/shared/live';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(ctx) {
      this.ctx = ctx;
    }
  },
}));

it.each(['duel', 'friends', 'rematch', 'late GM', 'offline', 'team', 'four', 'GM wins', 'takeover'])(
  'checks Kingslayer eligibility for %s', async scenario => {
    const { room, d } = await setup(scenario !== 'friends', ['team', 'four'].includes(scenario));
    if (scenario === 'four') d.battle = false;
    d.reserved = Array.from({ length: d.size }, (_, i) => ({ pid: 'p' + i, name: 'p' + i }));
    d.reserved.forEach(({ pid }, i) => room.seatFor(pid, pid, undefined, i === 1 && scenario !== 'late GM', pid));
    if (scenario === 'rematch') d.round = 1;
    room.startGame();
    if (scenario === 'late GM') d.seats[1].gm = true;
    if (scenario === 'offline') d.seats[1].connected = false;
    if (scenario === 'takeover') {
      d.seats[1].connected = false;
      d.seats[1].disconnectedAt = Date.now() - RECONNECT_MS;
      await room.alarm();
      room.seatFor('p1', 'p1', undefined, true, 'p1');
    }
    d.game.winner = scenario === 'GM wins' ? 1 : 0;
    await room.endGame();
    const winners = d.pending[0].match.seats.filter(s => s.contribution?.gmWin);
    expect(winners.map(s => s.pid)).toEqual(scenario === 'duel' ? ['p0'] : []);
  },
);

afterEach(() => vi.restoreAllMocks());

async function setup(matchmade = false, battle = false) {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
  const sockets = [];
  const storage = {
    get: async () => null,
    put: vi.fn(),
    deleteAll: vi.fn(),
    at: null,
    getAlarm: async () => storage.at,
    setAlarm: async (at) => {
      storage.at = at;
    },
    deleteAlarm: async () => {
      storage.at = null;
    },
  };
  let ready;
  const room = new Room(
    {
      storage,
      blockConcurrencyWhile: (fn) => {
        ready = fn();
      },
      getWebSockets: (tag) => sockets.filter((ws) => !tag || tag === ws.tag),
    },
    {},
  );
  await ready;
  const live = vi.spyOn(room, 'sendLive').mockImplementation(() => {});
  await room.init({ code: 'ABCDE', size: battle ? 4 : 2, matchmade, battle });
  const d = room.data;
  function connect(pid) {
    room.seatFor(pid, pid, undefined, false);
    const ws = {
      tag: pid,
      readyState: WebSocket.OPEN,
      send: vi.fn(),
      deserializeAttachment: () => ({ pid }),
      close() {
        this.readyState = WebSocket.CLOSED;
      },
    };
    sockets.push(ws);
    return ws;
  }
  function play() {
    connect('a');
    connect('b');
    room.startGame();
  }
  async function fire() {
    storage.at = null;
    await room.alarm();
  }
  return { room, d, clock, sockets, storage, live, connect, play, fire };
}

it('enforces team lobby permissions and keeps private pings out of public state', async () => {
  const { room, d, connect, sockets } = await setup(false, true);
  const a = connect('a'), b = connect('b');
  const send = (ws, m) => room.webSocketMessage(ws, JSON.stringify(m));
  await send(a, { t: 'addBot', seat: 3, level: 'medium' });
  await send(a, { t: 'start' });
  expect(d.phase).toBe('lobby');
  expect(d.seats[3]).toBeNull();
  await send(b, { t: 'formation', choice: 'Parallel' });
  expect(d.battle).toBe('Opposite');
  const c = connect('c'), e = connect('d');
  await send(a, { t: 'swap', to: 2 });
  await send(b, { t: 'answer', yes: true });
  expect(d.hostSeat).toBe(0);
  await send(c, { t: 'answer', yes: true });
  expect(d.hostSeat).toBe(2);
  await send(a, { t: 'formation', choice: 'Parallel' });
  await send(a, { t: 'start' });
  expect(d.seats.map(s => s.pid)).toEqual(['a', 'd', 'c', 'b']);
  const spec = { tag: '~spec', send: vi.fn(), deserializeAttachment: () => ({ spectator: true }) };
  sockets.push(spec);
  for (const ws of sockets) ws.send.mockClear();
  await send(a, { t: 'mark', target: { type: 'pawn', seat: 3 } });
  expect(a.send).toHaveBeenCalledOnce();
  expect(e.send).toHaveBeenCalledOnce();
  for (const ws of [b, c, spec]) expect(ws.send).not.toHaveBeenCalled();
  expect(room.view()).not.toHaveProperty('marks');
  expect(d.replay.events).toHaveLength(0);
  room.applyAndBroadcast(0, { type: 'move', x: 6, y: 7 }, false);
  expect(d.marks).toHaveLength(1);
  room.applyAndBroadcast(1, { type: 'move', x: 2, y: 7 }, false);
  expect(d.marks).toHaveLength(0);
});
it('resolves Random once and preserves teams and formation on rematch', async () => {
  const { room, d, connect } = await setup(false, true);
  ['a', 'b', 'c', 'd'].forEach(connect);
  d.battle = 'Random';
  room.startGame();
  const f = d.game.formation, order = d.seats.map(s => s.pid);
  expect(['Opposite', 'Adjacent', 'Parallel']).toContain(f);
  d.phase = 'ended';
  for (let i = 0; i < 4; i++)await room.onRematch(i);
  expect(d.game.formation).toBe(f);
  expect(d.game.turn).toBe(1);
  expect(d.seats.map(s => s.pid)).toEqual(order);
});

it.each(['lobby', 'ended'])(
  'stops idle alarms in occupied %s and cleans up after disconnect',
  async (phase) => {
    const { room, d, clock, storage, sockets, connect, fire } = await setup();
    const player = connect('a');
    d.phase = phase;
    clock.mockReturnValue(Date.now() + 601_000);
    await room.commit();
    storage.put.mockClear();
    for (let second = 0; second < 60 && storage.at !== null; second++) {
      clock.mockReturnValue(storage.at);
      await fire();
    }
    expect(storage.put.mock.calls.length).toBe(0);
    expect(storage.at).toBeNull();
    sockets.push({ tag: '~spec', readyState: WebSocket.OPEN, send: vi.fn(), close: vi.fn() });
    await room.onSocketGone(player);
    expect(storage.at).toBeGreaterThan(Date.now());
    clock.mockReturnValue(storage.at);
    await fire();
    expect(storage.deleteAll).toHaveBeenCalledOnce();
  },
);

it('lists new room-code games by default and lets the host opt out', async () => {
  const { room, connect } = await setup(false);
  const host = connect('a');
  expect(room.isPublic()).toBe(true);
  await room.onListed(host, 0, false);
  expect(room.isPublic()).toBe(false);
});

it.each([true, false])('initializes the first alarm without a socket (matchmade=%s)', async (matchmade) => {
  const { d, clock, storage, fire } = await setup(matchmade);
  expect(storage.at).toBe(matchmade ? d.joinDeadline : Date.now() + 601_000);
  clock.mockReturnValue(storage.at);
  await fire();
  expect(storage.deleteAll).toHaveBeenCalledOnce();
});

it('keeps a human deadline on another seat takeover', async () => {
  const { d, play, fire } = await setup();
  play();
  d.turnDeadline = Date.now() + 5000;
  Object.assign(d.seats[1], { connected: false, disconnectedAt: Date.now() - RECONNECT_MS });
  await fire();
  expect(d.seats[1].takeover).toBe(true);
  expect(d.turnDeadline - Date.now()).toBe(5000);
});

it('reschedules only when the returning player owns the turn', async () => {
  const { d, room, play } = await setup();
  play();
  d.turnDeadline = Date.now() + 5000;
  Object.assign(d.seats[1], { bot: true, takeover: true });
  room.seatFor('b', 'b', undefined, false);
  expect(d.turnDeadline - Date.now()).toBe(5000);
  Object.assign(d.seats[0], { bot: true, takeover: true });
  d.botAt = Date.now() + 500;
  room.seatFor('a', 'a', undefined, false);
  expect(d.botAt).toBeNull();
  expect(d.turnDeadline - Date.now()).toBe(TURN_MS);
});

it('keeps the remaining time after an undo vote expires', async () => {
  const { d, play, fire } = await setup();
  play();
  d.undo = { seat: 1, deadline: Date.now(), turnLeft: 12000, voters: [0], yes: [] };
  d.turnDeadline = null;
  await fire();
  expect(d.undo).toBeNull();
  expect(d.turnDeadline - Date.now()).toBe(12000);
});

it('refreshes Live Games on active turns without an extra timer', async () => {
  const { room, d, clock, live, play } = await setup();
  d.listed = true;
  play();
  for (let k = 0; k < 6; k++) {
    clock.mockReturnValue(Date.now() + LIVE_REFRESH_MS / 6);
    const seat = d.game.turn;
    await room.onAction(null, seat, { type: 'move', x: 4, y: seat === 0 ? 7 - k / 2 : (k + 1) / 2 }, k);
  }
  expect(live.mock.calls.length).toBe(2);
  expect(live.mock.lastCall[0].game.ply).toBe(6);
});

it('keeps the join alarm when a matchmade lobby has one player', async () => {
  const { room, d, connect, storage, clock, fire } = await setup(true);
  d.reserved = [
    { pid: 'a', name: 'a' },
    { pid: 'b', name: 'b' },
  ];
  connect('a');
  await room.commit();
  expect(storage.at).toBe(d.joinDeadline);
  clock.mockReturnValue(storage.at);
  await fire();
  expect(d.phase).toBe('playing');
  expect(d.seats[1].bot).toBe(true);
  expect(storage.at).toBe(Date.now() + TURN_MS);
});

it('leaves a pending bot move alone when another seat times out offline', async () => {
  const { d, room, connect, fire } = await setup();
  d.size = 4;
  d.seats = Array(4).fill(null);
  for (const pid of ['a', 'b', 'c', 'd']) connect(pid);
  room.startGame();
  d.seats[0].bot = true;
  d.turnDeadline = null;
  d.botAt = Date.now() + 5000;
  Object.assign(d.seats[1], { connected: false, disconnectedAt: Date.now() - RECONNECT_MS });
  await fire();
  expect(d.botAt).toBe(Date.now() + 5000);
  expect(d.game.ply).toBe(0);
});

it('only resets the clock on forfeit if the active player changes', async () => {
  const { d, room, connect } = await setup();
  d.size = 4;
  d.seats = Array(4).fill(null);
  for (const pid of ['a', 'b', 'c', 'd']) connect(pid);
  room.startGame();
  d.turnDeadline = Date.now() + 5000;
  room.forfeitSeat(1);
  expect(d.turnDeadline).toBe(Date.now() + 5000);
  room.forfeitSeat(0);
  expect(d.game.turn).toBe(2);
  expect(d.turnDeadline).toBe(Date.now() + TURN_MS);
});
