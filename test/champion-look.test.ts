import { expect, it, vi } from 'vitest';
import { LocalSession } from '../src/client/session';
import { DEFAULT_COSMETICS } from '../src/shared/cosmetics';

it('equips only Champion bots with Gojo in a mixed local match', () => {
  vi.stubGlobal('window', { setTimeout: vi.fn() });
  try {
    const game = new LocalSession(4, [
      { kind: 'local', name: 'A', cos: { ...DEFAULT_COSMETICS, skin: 'lava' } },
      { kind: 'bot', name: 'B', level: 'champion' },
      { kind: 'bot', name: 'C', level: 'hard' },
      { kind: 'bot', name: 'D', level: 'champion' },
    ], 'hotseat');
    game.leave();
    expect(game.seats.map(s => s.cos?.skin)).toEqual(['lava', 'gojo', undefined, 'gojo']);
  } finally {
    vi.unstubAllGlobals();
  }
});
