import { applyAction, cloneState, forfeit, newGame, type Action, type GameState } from './rules';
import type { Cosmetics } from './cosmetics';
import type { Emote, Sticker } from './protocol';

export type Reaction =
  { t: 'emote'; seat: number; e: Emote } | { t: 'throw'; seat: number; s: Sticker; to: number };
type Event =
  | Reaction
  | { t: 'play'; seat: number; a: Action; auto: boolean }
  | { t: 'undo'; seat: number; state: GameState }
  | { t: 'control'; seat: number; bot: boolean }
  | { t: 'out'; seat: number };

export interface ReplayInfo {
  champion?: boolean;
  formation?: GameState['formation'];
  mode: 'quick' | 'friends' | 'bot' | 'hotseat';
  seats: { cos?: Cosmetics; bot: boolean }[];
}
export interface Replay {
  version: 1 | 2;
  info?: ReplayInfo;
  started: number;
  first: number;
  names: string[];
  events: (Event & { ms: number })[];
  reactions: number;
  incomplete?: boolean;
}

export function beginReplay(first: number, names: string[], info?: ReplayInfo): Replay {
  return { version: 2, info, started: Date.now(), first, names, events: [], reactions: 0 };
}

export function append(r: Replay | undefined, event: Event) {
  if (!r || r.incomplete) return;
  // Reserve space for gameplay and never include spectator identity.
  if (event.t === 'emote' || event.t === 'throw') {
    if (r.reactions >= 120) return;
    r.reactions++;
    event =
      event.t === 'emote'
        ? { t: event.t, seat: event.seat, e: event.e }
        : { t: event.t, seat: event.seat, s: event.s, to: event.to };
  }
  if (r.events.length >= 600) {
    r.incomplete = true;
    return;
  }
  r.events.push({ ...event, ms: Math.max(r.events.at(-1)?.ms ?? 0, Date.now() - r.started) });
}

// Reactions share the previous immutable frame. Seeks never rerun bots.
export function frames(r: Replay) {
  let state = newGame(r.names.length === 4 ? 4 : 2, r.info?.formation);
  state.turn = r.first;
  const result = [state];
  for (const e of r.events) {
    if (e.t === 'undo') state = cloneState(e.state);
    if (e.t === 'play' || e.t === 'out') {
      state = cloneState(state);
      if (e.t === 'play') applyAction(state, e.seat, e.a);
      else forfeit(state, e.seat);
    }
    result.push(state);
  }
  return result;
}
