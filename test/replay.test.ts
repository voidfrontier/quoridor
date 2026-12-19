import { expect, it } from 'vitest';
import { append, beginReplay, frames } from '../src/shared/replay';
import { newGame } from '../src/shared/rules';

it('preserves rematch opener, undo, forfeit and earlier frames', () => {
  const r = beginReplay(1, ['a', 'b']);
  append(r, { t: 'play', seat: 1, auto: true, a: { type: 'wall', o: 'h', x: 2, y: 3 } });
  const before = newGame(2);
  before.turn = 1;
  append(r, { t: 'undo', seat: 1, state: before });
  append(r, { t: 'out', seat: 1 });
  const result = frames(JSON.parse(JSON.stringify(r)));
  expect(result[0]).toEqual(before);
  expect(result[1].walls).toHaveLength(1);
  expect(result[2]).toEqual(before);
  expect(result[3].winner).toBe(0);
});

it('caps reactions without dropping moves or exposing watcher names', () => {
  const r = beginReplay(0, ['a', 'b', 'c', 'd']);
  const shot = { t: 'throw', seat: -1, name: 'watcher', s: '🍅', to: 0 } as const;
  for (let i = 0; i < 125; i++) append(r, shot);
  append(r, { t: 'play', seat: 0, auto: false, a: { type: 'move', x: 4, y: 7 } });
  expect(JSON.stringify(r)).not.toContain('watcher');
  expect(r.events.length).toBe(121);
  expect(frames(r).at(-1)?.pawns[0].y).toBe(7);
});
