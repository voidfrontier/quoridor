import './style.css';
import { mountHall } from './hall';
import './spectate.css';
import { AWARDS, titleName } from '../shared/achievements';
import type { BotLevel } from '../shared/bot';
import { teamLobby, slotControls, bindTeam, colorSeat } from './team-lobby';
import { COLOR_NAMES, FATAL_ROOM_ERRORS, type RoomView, isValidCode } from '../shared/protocol';
import { MAX_UNDOS } from '../shared/undo';
import type { PlayerCount } from '../shared/rules';
import {
  musicEnabled, setMusic, setSfx, sfx, sfxEnabled, startMusic, unlockAudio,
} from './audio';
import { initAnalytics, registerProps, setPlayerName, track } from './analytics';
import { initPerformanceTelemetry, setPerfScene } from './performance/telemetry';
import { openLibrary, openLink } from './replay';
import { GameScreen, type MatchKind } from './game/screen';
import { cleanNickname, guest, setGuestName } from './guest';
import {
  MatchQueue, RoomConnection, createRoom, fetchLeaderboard, fetchProfile, roomInfo,
} from './net';
import { type LocalSeatConfig, LocalSession, OnlineSession } from './session';
import { GM_TAG, el, esc, toast } from './ui';
import { mountInstallChip, initPwa } from './pwa';
import { onPresence, presencePill, setPresence, startPresence } from './presence';
import { liveScreen } from './live';
import { mountVersionLabel } from './version';
import { mountBulletin } from './broadcast';
import { openGmDoor, wiggle } from './gm';
import { GM_TAPS, tapCounter } from '../shared/gm';
import { initBackground, openBackgroundPicker } from './bg';
import { myPawn, openWardrobe, profileChip } from './wardrobe';
import { awardKingslayer, equipped, initGm, isGm, level as xpLevel, onProgress, refreshJourney } from './progress';
import { mountDailyJourney } from './journey';
import { avatarPortrait } from './avatar-portrait';
import { maybeShowWhatsNew, openWhatsNew, whatsNewHasUnseen, type WhatsNewSource } from './whatsnew';

initBackground();
const app = document.getElementById('app')!;
// On the menu the version label doubles as a What's New shortcut (version.css enables taps there).
// Seven quick taps open the GM door instead, so What's New waits a moment for a second tap.
const versionLabel = mountVersionLabel();
const countTap = tapCounter();
let whatsNewTimer = 0;
versionLabel.addEventListener('click', () => {
  if (!app.querySelector('.screen.menu')) return;
  clearTimeout(whatsNewTimer);
  const n = countTap(Date.now());
  if (n >= GM_TAPS) { openGmDoor(); return; }
  if (n >= 4) wiggle(versionLabel);
  if (n === 1) whatsNewTimer = window.setTimeout(() => void showWhatsNew('version'), 500);
});
let cleanup: (() => void) | null = null;

function show(
  node: HTMLElement, onLeave?: () => void,
  scene: Parameters<typeof setPerfScene>[0] = 'lobby', context?: Parameters<typeof setPerfScene>[1],
) {
  cleanup?.();
  cleanup = onLeave ?? null;
  app.replaceChildren(node);
  setPerfScene(scene, context);
}

// Unlock audio on the first interaction anywhere (mobile browsers require it).
window.addEventListener('pointerdown', () => { unlockAudio(); startMusic('menu'); }, { once: true });
// Click sound for every button.
document.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  if (t.closest('.btn, .seg button, .iconbtn') && !t.closest('.game')) sfx.click();
});

function setUrlRoom(code: string | null, watch = false) {
  const url = new URL(location.href);
  if (code) url.searchParams.set('room', code); else url.searchParams.delete('room');
  if (code && watch) url.searchParams.set('watch', '1'); else url.searchParams.delete('watch');
  history.replaceState(history.state, '', url); // keep pwa.ts's Back-button marker
}

// ------------------------------------------------------------------ menu

async function showWhatsNew(source: Exclude<WhatsNewSource, 'auto'>) {
  const res = await openWhatsNew(source);
  if (res === 'empty') toast('✨ No updates yet. Stay tuned!');
  else if (res === 'offline') toast("Couldn't load updates. Check your connection.");
  else app.querySelector('.wn-dot')?.setAttribute('hidden', '');
}

function saveNickname(name: string) {
  const before = guest().name;
  setGuestName(name);
  if (guest().name !== before) setPlayerName(guest().name);
}

