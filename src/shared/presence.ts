import type { Bulletin } from './broadcast';

// "Who's online" counter shared by the client and the Presence Durable Object.
//
// Every open tab sends a small heartbeat (POST /api/presence) about once a minute while it is
// visible, saying what it is doing. The server keeps the latest heartbeat per guest id and
// forgets anyone it has not heard from within PRESENCE_TTL_MS. Not real-time on purpose: one
// request a minute per player keeps us far inside the Workers free plan (100k requests/day).

/** 'watch' = spectating an online room: online, but not playing. */
export type PresenceState = 'menu' | 'queue' | 'online' | 'bot' | 'local' | 'watch';
export const PRESENCE_STATES: readonly PresenceState[] = ['menu', 'queue', 'online', 'bot', 'local', 'watch'];

/**
 * Paused (Dec 2026) to save the Workers free plan: the minute heartbeats were over half of all
 * Durable Object requests while the pill stayed hidden most of the time (fewer than
 * PRESENCE_MIN_SHOWN online). While paused the client sends no heartbeats, the pill stays hidden,
 * and the menu only reads the Live Games count (a GET, no storage write) when it opens.
 * Set to false to bring the online counter back.
 */
export const PRESENCE_PAUSED = true;

export const PRESENCE_HEARTBEAT_MS = 60_000;
/** Two missed heartbeats plus slack, then the player is gone. */
export const PRESENCE_TTL_MS = 150_000;
/** Below this many players the menu shows nothing: "2 online" makes the game look empty. */
export const PRESENCE_MIN_SHOWN = 5;
/** Guard against someone flooding fake ids: the counter never tracks more than this. */
export const PRESENCE_MAX_TRACKED = 20_000;

export interface PresenceBeat {
  pid: string;
  state: PresenceState;
  /** People in this tab: Pass & Play counts every human at the table (1 to 4). */
  people?: number;
}

export interface PresenceCounts {
  bulletin?: Bulletin;
  /** Everyone with the game open, including the menu. */
  online: number;
  /** In a game: online rooms, vs bot and Pass & Play. */
  playing: number;
  /** Waiting in random matchmaking. */
  queue: number;
  /** Watching someone else's online game. */
  watching: number;
  /** Games in the public "Live games" list (set by the server, not by tally). */
  games?: number;
}

export function isPresenceState(s: unknown): s is PresenceState {
  return typeof s === 'string' && (PRESENCE_STATES as readonly string[]).includes(s);
}

export function clampPeople(n: unknown): number {
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(4, Math.max(1, Math.round(n))) : 1;
}

export function tally(entries: Iterable<{ state: PresenceState; people: number }>): PresenceCounts {
  const c: PresenceCounts = { online: 0, playing: 0, queue: 0, watching: 0 };
  for (const e of entries) {
    c.online += e.people;
    if (e.state === 'queue') c.queue += e.people;
    else if (e.state === 'watch') c.watching += e.people;
    else if (e.state !== 'menu') c.playing += e.people;
  }
  return c;
}

/** The menu line, or null when it should stay hidden. */
export function presenceLabel(c: PresenceCounts | null, min = PRESENCE_MIN_SHOWN): string | null {
  if (!c || c.online < min) return null;
  const parts = [`${c.online} online`];
  if (c.playing > 0) parts.push(`${c.playing} playing`);
  if (c.queue > 0) parts.push(`${c.queue} in queue`);
  return parts.join(' · ');
}

interface Entry { state: PresenceState; people: number; seen: number }

/**
 * In-memory book of the latest heartbeat per guest. Pure (no Cloudflare APIs) so it can be
 * unit-tested; the Durable Object wraps it and mirrors it to SQLite.
 */
export class PresenceBook {
  private entries = new Map<string, Entry>();

  constructor(private ttl = PRESENCE_TTL_MS, private max = PRESENCE_MAX_TRACKED) {}

  get size(): number { return this.entries.size; }

  get(pid: string): Entry | undefined { return this.entries.get(pid); }

  /** Records a heartbeat. Returns false when the book is full and this is a new id. */
  beat(pid: string, state: PresenceState, people: number, now: number): boolean {
    if (!this.entries.has(pid) && this.entries.size >= this.max) {
      this.prune(now);
      if (this.entries.size >= this.max) return false;
    }
    this.entries.set(pid, { state, people, seen: now });
    return true;
  }

  /** Drops players we have not heard from in time. Returns the dropped ids. */
  prune(now: number): string[] {
    const gone: string[] = [];
    for (const [pid, e] of this.entries) {
      if (now - e.seen > this.ttl) {
        this.entries.delete(pid);
        gone.push(pid);
      }
    }
    return gone;
  }

  counts(now: number): PresenceCounts {
    const live: Entry[] = [];
    for (const e of this.entries.values()) if (now - e.seen <= this.ttl) live.push(e);
    return tally(live);
  }
}
