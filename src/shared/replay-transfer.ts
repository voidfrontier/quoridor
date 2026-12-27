import { ALL_EMOTES } from './protocol';
import { cleanCosmetics } from './cosmetics';
import { titleName } from './achievements';
import { isPhrase } from './quickchat';
import { isSticker } from './taunt';
import { cloneState, forfeit, newGame, play, type GameState } from './rules';
import type { Replay, ReplayInfo } from './replay';

export const lifetime = 30 * 86400000;
export const maxBytes = 256 * 1024;

// Bound both upload size and decompressed Share links before parsing.
export async function readReplayBody(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let size = 0,
    text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return JSON.parse(text + decoder.decode());
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw Error('Replay too large');
    }
    text += decoder.decode(value, { stream: true });
  }
}

// Use the same allowlist for links, uploads and public reads. Older seats lack a look.
export function replaySeat({ bot, cos }: ReplayInfo['seats'][number], includeOutfits: boolean) {
  if (!includeOutfits || !cos) return { bot };
  const look = cleanCosmetics(cos);
  if (titleName(cos.title)) look.title = cos.title;
  return { bot, cos: look };
}

// Shared links and local Champion uploads are untrusted. Rebuild moves and
// undo snapshots from the rules, never accept arbitrary board state or cosmetics.
export function checkedReplay(r: Replay): Replay {
  const invalid = () => {
    throw Error('Invalid replay');
  };
  const { first, names, started, events, info } = r;
  if (!info || !Array.isArray(names) || !Array.isArray(events) || !Array.isArray(info.seats)) throw Error();
  const { mode, formation } = info;
  const champion = mode === 'bot';
  const n = names.length;
  const seatOK = (i: number) => Number.isInteger(i) && i >= 0 && i < n;
  if (
    r.version !== 2 ||
    r.incomplete ||
    !seatOK(first) ||
    !Number.isSafeInteger(started) ||
    (n !== 2 && n !== 4) ||
    events.length > 600 ||
    info.seats.length !== n ||
    names.some((name) => typeof name !== 'string' || !name.trim() || name.length > 40) ||
    (formation !== undefined && (n !== 4 || !['Opposite', 'Adjacent', 'Parallel'].includes(formation))) ||
    (champion ? info.champion !== true || formation !== undefined : mode !== 'quick' && mode !== 'friends')
  )
    throw Error();
  const seats = info.seats.map((seat, i) => {
    const { bot } = seat;
    if (typeof bot !== 'boolean' || (champion && bot !== (i !== 0))) invalid();
    return replaySeat(seat, true);
  });
  const clean: Replay = {
    version: 2,
    first,
    names,
    started,
    info: { mode, formation, seats, champion: champion || undefined },
    events: [],
    reactions: 0,
  };
  let state = newGame(n, formation);
  state.turn = first;
  const history: { seat: number; before: GameState }[] = [];
  let last = 0,
    undos = 0;
  for (const e of events) {
    const { t, seat, ms } = e;
    const reaction = t === 'throw' || t === 'emote';
    if (
      !Number.isSafeInteger(ms) ||
      ms < last ||
      ms > lifetime ||
      state.winner !== null ||
      (!seatOK(seat) && !(reaction && !champion && seat === -1))
    )
      invalid();
    last = ms;
    if (reaction && ++clean.reactions > 120) invalid();
    switch (t) {
      case 'play': {
        const { type, x, y } = e.a;
        if (type !== 'move' && (type !== 'wall' || !['h', 'v'].includes(e.a.o))) invalid();
        const a = type === 'wall' ? ({ type, x, y, o: e.a.o } as const) : ({ type, x, y } as const);
        history.push({ seat, before: cloneState(state) });
        if (history.length > n) history.shift();
        if (play(state, seat, a)) invalid();
        clean.events.push({ t, seat, ms, a, auto: !!e.auto });
        break;
      }
      case 'undo': {
        if (++undos > 3 * n || (champion && seat !== 0)) invalid();
        const i = history.map((h) => h.seat).lastIndexOf(seat);
        if (i < 0) invalid();
        state = history.splice(i)[0].before;
        clean.events.push({ t, seat, ms, state: cloneState(state) });
        break;
      }
      case 'out':
        if (champion || state.out[seat]) invalid();
        forfeit(state, seat);
        clean.events.push({ t, seat, ms });
        break;
      case 'control':
        if (champion) invalid();
        clean.events.push({ t, seat, ms, bot: !!e.bot });
        break;
      case 'throw':
        if (!isSticker(e.s) || !seatOK(e.to)) invalid();
        clean.events.push({ t, seat, ms, s: e.s, to: e.to });
        break;
      case 'emote':
        // Champion has preset lines that players cannot send in online chat.
        if (!ALL_EMOTES.includes(e.e) && !(champion && seats[seat].bot && isPhrase(e.e))) invalid();
        clean.events.push({ t, seat, ms, e: e.e });
        break;
      default:
        invalid();
    }
  }
  if (state.winner === null) invalid();
  return clean;
}

export async function packReplay(replay: Replay) {
  const data = new Blob([JSON.stringify(checkedReplay(replay))]);
  if (data.size > maxBytes) throw Error('Replay too large');
  const stream = data.stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  if (bytes.length > 75000) throw Error('Link too large');
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

export async function unpackReplay(data: string): Promise<Replay> {
  if (data.length > 100000) throw Error();
  const bytes = Uint8Array.from(atob(data.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return checkedReplay(await readReplayBody(stream));
}