function confirmNickname(): Promise<boolean> {
  const g = guest();
  if (g.nameConfirmed) return Promise.resolve(true);
  if (document.querySelector('.nickname-dialog')) return Promise.resolve(false);

  const dialog = el<HTMLDialogElement>(`
    <dialog class="card nickname-dialog" aria-labelledby="nickname-title">
      <form class="stack">
        <div class="nickname-pawn">${myPawn()}</div>
        <h2 id="nickname-title">What should we call you?</h2>
        <p class="muted">This is how other players will see you.</p>
        <input class="text" maxlength="16" placeholder="Enter your nickname" aria-label="Your nickname" autocomplete="nickname" autofocus />
        <small class="muted">0/16</small>
        <button class="btn" disabled>Let's Play!</button>
        <button type="button" class="btn ghost">Keep ${esc(g.name)}</button>
      </form>
    </dialog>`);
  const input = dialog.querySelector('input')!;
  const submit = dialog.querySelector('button')!;
  input.oninput = () => {
    dialog.querySelector('small')!.textContent = `${input.value.length}/16`;
    submit.disabled = !cleanNickname(input.value);
  };
  dialog.querySelector('form')!.onsubmit = (event) => {
    event.preventDefault();
    if (!cleanNickname(input.value)) return;
    saveNickname(input.value);
    dialog.close();
  };
  dialog.querySelector<HTMLButtonElement>('.ghost')!.onclick = () => {
    saveNickname(g.name);
    dialog.close();
  };
  return new Promise((resolve) => {
    dialog.onclose = () => {
      dialog.remove();
      resolve(g.nameConfirmed);
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}

function menu() {
  setUrlRoom(null);
  startMusic('menu');
  setPresence('menu');
  const g = guest();
  const node = el(`
    <div class="screen menu">
      <div class="toprow">
        <div class="row" style="width:auto;gap:8px">
          <button class="iconbtn ${sfxEnabled() ? '' : 'off'}" data-act="sfx" aria-label="Sound effects">🔊</button>
          <button class="iconbtn ${musicEnabled() ? '' : 'off'}" data-act="music" aria-label="Music">🎵</button>
          <button class="iconbtn" data-act="bg" aria-label="Background">🎨</button>
        </div>
        <div class="row" style="width:auto;gap:8px">
          <button class="iconbtn wn-btn" data-act="news" aria-label="What's New">✨<span class="wn-dot" hidden></span></button>
          <button class="iconbtn" data-act="lb" aria-label="Leaderboard">🏆</button>
          <button class="iconbtn" data-act="help" aria-label="How to play">❓</button>
        </div>
      </div>
      <h1 class="logo">${'QUORIDOR'.split('').map((c, i) => `<span style="animation-delay:${i * 0.08}s">${c}</span>`).join('')}<span class="party">PARTY</span></h1>
      <p class="tagline">Race to the other side. Block your friends. Cause chaos.</p>
      <div class="online-slot"></div>
      <div class="card">
        <div class="namebar">
          <button class="me-pawn" data-act="wardrobe" aria-label="Wardrobe">${myPawn()}</button>
          <input id="menu-name" class="text" maxlength="16" value="${esc(g.name)}" aria-label="Your nickname" />
        </div>
        ${g.nameConfirmed ? '' : '<label class="nickname-hint" for="menu-name">✏️ Pick your own nickname!</label>'}
        <div class="xp-slot"></div>
        <div class="stats"></div>
        <div class="journey-slot"></div>
        <div class="stack">
          <button class="btn" data-act="quick"><span class="emoji">⚡</span> Quick Match</button>
          <button class="btn blue" data-act="friends"><span class="emoji">🎉</span> Play with Friends</button>
          <button class="btn green" data-act="bot"><span class="emoji">🤖</span> Vs Bot</button>
          <button class="btn purple" data-act="hotseat"><span class="emoji">📱</span> Pass &amp; Play</button>
          <button class="btn ghost" data-act="replays">🎬 Replays</button>
          <button class="btn live-btn" data-act="live"><span class="live-dot" aria-hidden="true"></span> Watch Live Games <span class="live-n" hidden></span></button>
        </div>
      </div>
    </div>`);
  const input = node.querySelector<HTMLInputElement>('input')!;
  input.addEventListener('focus', () => { if (!g.nameConfirmed) input.select(); });
  input.addEventListener('change', () => {
    saveNickname(input.value);
    input.value = g.name;
    if (g.nameConfirmed) node.querySelector('.nickname-hint')?.remove();
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  const online = presencePill();
  node.querySelector('.online-slot')!.replaceWith(online.node);
  const chip = profileChip();
  node.querySelector('.xp-slot')!.replaceWith(chip.node);
  const daily = mountDailyJourney();
  node.querySelector('.journey-slot')!.replaceWith(daily.node);
  const liveN = node.querySelector<HTMLElement>('.live-n')!;
  const stopBulletin = mountBulletin(node);
  const offLive = onPresence((c) => {
    const n = c?.games ?? 0;
    liveN.hidden = n === 0;
    liveN.textContent = String(n);
    node.querySelector('[data-act=live]')!.setAttribute('aria-label', n ? `Watch Live Games, ${n} live` : 'Watch Live Games');
  });
  node.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!b) return;
    const act = b.dataset.act!;
    if (['quick', 'friends', 'bot', 'hotseat'].includes(act)) track('mode_selected', { mode: act });
    switch (act) {
      case 'quick': return quickMatch();
      case 'friends': return friends();
      case 'bot': return localSetup('bot');
      case 'hotseat': return localSetup('hotseat');
      case 'live': return liveGames();
      case 'replays': return openLibrary();
      case 'lb': track('leaderboard_opened'); return leaderboard();
      case 'help': track('how_to_play_opened'); return howTo();
      case 'news': return void showWhatsNew('menu');
      case 'bg': return openBackgroundPicker();
      case 'wardrobe': return openWardrobe(() => { node.querySelector('.me-pawn')!.innerHTML = myPawn(); });
      case 'sfx': setSfx(!sfxEnabled()); b.classList.toggle('off', !sfxEnabled()); return;
      case 'music': unlockAudio(); setMusic(!musicEnabled()); b.classList.toggle('off', !musicEnabled()); return;
    }
  });
  const offHall = mountHall(node);
  const offInstall = mountInstallChip(node);
  void whatsNewHasUnseen().then((unseen) => {
    if (unseen) node.querySelector('.wn-dot')?.removeAttribute('hidden');
  });
  fetchProfile(g.id).then((p) => {
    if (p && p.games > 0) {
      node.querySelector('.stats')!.textContent = `⭐ ${p.rating} rating · ${p.wins} wins in ${p.games} online games`;
    }
  }).catch(() => { /* offline is fine */ });
  show(node, () => { online.stop(); stopBulletin(); offLive(); chip.stop(); offInstall(); offHall(); daily.stop(); }, 'menu');
}

// ------------------------------------------------------------ live games

function liveGames() {
  const screen = liveScreen({
    onBack: menu,
    onQuickMatch: () => { track('mode_selected', { mode: 'quick', from: 'live_list' }); quickMatch(); },
    onFirstLoad: (l) => track('live_list_opened', {
      games: l.games.length,
      quick: l.games.filter((g) => g.matchmade).length,
    }),
    onWatch: (g) => joinRoom(g.code, g.matchmade ? 'quick' : 'friends', { watch: true, via: 'list' }),
  });
  show(screen.node, screen.stop, 'other', { mode: 'spectate' });
}

function backBar() {
  return `<div class="toprow"><button class="iconbtn" data-act="back" aria-label="Back">←</button></div>`;
}

function seg(name: string, opts: [string, string][], value: string) {
  return `<div class="seg" data-seg="${name}">${opts.map(([v, label]) =>
    `<button data-v="${v}" class="${v === value ? 'on' : ''}">${label}</button>`).join('')}</div>`;
}

function bindSegs(node: HTMLElement, onChange: (name: string, v: string) => void) {
  node.querySelectorAll<HTMLElement>('[data-seg]').forEach((s) => {
    s.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-v]');
      if (!b) return;
      s.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      onChange(s.dataset.seg!, b.dataset.v!);
    });
  });
}

