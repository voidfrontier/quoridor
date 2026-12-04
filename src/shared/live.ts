// "Live games" list: online games anyone can tap to watch.
//
// Which games are listed: every Quick Match game, and room-code games whose host turned on
// "Show in Live Games" in the lobby (off by default, so a game with friends stays private).
// Only games being played are listed; lobbies and finished games are not.
//
// How it stays cheap: each Room tells the global Presence Durable Object when its game starts,
// refreshes the entry every LIVE_REFRESH_MS while it runs (piggybacking on alarms it already
// has) and removes it when the game ends. An entry not refreshed within LIVE_TTL_MS is dropped,
// so a room that dies without saying goodbye vanishes on its own. That is about one request
// per room every two minutes. The list itself is fetched only while someone has it open.

import type { PlayerCount } from './rules';

export interface LivePlayer {
  name: string;
  bot: boolean;
  /** Knocked out (4-player) or gone for good. */
  out?: boolean;
}

export interface LiveGame {
  code: string;
  size: PlayerCount;
  /** Quick Match (true) or a room-code game made public by its host. */
  matchmade: boolean;
  players: LivePlayer[];
  /** Epoch ms the game started. */
  startedAt: number;
  /** Moves played so far (as of the last refresh). */
  ply: number;
  /** People watching (as of the last refresh). */
  watchers: number;
}

export interface LiveList {
  games: LiveGame[];
  /** Server clock, so "started 3 min ago" is right even if the device clock is off. */
  now: number;
}

/** Messages a Room sends to the registry (internal only, never routed from the outside). */
export type LiveUpdate = { op: 'put'; game: LiveGame } | { op: 'del'; code: string };

/** A playing room re-sends its entry this often. */
export const LIVE_REFRESH_MS = 2 * 60_000;
/** An entry that was not refreshed for this long is dropped (two missed refreshes plus slack). */
export const LIVE_TTL_MS = 5 * 60_000 + 30_000;
/** A watcher joining or leaving updates the entry early, but no more often than this. */
export const LIVE_WATCHER_SYNC_MS = 20_000;
/** At most this many games are kept, and at most LIVE_SHOWN are sent to a browser. */
export const LIVE_MAX_TRACKED = 500;
export const LIVE_SHOWN = 30;
/** The open list refreshes itself this often while the tab is visible. */
export const LIVE_POLL_MS = 20_000;

/** Validates and trims an entry before it goes into the registry. */
export function cleanLiveGame(g: unknown): LiveGame | null {
  if (!g || typeof g !== 'object') return null;
  const o = g as Record<string, unknown>;
  if (typeof o.code !== 'string' || !/^[A-Z2-9]{5}$/.test(o.code)) return null;
  if (o.size !== 2 && o.size !== 4) return null;
  if (!Array.isArray(o.players) || o.players.length !== o.size) return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);
  return {
    code: o.code,
    size: o.size,
    matchmade: o.matchmade === true,
    players: o.players.map((p) => {
      const q = (p ?? {}) as Record<string, unknown>;
      return {
        name: (typeof q.name === 'string' ? q.name : '?').slice(0, 24),
        bot: q.bot === true,
        ...(q.out === true ? { out: true } : {}),
      };
    }),
    startedAt: num(o.startedAt),
    ply: num(o.ply),
    watchers: num(o.watchers),
  };
}

/**
 * Busiest first: games with more people in them (watchers, then humans), then the newest.
 * Games that can't take another watcher go last, since tapping them would only say "full".
 */
export function sortLive(games: LiveGame[], maxWatchers: number): LiveGame[] {
  const humans = (g: LiveGame) => g.players.filter((p) => !p.bot).length;
  return [...games].sort((a, b) =>
    Number(a.watchers >= maxWatchers) - Number(b.watchers >= maxWatchers)
    || b.watchers - a.watchers
    || humans(b) - humans(a)
    || b.startedAt - a.startedAt);
}

/** "Alice vs Bumble (bot)" or "Alice, Bob, Pip & Turbo". */
export function liveTitle(g: LiveGame): string {
  const names = g.players.map((p) => p.name);
  if (names.length === 2) return `${names[0]} vs ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

/** "new", "4 min", "1 h 5 min". */
export function liveAge(startedAt: number, now: number): string {
  const mins = Math.floor(Math.max(0, now - startedAt) / 60_000);
  if (mins < 1) return 'new';
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)} h ${mins % 60} min`;
}

interface Entry { game: LiveGame; seen: number }

/** In-memory registry of live games. Pure, so it can be unit-tested; the Presence DO wraps it. */
export class LiveBook {
  private entries = new Map<string, Entry>();

  constructor(private ttl = LIVE_TTL_MS, private max = LIVE_MAX_TRACKED) {}

  get size(): number { return this.entries.size; }

  /** Adds or refreshes a game. Returns false when the book is full and this is a new game. */
  put(game: LiveGame, now: number): boolean {
    if (!this.entries.has(game.code) && this.entries.size >= this.max) {
      this.prune(now);
      if (this.entries.size >= this.max) return false;
    }
    this.entries.set(game.code, { game, seen: now });
    return true;
  }

  del(code: string): boolean {
    return this.entries.delete(code);
  }

  /** Drops games not refreshed in time. Returns their codes. */
  prune(now: number): string[] {
    const gone: string[] = [];
    for (const [code, e] of this.entries) {
      if (now - e.seen > this.ttl) {
        this.entries.delete(code);
        gone.push(code);
      }
    }
    return gone;
  }

  /** Live games right now. */
  count(now: number): number {
    let n = 0;
    for (const e of this.entries.values()) if (now - e.seen <= this.ttl) n++;
    return n;
  }

  list(now: number, maxWatchers: number, limit = LIVE_SHOWN): LiveGame[] {
    const live: LiveGame[] = [];
    for (const e of this.entries.values()) if (now - e.seen <= this.ttl) live.push(e.game);
    return sortLive(live, maxWatchers).slice(0, limit);
  }
}
