// WebSocket clients for rooms and matchmaking, with automatic reconnect.

import { type ClientMsg, ROOM_KEEPALIVE, FATAL_ROOM_ERRORS, type MatchServerMsg, type ServerMsg } from '../shared/protocol';
import type { PlayerCount } from '../shared/rules';
import type { LiveList } from '../shared/live';
import { rememberHallProof } from './hall-access';
import { guest } from './guest';
import { autoHunt } from './broadcast';
import { equipped, gmProof } from './progress';
import { selectedRewards } from './rewards';
import { encodeWear } from '../shared/accessories';
import { encodeCosmetics, encodeEffects } from '../shared/cosmetics';

function wsUrl(path: string): string {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}${path}`;
}

export class RoomConnection {
  private ws: WebSocket | null = null;
  private closedByUser = false;
  private retry = 0;
  private pingTimer: number | null = null;
  private listeners = new Set<(m: ServerMsg) => void>();
  private statusListeners = new Set<(online: boolean) => void>();
  /** serverNow - Date.now() */
  clockOffset = 0;
  online = false;

  /** Ask to watch instead of taking a seat. Stays on once the room makes us a watcher. */
  watch: boolean;

  constructor(readonly code: string, opts: { watch?: boolean; badges?: boolean } = {}) {
    this.watch = !!opts.watch;
    if (!opts.badges) this.open();
    else {
      // Only the initial handshake needs a cookie. Offline badge service must not block play.
      const pid = guest().id;
      void fetch('/api/achievements?pid=' + encodeURIComponent(pid), { method: 'POST', signal: AbortSignal.timeout?.(2500) })
        .then(response => rememberHallProof(pid, response))
        .catch(() => undefined)
        .then(() => { if (!this.closedByUser) this.open(); });
    }
  }

  private open() {
    const g = guest();
    const look = equipped();
    const q = new URLSearchParams({ pid: g.id, name: g.name, cos: encodeCosmetics(look) });
    const wear = encodeWear(look);
    if (wear) q.set('wear', wear);
    const fx = encodeEffects(look);
    if (!this.watch && fx) q.set('fx', fx);
    if (this.watch) q.set('watch', '1');
    else for (const r of selectedRewards()) q.set(r.kind, r.id);
    const gm = gmProof();
    if (gm) q.set('gm', gm);
    const ws = new WebSocket(wsUrl(`/api/rooms/${this.code}/ws?${q}`));
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.setOnline(true);
      this.pingTimer = window.setInterval(() => this.send(ROOM_KEEPALIVE), 25_000);
    };
    ws.onmessage = (ev) => {
      let m: ServerMsg;
      try { m = JSON.parse(ev.data); } catch { return; }
      if ('room' in m && m.room) this.clockOffset = m.room.now - Date.now();
      // A watcher reconnects as a watcher, even if a lobby seat opened up meanwhile.
      if (m.t === 'welcome' && m.spectator) this.watch = true;
      if (m.t === 'error' && FATAL_ROOM_ERRORS.includes(m.code)) {
        this.closedByUser = true; // fatal: don't reconnect
      }
      for (const l of this.listeners) l(m);
    };
    ws.onclose = () => {
      if (this.pingTimer !== null) clearInterval(this.pingTimer);
      this.pingTimer = null;
      this.setOnline(false);
      if (this.closedByUser) return;
      const delay = Math.min(4000, 300 * 2 ** this.retry++);
      window.setTimeout(() => { if (!this.closedByUser) this.open(); }, delay);
    };
  }

  private setOnline(v: boolean) {
    this.online = v;
    for (const l of this.statusListeners) l(v);
  }

  send(m: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  on(l: (m: ServerMsg) => void) { this.listeners.add(l); return () => this.listeners.delete(l); }
  onStatus(l: (online: boolean) => void) { this.statusListeners.add(l); return () => this.statusListeners.delete(l); }

  close() {
    this.closedByUser = true;
    try { this.ws?.close(1000, 'bye'); } catch { /* ignore */ }
  }
}

export class MatchQueue {
  private ws: WebSocket;
  private done = false;
  constructor(size: PlayerCount, onMsg: (m: MatchServerMsg) => void, onDrop: (code: number) => void, battle = false) {
    const g = guest();
    const q = new URLSearchParams({ pid: g.id, name: g.name, size: String(size) });
    if (battle) q.set('battle', '1');
    const gm = gmProof();
    if (gm) q.set('gm', gm);
    if (gm && size === 2 && autoHunt()) q.set('hunt', '1');
    this.ws = new WebSocket(wsUrl(`/api/match?${q}`));
    this.ws.onmessage = (ev) => {
      try {
        const m = JSON.parse(ev.data) as MatchServerMsg;
        if (m.t === 'matched') this.done = true;
        onMsg(m);
      } catch { /* ignore */ }
    };
    this.ws.onclose = (e) => { if (!this.done) onDrop(e.code); };
  }
  cancel() {
    this.done = true;
    try { this.ws.close(1000, 'cancel'); } catch { /* ignore */ }
  }
}

export async function createRoom(size: PlayerCount, battle = false): Promise<string> {
  const r = await fetch('/api/rooms', { method: 'POST', body: JSON.stringify({ size, ...(battle && { battle }) }) });
  if (!r.ok) throw new Error('Could not create a room. Try again.');
  return ((await r.json()) as { code: string }).code;
}

export async function roomInfo(code: string): Promise<{ size: number; phase: string; players: number; spectators?: number } | null> {
  const r = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
  if (!r.ok) return null;
  return r.json();
}

export interface LeaderRow { name: string; rating: number; games: number; wins: number }
export async function fetchLeaderboard(): Promise<LeaderRow[]> {
  const r = await fetch('/api/leaderboard');
  if (!r.ok) throw new Error('offline');
  return r.json();
}

export async function fetchProfile(id: string): Promise<{ rating: number; games: number; wins: number } | null> {
  const r = await fetch(`/api/profile/${id}`);
  if (!r.ok) return null;
  return r.json();
}

export async function fetchLive(): Promise<LiveList> {
  const r = await fetch('/api/live');
  if (!r.ok) throw new Error('offline');
  return r.json();
}