// ----------------------------------------------------------- quick match

async function quickMatch() {
  if (!guest().nameConfirmed && !await confirmNickname()) return;
  let size: PlayerCount = 2;
  const node = el(`
    <div class="screen">
      ${backBar()}
      <div class="card stack">
        <h2>⚡ Quick Match</h2>
        <p class="muted center">Get matched with random players online.</p>
        ${seg('size', [['2', '2 Players'], ['4', '4 Players']], '2')}
        <div class="battle-options" hidden>${seg('battle', [['ffa', 'Free For All'], ['team', '2v2 Team Battle']], 'ffa')}</div>
        <p class="muted center sizehint">Classic duel: 10 walls each.</p>
        <button class="btn" data-act="go">Find a match</button>
      </div>
    </div>`);
  let battle = false;
  bindSegs(node, (name, v) => {
    if (name === 'battle') battle = v === 'team'; else size = v === '4' ? 4 : 2;
    node.querySelector<HTMLElement>('.battle-options')!.hidden = size !== 4;
    node.querySelector('.sizehint')!.textContent = size === 4 && battle ? 'Four humans · Opposite · Unrated' : size === 4
      ? 'Four-way chaos: 5 walls each. Bots fill empty seats after 45s.' : 'Classic duel: 10 walls each.';
  });
  node.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (a === 'back') menu();
    if (a === 'go') matchmaking(size, size === 4 && battle);
  });
  show(node);
}

