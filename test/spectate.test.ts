import { describe, expect, it } from 'vitest';
import { MAX_SPECTATORS } from '../src/shared/protocol';
import { EmoteGate, admit } from '../src/shared/spectate';

const base = { seated: false, canSeat: false, watch: false, watchers: 0 };

describe('admit', () => {
  it('gives a returning player their seat, even from a watch link', () => {
    expect(admit({ ...base, seated: true, watch: true, watchers: MAX_SPECTATORS })).toBe('seat');
  });
  it('seats a newcomer when there is a free seat and they did not ask to watch', () => {
    expect(admit({ ...base, canSeat: true })).toBe('seat');
    expect(admit({ ...base, canSeat: true, watch: true })).toBe('watch');
  });
  it('lets people watch a running game or a full room instead of turning them away', () => {
    expect(admit({ ...base })).toBe('watch');
    expect(admit({ ...base, watchers: MAX_SPECTATORS - 1 })).toBe('watch');
  });
  it('caps watchers per room', () => {
    expect(MAX_SPECTATORS).toBe(10);
    expect(admit({ ...base, watchers: MAX_SPECTATORS })).toBe('watch_full');
    expect(admit({ ...base, watch: true, watchers: 3 }, 3)).toBe('watch_full');
  });
});

describe('EmoteGate', () => {
  it('limits each watcher and the whole crowd', () => {
    const g = new EmoteGate(3000, 800);
    expect(g.allow('aaaaaaaa', 0)).toBe(true);
    expect(g.allow('bbbbbbbb', 500)).toBe(false); // crowd limit
    expect(g.allow('bbbbbbbb', 800)).toBe(true);
    expect(g.allow('aaaaaaaa', 2000)).toBe(false); // per-watcher limit
    expect(g.allow('aaaaaaaa', 3000)).toBe(true);
  });
});
