import { afterEach, expect, it, vi } from 'vitest';
import { Matchmaker } from '../src/server/matchmaker';
import { MATCH_FILL_MS } from '../src/shared/protocol';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(ctx, env) {
      this.ctx = ctx;
      this.env = env;
    }
  },
}));
afterEach(() => vi.restoreAllMocks());

it('never fills a team queue with bots', async () => {
  const { add, run, fetch, storage } = setup();
  for (let i = 0; i < 3; i++)add(4, Date.now() - 90000).ticket.battle = true;
  await run(4);
  expect(fetch).not.toHaveBeenCalled();
  expect(storage.at).toBeNull();
  add(4).ticket.battle = true;
  await run(4);
  expect(JSON.parse(fetch.mock.calls[0][1].body).battle).toBe(true);
});

function setup(telegram = {}) {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
  const sockets = [];
  const storage = {
    at: null,
    getAlarm: async () => storage.at,
    setAlarm: async (at) => {
      storage.at = at;
    },
    deleteAlarm: async () => {
      storage.at = null;
    },
  };
  const tasks = [];
  const ctx = { storage, waitUntil: task => tasks.push(task), getWebSockets: (tag) => sockets.filter((ws) => ws.tag === tag) };
  const fetch = vi.fn(async () => new Response('{}'));
  const env = { ...telegram, ROOM: { idFromName: (x) => x, get: () => ({ fetch }) } };
  let mm = new Matchmaker(ctx, env);
  function add(size = 2, since = Date.now()) {
    const pid = 'p' + sockets.length;
    const ws = {
      tag: 'q' + size,
      readyState: WebSocket.OPEN,
      ticket: { size, since, pid, name: pid },
      msgs: [],
      deserializeAttachment() {
        return structuredClone(this.ticket);
      },
      serializeAttachment(t) {
        this.ticket = structuredClone(t);
      },
      send(raw) {
        this.msgs.push(JSON.parse(raw));
      },
      close(code) {
        this.readyState = WebSocket.CLOSED;
        this.code = code;
      },
      matches() {
        return this.msgs.filter((m) => m.t === 'matched');
      },
    };
    sockets.push(ws);
    return ws;
  }
  async function fire() {
    expect(storage.at).toBeGreaterThan(Date.now());
    clock.mockReturnValue(storage.at);
    storage.at = null;
    mm = new Matchmaker(ctx, env);
    await mm.alarm();
  }
  return { tasks, fetch, add, storage, fire, run: (size) => mm.tryMatch(size), drop: (ws) => mm.webSocketClose(ws) };
}

it('edits the same Telegram alert when a hibernated queue fills with bots', async () => {
  const send = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ result: { message_id: 21 } }));
  const { add, run, fire, tasks } = setup({
    TELEGRAM_ENABLED: 'true', TELEGRAM_CHAT_ID: '1', TELEGRAM_BOT_TOKEN: 'fake', TELEGRAM_SITE_URL: 'https://game.example',
  });
  const ws = add(4);
  await run(4);
  await Promise.all(tasks);
  expect(ws.ticket.telegramId).toBe(21);
  await fire();
  await Promise.all(tasks);
  expect(send).toHaveBeenCalledTimes(2);
  expect(JSON.parse(send.mock.calls[1][1].body).message_id).toBe(21);
  expect(ws.matches()).toHaveLength(1);
});

it.each(['503', 'reject'])('keeps both tickets through %s and retries after hibernation', async (kind) => {
  const { fetch, add, storage, fire, run } = setup();
  const a = add(),
    b = add();
  if (kind === '503') fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
  else fetch.mockRejectedValueOnce(new Error('unavailable'));
  await run(2);
  expect(a.matches()).toHaveLength(0);
  expect(b.readyState).toBe(WebSocket.OPEN);
  expect(storage.at - Date.now()).toBe(1000);
  await fire();
  expect(a.matches()).toHaveLength(1);
  expect(b.matches()).toEqual(a.matches());
  expect(storage.at).toBeNull();
});

it('stops at five conflicts instead of starting a sixth attempt immediately', async () => {
  const { fetch, add, run, fire } = setup();
  const a = add();
  add();
  for (let i = 0; i < 5; i++) fetch.mockResolvedValueOnce(new Response(null, { status: 409 }));
  await run(2);
  expect(fetch).toHaveBeenCalledTimes(5);
  expect(a.matches()).toHaveLength(0);
  await fire();
  expect(a.matches()).toHaveLength(1);
});