function matchmaking(size: PlayerCount, battle = false) {
  const started = Date.now();
  let since = started;
  let waiting = 1;
  let retrying = false;
  const node = el(`
    <div class="screen">
      <div class="card stack center">
        <h2>Finding players…</h2>
        <div class="searching">${Array.from({ length: size }, (_, i) => `<div class="avatar c${i}"></div>`).join('')}</div>
        <div class="bigtime">0:00</div>
        <p class="muted status">Connecting…</p>
        <button class="btn green" data-act="bot" hidden>🤖 Play a bot instead</button>
        <button class="btn ghost" data-act="cancel">Cancel</button>
      </div>
    </div>`);
  const status = node.querySelector('.status')!;
  let outcome: 'matched' | 'failed' | 'bot' | null = null;
  const waited = () => Math.round((Date.now() - started) / 1000);
  track('matchmaking_started', { players: size });
  setPresence('queue');
  const q = new MatchQueue(size, (m) => {
    if (m.t === 'queued') {
      since = m.since;
      waiting = m.waiting;
      retrying = !!m.retrying;
    } else if (m.t === 'matched') {
      outcome = 'matched';
      track('matchmaking_matched', { players: size, wait_s: waited(), humans_waiting: waiting });
      sfx.start();
      joinRoom(m.code, 'quick');
    }
  }, (code) => {
    outcome = 'failed';
    track('matchmaking_failed', { players: size, wait_s: waited() });
    toast(code === 1013 ? 'Could not start a match. Please try again.' : 'Lost connection to matchmaking.');
    menu();
  }, battle);
  const timer = window.setInterval(() => {
    const secs = Math.floor((Date.now() - started) / 1000);
    node.querySelector('.bigtime')!.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    if (size === 4) {
      const fill = Math.max(0, Math.ceil((since + 45_000 - Date.now()) / 1000));
      status.textContent = battle ? `${waiting} of 4 players · Team Battle` : `${waiting} of 4 players here · bots join in ${fill}s`;
    } else {
      status.textContent = waiting > 1 ? 'Preparing match…' : 'Waiting for an opponent…';
      if (secs >= 20) node.querySelector<HTMLElement>('[data-act=bot]')!.hidden = false;
    }
    if (retrying) status.textContent = 'Still in line · retrying room setup…';
  }, 250);
  node.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (a === 'cancel') menu();
    if (a === 'bot') {
      outcome = 'bot';
      track('matchmaking_bot_fallback', { players: size, wait_s: waited() });
    }
    if (a === 'bot') startLocal('bot', 2, [
      { kind: 'local', name: guest().name, cos: equipped(), gm: isGm() },
      { kind: 'bot', level: 'medium', name: 'Bumble (bot)' },
    ]);
  });
  show(node, () => {
    clearInterval(timer);
    q.cancel();
    if (!outcome) track('matchmaking_cancelled', { players: size, wait_s: waited() });
  });
}

// --------------------------------------------------------------- friends

function friends() {
  let size: PlayerCount = 2;
  const node = el(`
    <div class="screen">
      ${backBar()}
      <div class="card stack">
        <h2>🎉 Play with Friends</h2>
        ${seg('size', [['2', '2 Players'], ['4', '4 Players']], '2')}
        <div class="battle-options" hidden>${seg('battle', [['ffa', 'Free For All'], ['team', '2v2 Team Battle']], 'ffa')}</div>
        <button class="btn blue" data-act="create">Create a room</button>
        <h3 class="center">or join with a code</h3>
        <div class="row">
          <input class="text code" maxlength="5" placeholder="ABCDE" aria-label="Room code" autocomplete="off" autocapitalize="characters" />
        </div>
        <div class="row join-row">
          <button class="btn" data-act="join">Join room</button>
          <button class="btn ghost" data-act="watch" aria-label="Watch the game in this room">👀 Watch</button>
        </div>
        <p class="muted center">Game already started? You can still watch it live.</p>
      </div>
    </div>`);
  let battle = false;
  bindSegs(node, (name, v) => {
    if (name === 'battle') battle = v === 'team'; else size = v === '4' ? 4 : 2;
    node.querySelector<HTMLElement>('.battle-options')!.hidden = size !== 4;
  });
  const input = node.querySelector<HTMLInputElement>('input')!;
  const join = async (watch: boolean) => {
    const code = input.value.trim().toUpperCase();
    if (!isValidCode(code)) { toast('Room codes have 5 letters or numbers.'); sfx.invalid(); return; }
    const info = await roomInfo(code).catch(() => null);
    if (!info) {
      track('room_join_failed', { reason: 'not_found', via: watch ? 'watch' : 'code' });
      toast('No room with that code.');
      sfx.invalid();
      return;
    }
    if (!node.isConnected || (!watch && !await confirmNickname())) return;
    if (!watch) track('room_joined', { via: 'code', players: info.size });
    joinRoom(code, 'friends', { watch, via: 'code' });
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') void join(false); });
  node.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]');
    const a = b?.dataset.act;
    if (a === 'back') menu();
    if (a === 'join') void join(false);
    if (a === 'watch') void join(true);
    if (a === 'create') {
      if (!await confirmNickname()) return;
      b!.disabled = true;
      try {
        const code = await createRoom(size, size === 4 && battle);
        track('room_created', { players: size });
        joinRoom(code, 'friends');
      } catch (err) {
        toast((err as Error).message);
        b!.disabled = false;
      }
    }
  });
  show(node);
}

