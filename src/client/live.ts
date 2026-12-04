// "Live Games" screen: public online games anyone can tap to watch (see src/shared/live.ts).
// The list refreshes itself every LIVE_POLL_MS, only while the tab is visible.

import './live.css';
import { LIVE_POLL_MS, type LiveGame, type LiveList, liveAge, liveTitle } from '../shared/live';
import { MAX_SPECTATORS } from '../shared/protocol';
import { fetchLive } from './net';
import { el, esc } from './ui';

export interface LiveScreenOpts {
  onBack: () => void;
  onWatch: (g: LiveGame) => void;
  onQuickMatch: () => void;
  /** Called once with the first list that loads, for analytics. */
  onFirstLoad?: (list: LiveList) => void;
}

function row(g: LiveGame, now: number): string {
  const full = g.watchers >= MAX_SPECTATORS;
  const pawns = g.players.map((p, i) =>
    `<div class="avatar c${i}${p.out ? ' out' : ''}" title="${esc(p.name)}"></div>`).join('');
  // The pawns already show 2 or 4 players, so the line only says what kind of game and how long.
  const meta = `${g.matchmade ? '⚡ Quick Match' : '🎉 Friends'} · ${liveAge(g.startedAt, now)}`;
  return `<button class="live-row${full ? ' full' : ''}" data-code="${esc(g.code)}" ${full ? 'disabled' : ''}
      aria-label="Watch ${esc(liveTitle(g))}">
    <div class="lr-pawns n${g.size}">${pawns}</div>
    <div class="lr-main">
      <div class="lr-title">${esc(liveTitle(g))}</div>
      <div class="lr-meta">${meta}</div>
    </div>
    <div class="lr-side">
      ${full ? '<span class="lr-full">FULL</span>' : '<span class="lr-live">LIVE</span>'}
      <span class="lr-watch" aria-label="${g.watchers} watching">👀 ${g.watchers}</span>
    </div>
  </button>`;
}

export function liveScreen(opts: LiveScreenOpts): { node: HTMLElement; stop: () => void } {
  const node = el(`
    <div class="screen">
      <div class="toprow"><button class="iconbtn" data-act="back" aria-label="Back">←</button>
        <button class="iconbtn" data-act="refresh" aria-label="Refresh">↻</button></div>
      <div class="card stack live-card">
        <h2>👀 Live Games</h2>
        <p class="muted center">Tap a game to watch it live. Cheer with emotes!</p>
        <div class="live-list" aria-live="polite"><div class="live-empty"><div class="searching">
          <div class="avatar c0"></div><div class="avatar c1"></div><div class="avatar c2"></div></div>
          <p class="muted center">Looking for games…</p></div></div>
      </div>
    </div>`);
  const list = node.querySelector<HTMLElement>('.live-list')!;
  let games: LiveGame[] = [];
  let timer = 0;
  let stopped = false;
  let first = true;
  let loading = false;

  const render = (data: LiveList | null) => {
    if (!data) {
      list.innerHTML = `<div class="live-empty"><div class="live-big">📡</div>
        <p class="muted center">Couldn't load live games. Check your connection.</p></div>`;
      return;
    }
    games = data.games;
    list.innerHTML = games.length
      ? games.map((g) => row(g, data.now)).join('')
      : `<div class="live-empty"><div class="live-big">🍃</div>
          <p class="center"><b>No public games right now.</b></p>
          <p class="muted center">Start one! Quick Match games show up here for others to watch.</p>
          <button class="btn" data-act="quick"><span class="emoji">⚡</span> Quick Match</button></div>`;
  };

  const load = async () => {
    if (stopped || loading || document.visibilityState === 'hidden') return;
    loading = true;
    node.querySelector('[data-act=refresh]')?.classList.add('spin');
    let data: LiveList | null = null;
    try { data = await fetchLive(); } catch { /* shown below */ }
    loading = false;
    node.querySelector('[data-act=refresh]')?.classList.remove('spin');
    if (stopped) return;
    render(data);
    if (first && data) { first = false; opts.onFirstLoad?.(data); }
    clearTimeout(timer);
    timer = window.setTimeout(() => void load(), LIVE_POLL_MS);
  };

  const onVisible = () => {
    if (document.visibilityState === 'visible') void load();
    else clearTimeout(timer);
  };
  document.addEventListener('visibilitychange', onVisible);

  node.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'back') return opts.onBack();
    if (act === 'refresh') return void load();
    if (act === 'quick') return opts.onQuickMatch();
    const code = t.closest<HTMLElement>('[data-code]')?.dataset.code;
    const g = games.find((x) => x.code === code);
    if (g) opts.onWatch(g);
  });

  void load();
  return {
    node,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    },
  };
}
