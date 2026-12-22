import { afterEach, expect, it, vi } from 'vitest';
import { LocalSession, OnlineSession } from '../src/client/session';
import type { RoomConnection } from '../src/client/net';
import type { RoomView, ServerMsg } from '../src/shared/protocol';
import { cloneState, newGame, pawnMoves, applyAction } from '../src/shared/rules';

vi.mock('../src/client/performance/telemetry', () => ({
  perfEnabled: () => false,
  perfEpoch: () => 0,
  recordPerfOperation: vi.fn(),
}));

afterEach(() => vi.unstubAllGlobals());

it('allocates a local round identity once and rotates it before rematch sync', () => {
  vi.stubGlobal('window', { setTimeout: vi.fn(), clearTimeout: vi.fn() });
  const local = new LocalSession(2, [
    { kind: 'local', name: 'Alice' }, { kind: 'local', name: 'Bob' },
  ], 'hotseat');
  const first = local.roundId;
  expect(first).toMatch(/^[0-9a-f-]{36}$/);
  const a = pawnMoves(local.state, local.state.turn)[0];
  local.act({ type: 'move', ...a });
  expect(local.roundId).toBe(first);
  const synced: string[] = [];
  local.on(e => { if (e.k === 'sync') synced.push(local.roundId); });
  local.rematch();
  expect(local.roundId).not.toBe(first);
  expect(synced).toEqual([local.roundId]);
  local.leave();
});

const id = '9bce4d8e-ccde-4713-8760-2552dd22bd92';
const nextId = 'd3456af0-b970-42f5-bda9-677f891fe3af';

function room(roundId?: string): RoomView {
  return {
    code: 'ABCDE', phase: 'playing', matchmade: false, size: 2, hostSeat: 0,
    game: newGame(2), roundId, turnDeadline: null, now: 0,
    rematch: [], spectators: 0, undo: null, undoable: null, listed: false,
    seats: ['Alice', 'Bob'].map(name => ({
      name, bot: false, connected: true, takeover: false, timeouts: 0, empty: false, undosLeft: 3,
    })),
  };
}

function online(initial: RoomView) {
  let listener: ((m: ServerMsg) => void) | undefined;
  const conn = {
    online: true, clockOffset: 0, send: vi.fn(),
    on: (fn: (m: ServerMsg) => void) => { listener = fn; return () => { listener = undefined; }; },
  };
  const session = new OnlineSession(conn as unknown as RoomConnection, 0, initial);
  return { session, receive: (m: ServerMsg) => listener?.(m) };
}

it('preserves server-issued identity through accepted moves, undo and reconnect, then rotates on rematch', () => {
  const initial = room(id);
  const { session, receive } = online(initial);
  expect(session.roundId).toBe(id);

  const game = cloneState(initial.game!);
  const action = { type: 'move' as const, ...pawnMoves(game, 0)[0] };
  applyAction(game, 0, action);
  receive({ t: 'played', seat: 0, a: action, auto: false, room: { ...initial, game } });
  expect(session.roundId).toBe(id);
  receive({ t: 'undone', seat: 0, room: initial });
  expect(session.roundId).toBe(id);
  receive({ t: 'welcome', seat: 0, room: { ...initial, game } });
  expect(session.roundId).toBe(id);

  const ended = { ...initial, phase: 'ended' as const, game: { ...game, winner: 0 } };
  receive({ t: 'room', room: ended });
  expect(session.roundId).toBe(id);
  // A new connection while results are displayed observes the same round.
  const reloaded = online(ended);
  expect(reloaded.session.roundId).toBe(id);
  reloaded.session.detach();

  session.rematch();
  expect(session.roundId).toBe(id); // until the server actually starts the next round
  receive({ t: 'room', room: room(nextId) });
  expect(session.roundId).toBe(nextId);
  session.detach();
});

it('has no quest identity for legacy or malformed room snapshots', () => {
  const { session, receive } = online(room());
  expect(session.roundId).toBeNull();
  receive({ t: 'room', room: room('ABC12') });
  expect(session.roundId).toBeNull();
  receive({ t: 'room', room: room(id) });
  expect(session.roundId).toBe(id);
  receive({ t: 'room', room: room() });
  expect(session.roundId).toBeNull();
  session.detach();
});