// ------------------------------------------------------------ online room

interface JoinOpts {
  /** Ask to watch rather than play. */
  watch?: boolean;
  /** How the player got here, for analytics. */
  via?: 'code' | 'link' | 'list';
}

function joinRoom(code: string, kind: MatchKind, opts: JoinOpts = {}) {
  setUrlRoom(code, opts.watch);
  setPresence(opts.watch ? 'watch' : 'online');
  const conn = new RoomConnection(code, { watch: opts.watch, badges: !opts.watch });
  let seat = -1;
  let game: GameScreen | null = null;
  let session: OnlineSession | null = null;
  let lobbyNode: HTMLElement | null = null;
  // Spectating analytics: set when the room makes us a watcher.
  let watchStart = 0;
  let watchMax = 0;
  let watchEmotes = 0;
  let watchSawResult = false;
  const endWatch = () => {
    if (!watchStart) return;
    watchEmotes += game?.emotesSent ?? 0;
    watchSawResult ||= game?.sawResult ?? false;
    track('spectate_ended', {
      duration_s: Math.round((Date.now() - watchStart) / 1000),
      saw_result: watchSawResult,
      emotes: watchEmotes,
      watchers_max: watchMax,
    });
    watchStart = 0;
  };

  const loading = el(`<div class="screen"><div class="card center"><h2>${opts.watch ? 'Watching' : 'Joining'} ${esc(code)}…</h2>
    <div class="searching"><div class="avatar c0"></div><div class="avatar c1"></div></div></div></div>`);
  show(loading, () => { endWatch(); off(); offStatus(); game?.destroy(); session?.detach(); conn.close(); }, 'lobby', { mode: opts.watch ? 'spectate' : 'online' });

  const enterGame = (room: RoomView) => {
    if (game) return;
    session = new OnlineSession(conn, seat, room);
    game = new GameScreen({
      session,
      kind: room.matchmade ? 'quick' : kind,
      title: room.matchmade ? 'Quick Match' : `Room ${room.code}`,
      onExit: () => { session?.leave(); menu(); },
    });
    lobbyNode = null;
    app.replaceChildren(game.root);
    if (!app.hidden) setPerfScene('game', { mode: session.watching ? 'spectate' : 'online', players: room.size });
  };

  const off = conn.on((m) => {
    if (m.t === 'badges') {
      const names = AWARDS.filter(b => m.ids.includes(b.id)).map(b => b.name);
      if (m.ids.includes('kingslayer')) {
        void awardKingslayer().then(xp => toast('🏅 ' + names.join(' · ') + (xp ? ' · +' + xp + ' XP' : ''), 7000));
      } else if (names.length) toast('🏅 Badge earned · ' + names.join(' · '), 5000);
      return;
    }
    if ('room' in m && m.room && watchStart) watchMax = Math.max(watchMax, m.room.spectators ?? 0);
    if (m.t === 'welcome') {
      seat = m.seat;
      if (m.spectator && !watchStart) {
        watchStart = Date.now();
        watchMax = m.room.spectators ?? 1;
        setPresence('watch');
        setUrlRoom(code, true);
        track('spectate_started', {
          // auto: asked to play, but the game had started or the room was full.
          via: opts.watch ? (opts.via ?? 'code') : 'auto',
          phase: m.room.phase,
          players: m.room.size,
          matchmade: m.room.matchmade,
          watchers: m.room.spectators ?? 1,
        });
        if (!opts.watch && m.room.phase !== 'lobby') toast('This game already started. You are watching 👀');
        else if (!opts.watch) toast('This room is full. You are watching 👀');
      }
      if (m.room.phase === 'lobby') lobby(m.room); else enterGame(m.room);
    } else if (m.t === 'room' && !game) {
      if (m.room.phase === 'lobby') lobby(m.room);
      else { sfx.start(); enterGame(m.room); }
    } else if (m.t === 'error' && !game) {
      if (FATAL_ROOM_ERRORS.includes(m.code)) {
        if (m.code !== 'kicked' && m.code !== 'replaced') track('room_join_failed', { reason: m.code, via: opts.watch ? 'watch' : kind === 'quick' ? 'matchmaking' : 'room' });
        toast(m.message);
        menu();
      } else toast(m.message);
    }
  });
  const offStatus = conn.onStatus((online) => game?.setOnline(online));

  function lobby(room: RoomView) {
    const isHost = seat >= 0 && room.hostSeat === seat;
    const watching = seat < 0;
    const link = `${location.origin}/?room=${room.code}`;
    const mySlot = seat;
    const seats = room.seats.map((s, slot) => {
      const tags: string[] = [];
      if (s.gm && !s.empty) tags.push(GM_TAG);
      if (slot === room.hostSeat && !s.empty && !s.bot) tags.push('<span class="tag host">HOST</span>');
      if (s.bot) tags.push(`<span class="tag bot">BOT · ${s.level}</span>`);
      // Lobby slots are stable across formations, board colors follow clockwise seats.
      const i = colorSeat(room, slot);
      const seat = mySlot < 0 ? -1 : colorSeat(room, mySlot);
      const controls = isHost && !(room.battle && s.empty) && !room.matchmade && slot !== mySlot
        ? (s.empty
          ? `<select data-addbot="${slot}"><option value="">+ Add bot</option><option value="easy">Easy bot</option><option value="medium">Medium bot</option><option value="hard">Hard bot</option></select>`
          : `<button class="btn small white" data-kick="${slot}">✕</button>`)
        : '';
      return `<div class="seat ${s.empty ? 'empty' : ''} ${i === seat ? 'me' : ''}">
        ${avatarPortrait(i, s)}
        <div class="name">${room.battle ? `<span class="team-label ${slot < 2 ? 'A' : 'B'}">${['A1', 'A2', 'B1', 'B2'][slot]}</span>` : ''}${s.empty ? `<span class="muted">${esc(room.matchmade ? s.name : 'Open seat')}</span>` : esc(s.name)}${i === seat ? ' (you)' : ''}<small style="display:block">${titleName(s.cos?.title)}</small></div>
        ${tags.join('')}${slotControls(room, slot, mySlot)}${controls}</div>`;
    }).join('');
    const node = el(`
      <div class="screen">
        ${backBar()}
        <div class="card stack">
          <h2>${room.matchmade ? 'Match found!' : 'Room'}</h2>
          ${room.matchmade ? '<p class="muted center">Waiting for everyone to connect…</p>' : `
          <div class="code-big">${esc(room.code)}</div>
          <div class="row">
            <button class="btn small white" data-act="copy">📋 Copy link</button>
            ${'share' in navigator ? '<button class="btn small white" data-act="share">📤 Share</button>' : ''}
          </div>`}
          ${teamLobby(room, seat)}
          <div class="seats">${seats}</div>
          ${room.matchmade || watching ? '' : `
          <label class="listed-toggle ${isHost ? '' : 'readonly'}">
            <span class="lt-txt">👀 <b>Show in Live Games</b><small>${isHost
              ? 'Anyone can find and watch your game.' : 'The host decides if anyone can find and watch this game.'}</small></span>
            <input type="checkbox" data-act="listed" ${room.listed ? 'checked' : ''} ${isHost ? '' : 'disabled'} aria-label="Show in Live Games" />
          </label>`}
          ${room.spectators > 0 ? `<p class="muted center">👀 ${room.spectators} watching</p>` : ''}
          ${watching ? '<p class="muted center">👀 You are watching. The game shows up here when it starts.</p>' : room.matchmade ? '' : isHost
      ? room.battle ? `<button class="btn green" data-act="start" ${room.seats.every(s => s.connected && !s.empty) ? '' : 'disabled'}>Start Team Battle</button>` : '<button class="btn green" data-act="start">▶ Start game</button><p class="muted center">Empty seats become medium bots.</p>'
            : '<p class="muted center">Waiting for the host to start…</p>'}
        </div>
      </div>`);
    node.addEventListener('click', async (e) => {
      const t = e.target as HTMLElement;
      const a = t.closest<HTMLElement>('[data-act]')?.dataset.act;
      const kick = t.closest<HTMLElement>('[data-kick]')?.dataset.kick;
      if (a === 'back') { conn.send({ t: 'leave' }); menu(); }
      if (a === 'start') conn.send({ t: 'start' });
      if (a === 'copy') {
        try { await navigator.clipboard.writeText(link); toast('Link copied! Send it to your friends.'); } catch { toast(link, 5000); }
      }
      if (a === 'share') {
        try { await navigator.share({ title: 'Quoridor Party', text: `Join my Quoridor room ${room.code}!`, url: link }); } catch { /* cancelled */ }
      }
      if (kick) conn.send({ t: 'kick', seat: Number(kick) });
    });
    node.querySelector<HTMLInputElement>('input[data-act=listed]')?.addEventListener('change', (e) => {
      const on = (e.target as HTMLInputElement).checked;
      track('room_listed_changed', { listed: on });
      conn.send({ t: 'listed', on });
    });
    node.querySelectorAll<HTMLSelectElement>('[data-addbot]').forEach((s) => {
      s.addEventListener('change', () => {
        if (s.value) conn.send({ t: 'addBot', seat: Number(s.dataset.addbot), level: s.value as BotLevel });
      });
    });
    if (room.battle) bindTeam(node, conn);
    if (lobbyNode) node.style.animation = 'none';
    lobbyNode = node;
    app.replaceChildren(node);
    if (!app.hidden) setPerfScene('lobby', { mode: watching ? 'spectate' : 'online', players: room.size });
  }
}

