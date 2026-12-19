import { it, expect } from 'vitest';
import { append, beginReplay, type Replay } from '../src/shared/replay';
import { replayIndex, markerGroups, stats } from '../src/client/replay-model';
import { supported } from '../src/client/recordings';

function example() {
  const r = beginReplay(0, ['A', 'B'], { mode: 'quick', seats: [{ bot: false }, { bot: false }] });
  append(r, { t: 'play', seat: 0, auto: false, a: { type: 'move', x: 4, y: 7 } });
  append(r, { t: 'emote', seat: -1, e: '🔥' });
  append(r, { t: 'throw', seat: 0, s: '🍅', to: 1 });
  append(r, { t: 'control', seat: 1, bot: true });
  append(r, { t: 'play', seat: 1, auto: false, a: { type: 'move', x: 4, y: 1 } });
  append(r, { t: 'control', seat: 1, bot: false });
  append(r, { t: 'out', seat: 0 });
  return r;
}

it('steps between board changes and counts actual moves only', () => {
  const { step, move, states, takeover } = replayIndex(example());
  expect(step(1, 1)).toBe(5);
  expect(step(5, -1)).toBe(1);
  expect(step(3, -1)).toBe(1);
  expect(step(3, 1)).toBe(5);
  expect(step(0, 5)).toBe(7);
  expect(step(7, -5)).toBe(0);
  expect(move.at(-1)).toBe(2);
  expect(takeover[5][1]).toBe(true);
  expect(takeover[6][1]).toBe(false);
  expect(states[7].winner).toBe(1);
});

it('groups nearby markers and filters spectator reactions separately', () => {
  const r = example();
  expect(markerGroups(r, 90, true, true)[0]).toEqual([2, 3, 4]);
  expect(markerGroups(r, 900, true, false).flat()).toEqual([3, 4, 6, 7]);
  expect(markerGroups(r, 900, false, true).flat()).toEqual([4, 6, 7]);
  expect(stats(r)).toMatchObject({ moves: 2, emotes: 1, throws: 1 });
});

it('opens old logs and v2 without exposing the viewer seat', () => {
  const r = example();
  expect(supported(r)).toBe(true);
  expect(r.version).toBe(2);
  expect(r).not.toHaveProperty('seat');
  const legacy: Replay = {
    ...r,
    version: 1,
    info: undefined,
    events: r.events.filter((e) => e.t !== 'control'),
  };
  expect(supported(legacy)).toBe(true);
  expect(replayIndex(legacy).states.at(-1)?.winner).toBe(1);
});
