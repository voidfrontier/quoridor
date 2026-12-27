import { decodePortrait, type CommunityEntry } from '../shared/community';
import type { Replay } from '../shared/replay';

export interface Recording {
  replay: Replay;
  code?: string;
  publishKey?: string;
  proof?: string;
  expires?: number;
  community?: boolean;
  publicId?: string;
  // Private to this browser and never included in shared replay JSON.
  seat?: number | null;
}
const key = 'party.replays.v1';
export function supported(r?: Replay): r is Replay {
  return (
    !!r &&
    (r.version === 1 || r.version === 2) &&
    [2, 4].includes(r.names?.length) &&
    Array.isArray(r.events) &&
    r.events.length > 0
  );
}

export function communityRecording(replay: Replay, portraits: CommunityEntry['portraits']): Recording {
  // Online matches publish looks separately. Champion replays already carry full outfits.
  const info = replay.info;
  if (info && portraits) {
    const seats = info.seats.map((seat, i) => {
      const cos = seat.cos ?? decodePortrait(portraits[i]);
      return cos ? { ...seat, cos } : seat;
    });
    replay = { ...replay, info: { ...info, seats } };
  }
  return { replay, community: true };
}

export function removeRecording(item: Recording) {
  const items = library();
  const index = items.findIndex((x) => x.replay.started === item.replay.started && x.code === item.code);
  if (index >= 0) items.splice(index, 1);
  localStorage.setItem(key, JSON.stringify(items));
}

export function library(): Recording[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(list) ? list.filter((x) => supported(x?.replay)) : [];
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
