import { expect, it, vi } from 'vitest';
import { Presence } from '../src/server/presence';
import { active } from '../src/shared/broadcast';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(ctx) { this.ctx = ctx; }
  },
}));
vi.mock('../src/shared/gm', () => ({ isGmSecret: async key => key === 'test-only' }));

it('protects GM edits and keeps independent channels across hibernation', async () => {
  const store = new Map();
  const ctx = { storage: { sql: { exec: () => [] }, kv: { get: k => store.get(k), put: (k,v) => store.set(k,v) } } };
  const post = (data, key = 'test-only') => new Presence(ctx, {}).fetch(new Request('https://presence/', {
    method: 'POST', headers: { 'X-GM-Key': key },
    body: JSON.stringify({ action: 'broadcast', minutes: 5, ...data }),
  }));
  const m = { channel: 'marquee', value: ' hi ' };
  expect((await post(m, 'invalid')).status).toBe(403);
  expect(store.size).toBe(0);
  for (const invalid of [{value:'x'.repeat(121)}, {value:' '}, {minutes:1}, {channel:'official', value:'constructor'}]) {
    expect((await post({ ...m, ...invalid })).status).toBe(400);
  }
  const first = (await (await post(m)).json()).bulletin.marquee;
  expect(first.value).toBe('hi');
  const both = (await (await post({ channel: 'official', value: 'event', minutes: 15, huntUntil: 9999999999999 })).json()).bulletin;
  expect(both.huntUntil).toBeUndefined();
  expect(active(both, first.expiresAt)).toEqual({ official: both.official });
  expect((await post({ channel: 'marquee', stop: 'old' })).status).toBe(400);
  expect((await (await post({ channel: 'marquee', stop: first.id })).json()).bulletin).toEqual({ official: both.official });
});
