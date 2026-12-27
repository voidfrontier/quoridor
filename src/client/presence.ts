// Heartbeat to the server's "who's online" counter and the menu pill that shows it.
// See src/shared/presence.ts for the budget reasoning. The pill hides itself when offline,
// when the server can't be reached, or when too few people are around to be worth showing.

import './presence.css';
import {
  PRESENCE_HEARTBEAT_MS, PRESENCE_PAUSED, type PresenceCounts, type PresenceState, presenceLabel,
} from '../shared/presence';
import { guest } from './guest';
import { el } from './ui';

/** Never send two heartbeats closer together than this, however fast screens change. */
const MIN_GAP_MS = 10_000;
/** A state change waits this long, so passing through screens sends one beat, not several. */
const SETTLE_MS = 2_000;

let state: PresenceState = 'menu';
let people = 1;
let latest: PresenceCounts | null = null;
let lastSent = 0;
let timer = 0;
let started = false;
const listeners = new Set<(c: PresenceCounts | null) => void>();

function emit(c: PresenceCounts | null) {
  latest = c;
  listeners.forEach((fn) => fn(c));
}

export async function postBroadcast(key: string | null, command: object) {
  if (!key) throw new Error('GM required');
  const res = await fetch('/api/presence', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-GM-Key': key },
    body: JSON.stringify({ action: 'broadcast', ...command }),
  });
  if (!res.ok) throw new Error('Broadcast failed');
  emit(await res.json() as PresenceCounts);
}

function schedule(delay: number) {
  clearTimeout(timer);
  timer = window.setTimeout(() => void beat(), Math.max(0, delay));
}

async function beat() {
  // Hidden tabs stay quiet; the visibility handler picks up again when the player is back.
  if (document.visibilityState === 'hidden') return;
  schedule(PRESENCE_HEARTBEAT_MS);
  if (!navigator.onLine) { emit(null); return; }
  lastSent = Date.now();
  try {
    const res = await fetch('/api/presence', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pid: guest().id, state, people }),
    });
    emit(res.ok ? ((await res.json()) as PresenceCounts) : null);
  } catch {
    emit(null);
  }
}

/** While paused: read the counts (for the Live Games badge) without reporting this tab. */
async function peek() {
  if (!navigator.onLine || Date.now() - lastSent < MIN_GAP_MS) return;
  lastSent = Date.now();
  try {
    const res = await fetch('/api/presence');
    emit(res.ok ? ((await res.json()) as PresenceCounts) : null);
  } catch {
    emit(null);
  }
}

function soonest(delay: number): number {
  return Math.max(delay, lastSent + MIN_GAP_MS - Date.now());
}

export function startPresence() {
  if (started) return;
  started = true;
  if (PRESENCE_PAUSED) { void peek(); return; }
  schedule(0);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') clearTimeout(timer);
    // Back after a while: refresh soon. Back after a quick glance away: keep the usual rhythm.
    else if (Date.now() - lastSent > 30_000) schedule(soonest(SETTLE_MS));
    else schedule(lastSent + PRESENCE_HEARTBEAT_MS - Date.now());
  });
  window.addEventListener('offline', () => emit(null));
  window.addEventListener('online', () => schedule(soonest(0)));
}

/** Tell the counter what this tab is doing now (people = humans at a Pass & Play table). */
export function setPresence(next: PresenceState, n = 1) {
  if (next === state && n === people) return;
  state = next;
  people = n;
  if (!started) return;
  if (PRESENCE_PAUSED) {
    if (next === 'menu') void peek();
    return;
  }
  schedule(soonest(SETTLE_MS));
}

/** Latest counts now and on every heartbeat. Returns a function that stops listening. */
export function onPresence(fn: (c: PresenceCounts | null) => void): () => void {
  fn(latest);
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** The "🟢 12 online · 3 in queue" pill. Returns it and a function that stops its updates. */
export function presencePill(): { node: HTMLElement; stop: () => void } {
  const node = el(`<div class="online-pill" role="status" hidden>
    <span class="online-dot" aria-hidden="true"></span><span class="online-txt"></span></div>`);
  const txt = node.querySelector('.online-txt')!;
  const render = (c: PresenceCounts | null) => {
    const label = PRESENCE_PAUSED ? null : presenceLabel(c);
    if (!label) { node.hidden = true; return; }
    if (!node.hidden && txt.textContent !== label) {
      node.classList.remove('bump');
      void node.offsetWidth; // restart the animation
      node.classList.add('bump');
    }
    txt.textContent = label;
    node.hidden = false;
  };
  render(latest);
  listeners.add(render);
  return { node, stop: () => listeners.delete(render) };
}
