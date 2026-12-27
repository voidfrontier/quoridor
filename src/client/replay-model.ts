import { frames, type Replay } from '../shared/replay';

export type RecordedEvent = Replay['events'][number];
export const isReaction = (e: RecordedEvent) => e.t === 'emote' || e.t === 'throw';

export const impactMs = 760;

// Let reactions overlap subsequent moves. Share a single budget across the match
// so even a sustained volley cannot add more than eight seconds at 1×.
export function reactionDelays(events: RecordedEvent[], shown: (e: RecordedEvent) => boolean) {
  const delays = events.map((event, index) => {
    const next = events[index + 1];
    if (!next || !shown(event) || !isReaction(event)) return 0;
    const floor = event.t === 'throw' ? impactMs + 140 : event.e.length > 4 ? 1000 : 450;
    const spacing = isReaction(next) && shown(next) ? Math.min(350, floor) : floor;
    return Math.max(0, spacing - (next.ms - event.ms));
  });
  const total = delays.reduce((sum, ms) => sum + ms, 0);
  return total > 8000 ? delays.map(ms => ms * 8000 / total) : delays;
}
export const duration = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
};

export function stats(r: Replay) {
  return {
    moves: r.events.filter((e) => e.t === 'play').length,
    emotes: r.events.filter((e) => e.t === 'emote').length,
    throws: r.events.filter((e) => e.t === 'throw').length,
    time: duration(r.events.at(-1)?.ms ?? 0),
  };
}

export function replayIndex(r: Replay) {
  const states = frames(r);
  const steps = [0];
  const move = [0];
  const takeover = [r.names.map(() => false)];
  r.events.forEach((e, i) => {
    if (e.t === 'play' || e.t === 'undo' || e.t === 'out') steps.push(i + 1);
    move.push(move[i] + Number(e.t === 'play'));
    const prev = takeover[i];
    takeover.push(e.t === 'control' ? prev.map((v, j) => (j === e.seat ? e.bot : v)) : prev);
  });
  function step(at: number, delta: number) {
    const next = steps.findIndex((k) => k > at);
    const base = next < 0 ? steps.length : next;
    const offset = delta > 0 || steps[base - 1] === at ? -1 : 0;
    return steps[Math.min(steps.length - 1, Math.max(0, base + offset + delta))];
  }
  return { states, move, takeover, step };
}

export function markerGroups(r: Replay, width: number, reactions: boolean, spectators: boolean) {
  const groups: number[][] = [];
  r.events.forEach((e, i) => {
    if (i !== r.events.length - 1 && e.t === 'play' && !e.auto && e.a.type !== 'wall') return;
    if (isReaction(e) && (!reactions || (e.seat < 0 && !spectators))) return;
    const last = groups.at(-1);
    if (last && ((i + 1 - last[0]) * width) / r.events.length < 36) last.push(i + 1);
    else groups.push([i + 1]);
  });
  return groups;
}
