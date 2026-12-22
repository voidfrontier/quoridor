import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LocalSession, OnlineSession } from '../src/client/session';
import type { RoomConnection } from '../src/client/net';
import { perfEnabled, perfEpoch, recordPerfOperation } from '../src/client/performance/telemetry';
import type { RoomView, ServerMsg } from '../src/shared/protocol';
import { applyAction, cloneState, newGame, pawnMoves, type GameState, type Action } from '../src/shared/rules';

vi.mock('../src/client/performance/telemetry', () => ({
  perfEnabled: vi.fn(() => true),
  perfEpoch: vi.fn(() => 0),
  recordPerfOperation: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(perfEnabled).mockReturnValue(true);
  vi.mocked(perfEpoch).mockReturnValue(0);
  vi.mocked(recordPerfOperation).mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function room(game: GameState): RoomView {
  return {
    code: 'ABCDE', phase: 'playing', matchmade: false, size: 2, hostSeat: 0, game,
    turnDeadline: null, now: 0, rematch: [], spectators: 0, undo: null, undoable: null, listed: false,
    seats: ['A', 'B'].map(name => ({
      name, bot: false, connected: true, takeover: false, timeouts: 0, empty: false, undosLeft: 3,
    })),
  };
}

function online() {
  const state = newGame(2);
  let msg: ((m: ServerMsg) => void) | undefined;
  let status: ((on: boolean) => void) | undefined;
  const conn = {
    online: true, clockOffset: 0, send: vi.fn(),
    on: (fn: (m: ServerMsg) => void) => { msg = fn; return () => { msg = undefined; }; },
    onStatus: (fn: (on: boolean) => void) => { status = fn; return () => { status = undefined; }; },
  };
  const session = new OnlineSession(conn as unknown as RoomConnection, 0, room(state));
  const action: Action = { type: 'move', ...pawnMoves(state, 0)[0] };
  const otherAction: Action = { type: 'move', ...pawnMoves(state, 0)[1] };
  function acknowledge(a = action, auto = false) {
    const next = cloneState(state);
    applyAction(next, 0, a);
    msg?.({ t: 'played', seat: 0, a, auto, room: room(next) });
  }
  function setOnline(on: boolean) {
    conn.online = on;
    status?.(on);
  }
  return { session, action, otherAction, acknowledge, setOnline, send: conn.send };
}

it('records one online action acknowledgment, with only action kind and game dimensions', () => {
  const { session, action, acknowledge, send } = online();
  vi.spyOn(performance, 'now').mockReturnValueOnce(100).mockReturnValueOnce(142);
  session.act(action);
  expect(send).toHaveBeenCalledWith({ t: 'action', a: action, ply: 0 });
  acknowledge();
  expect(recordPerfOperation).toHaveBeenCalledExactlyOnceWith('action_ack', 42, {
    mode: 'online', players: 2, action: 'move',
  });
  acknowledge();
  expect(recordPerfOperation).toHaveBeenCalledTimes(1);
  session.detach();
});

it('skips ambiguous, different, automatic, disconnected and hidden-epoch action responses', () => {
  const duplicate = online();
  duplicate.session.act(duplicate.action);
  duplicate.session.act(duplicate.action);
  duplicate.acknowledge();
  duplicate.session.detach();

  const different = online();
  different.session.act(different.action);
  different.acknowledge(different.otherAction);
  different.session.detach();

  const automatic = online();
  automatic.session.act(automatic.action);
  automatic.acknowledge(automatic.action, true);
  automatic.session.detach();

  const disconnected = online();
  disconnected.session.act(disconnected.action);
  disconnected.setOnline(false);
  disconnected.setOnline(true);
  disconnected.acknowledge();
  disconnected.session.detach();

  const hidden = online();
  hidden.session.act(hidden.action);
  vi.mocked(perfEpoch).mockReturnValue(1);
  hidden.acknowledge();
  hidden.session.detach();
  expect(recordPerfOperation).not.toHaveBeenCalled();
});

it('does not change gameplay or record on unsampled sessions', () => {
  vi.mocked(perfEnabled).mockReturnValue(false);
  const { session, action, acknowledge, send } = online();
  session.act(action);
  expect(send).toHaveBeenCalledWith({ t: 'action', a: action, ply: 0 });
  acknowledge();
  expect(session.state.ply).toBe(1);
  expect(recordPerfOperation).not.toHaveBeenCalled();
  session.detach();
});

it('measures bot computation, not the artificial thinking delay', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  const session = new LocalSession(2, [
    { kind: 'bot', name: 'A', level: 'hard' },
    { kind: 'local', name: 'B' },
  ], 'bot');
  // Let the constructor queue the bot's thinking pause before advancing time.
  await Promise.resolve();
  vi.spyOn(performance, 'now').mockReturnValueOnce(100).mockReturnValueOnce(117);
  vi.advanceTimersByTime(1200);
  expect(recordPerfOperation).toHaveBeenCalledExactlyOnceWith('bot', 17, {
    mode: 'bot', players: 2, difficulty: 'hard', execution: 'main_thread',
  });
  expect(session.state.ply).toBe(1);
  session.leave();
});

it('measures Champion dispatch-to-response and drops cancelled or background-crossing jobs', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  const workers: TestWorker[] = [];
  class TestWorker {
    onmessage?: (event: { data: { id: number; action: Action } }) => void;
    private request?: { id: number; state: GameState };
    constructor() { workers.push(this); }
    postMessage(request: { id: number; state: GameState }) { this.request = request; }
    respond() {
      const request = this.request!;
      const action: Action = { type: 'move', ...pawnMoves(request.state, request.state.turn)[0] };
      this.onmessage?.({ data: { id: request.id, action } });
    }
  }
  vi.stubGlobal('Worker', TestWorker);
  const now = vi.spyOn(performance, 'now').mockReturnValue(100);
  async function start() {
    const game = new LocalSession(2, [
      { kind: 'bot', name: 'A', level: 'champion' },
      { kind: 'local', name: 'B' },
    ], 'bot');
    await Promise.resolve();
    return game;
  }

  const cancelled = await start();
  cancelled.leave();
  workers.at(-1)!.respond();
  vi.advanceTimersByTime(800);
  await Promise.resolve();
  expect(recordPerfOperation).not.toHaveBeenCalled();

  now.mockReturnValue(100);
  const active = await start();
  now.mockReturnValue(142);
  workers.at(-1)!.respond();
  now.mockReturnValue(900);
  vi.advanceTimersByTime(800);
  await Promise.resolve();
  expect(recordPerfOperation).toHaveBeenCalledExactlyOnceWith('bot', 42, {
    mode: 'bot', players: 2, difficulty: 'champion', execution: 'worker',
  });
  expect(active.state.ply).toBe(1);
  active.leave();

  vi.mocked(recordPerfOperation).mockClear();
  const crossed = await start();
  vi.mocked(perfEpoch).mockReturnValue(1);
  workers.at(-1)!.respond();
  vi.advanceTimersByTime(800);
  await Promise.resolve();
  expect(recordPerfOperation).not.toHaveBeenCalled();
  expect(crossed.state.ply).toBe(1);
  crossed.leave();
});
