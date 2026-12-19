import type { Replay } from '../shared/replay';

export interface Recording {
  replay: Replay;
  code?: string;
}
const key = 'party.replays.v1';
export function library(): Recording[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(list) ? list.filter((x) => x?.replay?.version === 1) : [];
  } catch {
    return [];
  }
}

export function saveRecording(item: Recording) {
  try {
    localStorage.setItem(key, JSON.stringify([item, ...library().slice(0, 19)]));
  } catch {
    /* Still available from the result screen when storage is disabled. */
  }
  return item;
}