it('does not hand out stale reservations after a disconnect during init', async () => {
  const { fetch, add, run } = setup();
  const a = add(),
    b = add();
  fetch.mockImplementationOnce(async () => {
    b.close();
    return new Response('{}');
  });
  await run(2);
  expect(a.matches()).toHaveLength(0);
  expect(b.matches()).toHaveLength(0);
  const c = add();
  await run(2);
  expect(a.matches()).toHaveLength(1);
  expect(c.matches()).toEqual(a.matches());
});

it('serializes overlapping attempts for the same tickets', async () => {
  const { fetch, add, run } = setup();
  const a = add();
  add();
  await Promise.all([run(2), run(2)]);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(a.matches()).toHaveLength(1);
});

it('retries a failed partial four-player fill and keeps its original wait time', async () => {
  const { fetch, add, run, fire, storage } = setup();
  const a = add(4, Date.now() - MATCH_FILL_MS);
  fetch.mockResolvedValueOnce(new Response(null, { status: 500 }));
  await run(4);
  expect(a.matches()).toHaveLength(0);
  expect(a.ticket.since).toBe(Date.now() - MATCH_FILL_MS);
  await fire();
  expect(a.matches()).toHaveLength(1);
  expect(storage.at).toBeNull();
});

it('preserves the four-player fill deadline across a two-player retry', async () => {
  const { fetch, add, run, storage, fire } = setup();
  const a = add(4);
  await run(4);
  const fill = storage.at;
  add();
  add();
  fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await run(2);
  expect(storage.at).toBeLessThan(fill);
  await fire();
  expect(storage.at).toBe(fill);
  await fire();
  expect(a.matches()).toHaveLength(1);
});

it('cancels retry when an opponent leaves', async () => {
  const { fetch, add, run, storage, drop } = setup();
  const a = add(),
    b = add();
  fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await run(2);
  await drop(b);
  expect(storage.at).toBeNull();
  expect(a.readyState).toBe(WebSocket.OPEN);
});

it('bounds retries, reports the wait and stops after exhaustion', async () => {
  const { fetch, run, add, fire, storage } = setup();
  const a = add(),
    b = add();
  fetch.mockImplementation(async () => new Response(null, { status: 503 }));
  await run(2);
  for (const delay of [1000, 2000, 4000, 8000, 16000]) {
    expect(storage.at - Date.now()).toBe(delay);
    expect(a.msgs.at(-1).retrying).toBe(true);
    await run(2);
    await fire();
  }
  expect(fetch).toHaveBeenCalledTimes(6);
  expect(storage.at).toBeNull();
  expect([a.code, b.code]).toEqual([1013, 1013]);
  expect(a.matches()).toHaveLength(0);
});

it('does not penalize a new opponent for the previous failure', async () => {
  const { fetch, add, run, drop } = setup();
  const a = add(),
    b = add();
  fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await run(2);
  await drop(b);
  const c = add();
  await run(2);
  expect(a.matches()).toHaveLength(1);
  expect(c.matches()).toEqual(a.matches());
});

it('matches a full four-player queue exactly once after an init error', async () => {
  const { fetch, add, run, fire } = setup();
  const group = [add(4), add(4), add(4), add(4)];
  fetch.mockRejectedValueOnce(new Error('timeout'));
  await run(4);
  await fire();
  for (const ws of group) {
    expect(ws.matches()).toHaveLength(1);
    expect(ws.matches()).toEqual(group[0].matches());
  }
});

it('does not slide an imminent bot-fill alarm when the other queue changes', async () => {
  const { add, run, storage } = setup();
  add(4);
  await run(4);
  const due = storage.at;
  vi.mocked(Date.now).mockReturnValue(due - 100);
  add(2);
  await run(2);
  expect(storage.at).toBe(due);
});

it('refreshes a waiting GM hunt across hibernation and stops it on match or disconnect', async () => {
  const fetch = vi.fn(async () => new Response('{}'));
  const { add, run, fire, drop, tasks, storage } = setup({ PRESENCE: { idFromName: x => x, get: () => ({ fetch }) } });
  const gm = add();
  gm.ticket.hunt = true;
  await run(2);
  await fire();
  add();
  await run(2);
  const again = add();
  again.ticket.hunt = true;
  await run(2);
  await drop(again);
  await Promise.all(tasks);
  expect(fetch.mock.calls.map(([, options]) => options.body)).toEqual(['on', 'on', 'off', 'on', 'off']);
  expect(storage.at).toBeNull();
});