// ----------------------------------------------------------- local games

function localSetup(kind: 'bot' | 'hotseat') {
  let size: PlayerCount = 2;
  let level: BotLevel = 'medium';
  const types: string[] = ['local', 'local', 'local', 'local'];
  const names = [guest().name, 'Player 2', 'Player 3', 'Player 4'];
  const node = el(`
    <div class="screen">
      ${backBar()}
      <div class="card stack">
        <h2>${kind === 'bot' ? '🤖 Vs Bot' : '📱 Pass &amp; Play'}</h2>
        <p class="muted center">${kind === 'bot' ? 'Practice against the computer.' : 'Share one device and take turns.'}</p>
        ${seg('size', [['2', '2 Players'], ['4', '4 Players']], '2')}
        ${kind === 'bot' ? seg('level', [['easy', '😊 Easy'], ['medium', '😎 Medium'], ['hard', '😈 Hard'], ['champion', '👑 Champ']], 'medium') : '<div class="seats"></div>'}
        <button class="btn green" data-act="go">▶ Play!</button>
      </div>
    </div>`);
  const renderSeats = () => {
    const s = node.querySelector('.seats');
    if (!s) return;
    s.innerHTML = Array.from({ length: size }, (_, i) => `
      <div class="seat"><div class="avatar c${i}"></div>
        <input class="text" maxlength="16" data-name="${i}" value="${esc(names[i])}" aria-label="${COLOR_NAMES[i]} name" />
        <select data-type="${i}">
          ${[['local', '🙂 Human'], ['easy', '🤖 Easy'], ['medium', '🤖 Medium'], ['hard', '🤖 Hard'], ['champion', '👑 Champion']]
            .map(([v, l]) => `<option value="${v}" ${types[i] === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>`).join('');
    s.querySelectorAll<HTMLInputElement>('[data-name]').forEach((inp) => {
      inp.addEventListener('input', () => { names[Number(inp.dataset.name)] = inp.value; });
    });
    s.querySelectorAll<HTMLSelectElement>('[data-type]').forEach((sel) => {
      sel.addEventListener('change', () => { types[Number(sel.dataset.type)] = sel.value; });
    });
  };
  renderSeats();
  bindSegs(node, (name, v) => {
    if (name === 'size') { size = v === '4' ? 4 : 2; renderSeats(); }
    if (name === 'level') level = v as BotLevel;
  });
  node.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (a === 'back') menu();
    if (a !== 'go') return;
    const botNames = ['Bumble', 'Pip', 'Waffles', 'Noodle'];
    // The champions are the number one, and their names say so.
    const champNames = ['Numero Uno', 'The Champ', 'Big Boss', 'Top Dog'];
    const botName = (i: number, lv: BotLevel) => `${lv === 'champion' ? champNames[i] : botNames[i]} (bot)`;
    const cfg: LocalSeatConfig[] = Array.from({ length: size }, (_, i) => {
      if (kind === 'bot') {
        return i === 0 ? { kind: 'local', name: guest().name, cos: equipped(), gm: isGm() }
          : { kind: 'bot', level, name: botName(i, level) };
      }
      const t = types[i];
      // Seat 1 is this device's owner; the others are friends on the same phone.
      return t === 'local' ? { kind: 'local', name: (names[i] || COLOR_NAMES[i]).slice(0, 16), cos: i === 0 ? equipped() : undefined, gm: i === 0 && isGm() }
        : { kind: 'bot', level: t as BotLevel, name: botName(i, t as BotLevel) };
    });
    startLocal(kind, size, cfg);
  });
  show(node);
}

function startLocal(kind: 'bot' | 'hotseat', size: PlayerCount, cfg: LocalSeatConfig[]) {
  setPresence(kind === 'bot' ? 'bot' : 'local', kind === 'bot' ? 1 : cfg.filter((c) => c.kind === 'local').length);
  const session = new LocalSession(size, cfg, kind);
  const game = new GameScreen({
    session,
    kind,
    title: kind === 'hotseat' ? 'Pass & Play' : 'Vs Bot',
    onExit: () => menu(),
  });
  const levels = [...new Set(cfg.filter(c => c.kind === 'bot').map(c => c.level ?? 'medium'))];
  show(game.root, () => { session.leave(); game.destroy(); }, 'game', {
    mode: kind, players: size, difficulty: levels.length > 1 ? 'mixed' : levels[0],
  });
}

// ------------------------------------------------------------- modals

function modal(inner: string): HTMLElement {
  const node = el(`<div class="overlay" style="position:fixed"><div class="card">${inner}
    <button class="btn ghost" data-act="close" style="margin-top:14px">Close</button></div></div>`);
  node.addEventListener('click', (e) => {
    if (e.target === node || (e.target as HTMLElement).closest('[data-act=close]')) node.remove();
  });
  document.body.appendChild(node);
  return node;
}

function leaderboard() {
  const m = modal('<h2>🏆 Leaderboard</h2><div class="modal-list"><p class="muted center">Loading…</p></div>');
  fetchLeaderboard().then((rows) => {
    m.querySelector('.modal-list')!.innerHTML = rows.length ? rows.map((r, i) => `
      <div class="lb-row"><span class="rank">${['🥇', '🥈', '🥉'][i] ?? i + 1}</span>
        <span class="n">${esc(r.name)}</span><span class="muted">${r.wins}W/${r.games}</span><span class="r">${r.rating}</span></div>`).join('')
      : '<p class="muted center">No ranked games yet. Be the first!</p>';
  }).catch(() => {
    m.querySelector('.modal-list')!.innerHTML = '<p class="muted center">Leaderboard is offline right now.</p>';
  });
}

function howTo() {
  modal(`<h2>❓ How to play</h2>
    <ol class="howto">
      <li><b>Goal:</b> be the first to reach the opposite side of the board (the stripe in your color).</li>
      <li><b>On your turn</b> either <b>move</b> one step, or <b>place a wall</b> to slow others down.</li>
      <li>Walls are two cells long and can't cross other walls. You can never fully block anyone's path.</li>
      <li>Face to face with another pawn? <b>Jump over it!</b> If a wall or pawn is behind it, hop diagonally.</li>
      <li>2 players get 10 walls each, 4 players get 5. Online turns last 30 seconds.</li>
      <li><b>Oops?</b> Tap <b>↩️ Undo</b> to ask to take back your last move. It only happens if your opponents say OK (bots always do). ${MAX_UNDOS} undos per game.</li>
    </ol>
    <p class="muted">Desktop: hover a groove to preview a wall, right-click or R to rotate, Ctrl+Z to ask for an undo. Phone: tap 🧱 Wall, tap a spot, tap again to place.</p>`);
}

// ----------------------------------------------------------------- boot

const embeddedReplay = location.hash.startsWith('#replay=') ? location.hash.slice(8) : '';
const communityId = location.hash.startsWith('#community=') ? location.hash.slice(11) : '';
if (embeddedReplay || communityId) history.replaceState(history.state, '', location.pathname + location.search);
const params = new URLSearchParams(location.search);
const deepRoom = (params.get('room') ?? '').toUpperCase();
initAnalytics();
initPerformanceTelemetry();
registerProps({ level: xpLevel() });
onProgress(() => registerProps({ level: xpLevel() }));
void refreshJourney().catch(() => {});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void refreshJourney().catch(() => {});
});
const gmChecked = initGm();
initPwa();
startPresence();
if (isValidCode(deepRoom)) {
  const watch = params.get('watch') === '1';
  void gmChecked.finally(async () => {
    if (!watch && !await confirmNickname()) return menu();
    if (!watch) track('room_joined', { via: 'link' });
    joinRoom(deepRoom, 'friends', { watch, via: 'link' });
  });
}
else if (!embeddedReplay && !communityId && !params.has('replay') && ['2', '4'].includes(params.get('quick') ?? '')) {
  const size = params.get('quick') === '4' ? 4 : 2;
  const url = new URL(location.href);
  url.searchParams.delete('quick');
  url.searchParams.delete('battle');
  history.replaceState(history.state, '', url);
  void gmChecked.finally(() => matchmaking(size, size === 4 && params.get('battle') === '1'));
}
else {
  menu();
  if (communityId) void openLink(communityId, 'community');
  else if (embeddedReplay) void openLink(embeddedReplay, 'embedded');
  else if (params.has('replay')) void openLink(params.get('replay')!);
  else void maybeShowWhatsNew(() => app.querySelector('.wn-dot')?.setAttribute('hidden', ''));
}

