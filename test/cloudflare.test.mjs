import { afterEach, expect, it, vi } from 'vitest';
import worker, { Room } from '../src/server/index';
import { hallHeaders, rememberHallProof } from '../src/client/hall-access';
import { RoomConnection } from '../src/client/net';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(ctx) {
      this.ctx = ctx;
    }
  },
}));
vi.mock('../src/client/guest', () => ({ guest: () => ({ id: 'test-user', name: 'A' }) }));
vi.mock('../src/client/progress', () => ({
  equipped: () => ({ hat: 'classic', wall: 'classic', dance: 'levitate', skin: 'gojo', aura: 'orbit-blue' }),
  gmProof: () => null,
}));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('routes 144 idle client heartbeats per hour through the runtime auto-response', () => {
  vi.useFakeTimers();
  let pair;
  vi.stubGlobal(
    'WebSocketRequestResponsePair',
    class {
      constructor(request, response) {
        Object.assign(this, { request, response });
      }
    },
  );
  new Room(
    {
      blockConcurrencyWhile: (fn) => fn(),
      storage: { get: async () => null },
      setWebSocketAutoResponse: (p) => {
        pair = p;
      },
    },
    {},
  );
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('location', { protocol: 'https:', host: 'example.org' });
  const frames = [];
  vi.stubGlobal(
    'WebSocket',
    class {
      constructor(url) {
        this.url = url;
      }
      static OPEN = 1;
      readyState = 1;
      send(raw) {
        frames.push(raw);
      }
    },
  );
  const connection = new RoomConnection('ABCDE');
  expect(new URL(connection.ws.url).searchParams.get('fx')).toBe('145000');
  connection.ws.onopen();
  vi.advanceTimersByTime(3600000);
  expect(frames).toHaveLength(144);
  expect(frames.filter((frame) => frame !== pair?.request).length).toBe(0);
  expect(JSON.parse(pair.response)).toEqual({ t: 'pong' });
  connection.send({ t: 'start' });
  expect(frames.at(-1)).not.toBe(pair.request);
});

function setup() {
  vi.useFakeTimers();
  const entries = new Map();
  const cache = {
    match: vi.fn(async (key) => {
      const entry = entries.get(key.url);
      if (entry && entry.until > Date.now()) return entry.res.clone();
    }),
    put: vi.fn(async (key, res) => {
      const seconds = Number(res.headers.get('cache-control').match(/max-age=(\d+)/)[1]);
      entries.set(key.url, { res, until: Date.now() + seconds * 1000 });
    }),
  };
  vi.stubGlobal('caches', { default: cache });
  const all = vi.fn(async () => ({ results: [{ name: 'A', rating: 1000 }] }));
  const first = vi.fn(async () => null);
  const batch = vi.fn(async () => Array.from({ length: 4 }, () => ({ results: [] })));
  const env = { DB: { batch, prepare: () => ({ all, bind: () => ({ first }) }) } };
  async function get(path = '/api/leaderboard') {
    const work = [];
    const response = await worker.fetch(new Request('https://example.org' + path), env, {
      waitUntil: (p) => work.push(p),
    });
    await Promise.all(work);
    return response;
  }
  return { cache, all, first, get, batch };
}
it('serves 20 sequential public reads with one D1 query then refreshes after 30 seconds', async () => {
  const { get, all } = setup();
  for (let i = 0; i < 20; i++) {
    const r = await get('/api/leaderboard?view=' + i);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toEqual([{ name: 'A', rating: 1000 }]);
  }
  expect(all.mock.calls.length).toBe(1);
  vi.advanceTimersByTime(30000);
  await get();
  expect(all).toHaveBeenCalledTimes(2);
});
it('does not cache D1 errors or profile and replay responses', async () => {
  const { get, cache, all, first } = setup();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  all.mockRejectedValueOnce(Error('offline'));
  expect((await get()).status).toBe(500);
  expect(cache.put).not.toHaveBeenCalled();
  expect((await get()).status).toBe(200);
  cache.match.mockClear();
  cache.put.mockClear();
  await get('/api/profile/guest-123456');
  await get('/api/replays/' + 'a'.repeat(36));
  expect(first).toHaveBeenCalledTimes(2);
  expect(cache.match).not.toHaveBeenCalled();
  expect(cache.put).not.toHaveBeenCalled();
});
it('keeps the leaderboard available during cache failures', async () => {
  const { cache, get } = setup();
  cache.match.mockRejectedValue(Error('read'));
  cache.put.mockRejectedValue(Error('write'));
  expect((await get()).status).toBe(200);
});

it('retains the first card proof across cookie renewal and isolates guest IDs', () => {
  const values = new Map();
  vi.stubGlobal('localStorage', { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) });
  for (const token of ['original', 'renewed']) {
    rememberHallProof('guest-one', new Response(null, { status: 204, headers: { 'X-Hall-Proof': token } }));
  }
  expect(hallHeaders('guest-one').get('X-Hall-Proof')).toBe('original');
  expect(hallHeaders('guest-two').has('X-Hall-Proof')).toBe(false);
});

it('bypasses public cache for card ownership and rejects unknown categories', async () => {
  const { get, cache, batch } = setup();
  const path = '/api/hall-of-fame?pid=guest-123456&card=';
  expect((await get(path + 'unknown')).status).toBe(400);
  const response = await get(path + 'champion');
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.json()).toEqual({ entry: null, now: Date.now() });
  expect(batch).toHaveBeenCalledTimes(1);
  await get(path + 'level');
  await get(path + 'streak');
  expect(batch.mock.calls.map(([queries]) => queries.length)).toEqual([1, 1, 2]);
  expect(cache.match).not.toHaveBeenCalled();
  expect(cache.put).not.toHaveBeenCalled();
});

it('shares a 15-minute Hall snapshot across query strings', async () => {
  const { get, batch } = setup();
  const path = '/api/hall-of-fame';
  const response = await get(path);
  expect(response.headers.get('cache-control')).toBe('public, max-age=900');
  expect(response.headers.get('X-Hall-At')).toBe(String(Date.now()));
  expect(await response.json()).toEqual({ champion: null, level: null, streak: null });
  vi.advanceTimersByTime(899999);
  await get(path + '?ignored=1');
  expect(batch).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  await get(path);
  expect(batch).toHaveBeenCalledTimes(2);
});
