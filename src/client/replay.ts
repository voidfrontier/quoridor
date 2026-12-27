import { refreshJourney } from './progress';
import { team } from '../shared/rules';
import { type Replay } from '../shared/replay';
import { track } from './analytics';
import { BoardView } from './game/board';
import { sfx, sfxEnabled, setSfx } from './audio';
import { supported, type Recording } from './recordings';
import { el, esc, toast } from './ui';
import { addShareButton, cards, closeSheet, fetchReplay, unpackReplay, page, sheet, summary } from './replay-pages';
import { fetchCommunityRecording } from './community';
import { showLibrary } from './replay-library';
import { duration, isReaction, markerGroups, replayIndex, stats, type RecordedEvent } from './replay-model';
import type { Session } from './session';
import './replay.css';

export function openLibrary() {
  showLibrary(watch);
}

export async function openLink(code: string, kind: 'legacy' | 'embedded' | 'community' = 'legacy') {
  history.replaceState(history.state, '', location.pathname);
  try {
    if (kind === 'community') {
      watch(await fetchCommunityRecording(code));
      track('public_replay_opened');
      return;
    }
    const embedded = kind === 'embedded';
    const replay = embedded ? await unpackReplay(code) : await fetchReplay(code);
    if (!supported(replay)) throw Error();
    watch(embedded ? { replay } : { replay, code });
  } catch {
    toast('Replay unavailable or expired.');
  }
}

const labels = {
  smart: 'Skip waits over 2 seconds',
  reactions: 'Emotes and throws',
  spectators: 'Spectator reactions',
  markers: 'Timeline markers',
};
const speeds = [0.5, 1, 2, 4];
const prefKey = 'party.playback.v2';
function preferences() {
  const defaults = { speed: 1, smart: true, reactions: true, spectators: true, markers: true };
  try {
    const saved = JSON.parse(localStorage.getItem(prefKey) ?? '{}');
    if (speeds.includes(saved.speed)) defaults.speed = saved.speed;
    for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
      if (typeof saved[key] === 'boolean') defaults[key] = saved[key];
    }
  } catch {
    /* Defaults also work without storage. */
  }
  return defaults;
}

function description(r: Replay, e: RecordedEvent) {
  const name = r.names[e.seat] ?? 'Spectator';
  switch (e.t) {
    case 'control':
      return e.bot ? '🤖 Bot takes over for ' + name : '👤 ' + name + ' returns';
    case 'undo':
      return '↶ ' + name + ' undid a move';
    case 'out':
      return '🏳️ ' + name + ' forfeited';
    case 'throw':
      return name + ' ' + e.s + ' → ' + r.names[e.to];
    case 'emote':
      return name + ' ' + e.e;
    case 'play':
      return (e.auto ? '⏰ ' : '') + name + (e.a.type === 'wall' ? ' placed a wall' : ' moved');
  }
}

export function watch(item: Recording, session?: Session, onRematch?: () => void) {
  const { replay: r } = item;
  const { states, move, takeover, step } = replayIndex(r);
  const n = r.events.length;
  const count = stats(r);
  const prefs = preferences();
  const { root, close } = page(
    'viewer',
    `<div class="game">
    <div class="topbar">
      <button class="iconbtn leave" aria-label="Back">✕</button>
      <strong class="roomcode">🎬 REPLAY</strong>
      <button class="iconbtn rotate" title="Rotate board (R)" aria-label="Rotate board">🔄</button>
      <button class="iconbtn sound" title="Sound (M)" aria-label="Sound effects">🔊</button>
      <button class="iconbtn settings" aria-label="Replay settings">⚙️</button>
    </div>
    <div class="players ${r.names.length === 4 ? 'p4' : ''}"></div>
    <div class="boardwrap"></div>
    <div class="controls"><section class="card transport">
      <div class="counter"><strong></strong><span></span></div>
      <output></output>
      <div class="track"><div class="markers"></div>
      <input aria-label="Replay timeline" type="range" min="0" max="${n}" value="0"></div>
      <div class="buttons">
        <button class="btn ghost small start" aria-label="Start">⏮</button>
        <button class="btn ghost small prev" aria-label="Previous move">◀</button>
        <button class="btn small primary" aria-label="Play or pause">Pause</button>
        <button class="btn ghost small next" aria-label="Next move">▶</button>
        <button class="btn ghost small end" aria-label="End">⏭</button>
      </div>
      <nav class="seg">${speeds.map((v) => `<button>${v}×</button>`).join('')}</nav>
      <div class="replay-share"></div>
    </section></div>
    </div>`,
    r.names.length,
  );
  const q = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const board = new BoardView(q('.boardwrap'), { onAction() {}, onInvalid() {} });
  let perspective = item.seat ?? 0;
  const winnerName = (i: number) => r.info?.formation ? 'Team ' + team(r.info.formation, i) : r.names[i];
  const rotate = () => board.setViewSeat(perspective, r.names.length, r.info?.formation);
  rotate();
  if (r.info) board.setLooks(r.info.seats.map((s) => s.cos));
  const slider = q<HTMLInputElement>('input');
  const primary = q<HTMLButtonElement>('.primary');
  const sound = () => {
    q('.sound').textContent = sfxEnabled() ? '🔊' : '🔇';
    q('.sound').classList.toggle('off', !sfxEnabled());
  };
  sound();
  q('.sound').onclick = () => {
    setSfx(!sfxEnabled());
    sound();
  };
  q('.rotate').onclick = () => {
    perspective = (perspective + 1) % r.names.length;
    rotate();
  };
  addShareButton(q('.replay-share'), item);
  let i = 0,
    timer = 0,
    celebration = 0,
    running = true,
    busy = false,
    closed = false;
  let pending: number | undefined;
  let remaining = 1000,
    due = 0;
  const shown = (e: RecordedEvent) =>
    !isReaction(e) || (prefs.reactions && (e.seat >= 0 || prefs.spectators));
  function gap() {
    const ms = (r.events[i]?.ms ?? 0) - (r.events[i - 1]?.ms ?? 0);
    return Math.min(ms, prefs.smart ? 2000 : Infinity) / prefs.speed;
  }
  function pause() {
    if (timer) remaining = Math.max(0, due - performance.now());
    clearTimeout(timer);
    timer = 0;
    running = false;
    primary.textContent = i === n ? 'Restart' : 'Play';
  }
  function schedule() {
    if (!running || busy || closed || i === n) return;
    clearTimeout(timer);
    due = performance.now() + remaining;
    timer = window.setTimeout(() => {
      timer = 0;
      void render(i + 1, true);
    }, remaining);
  }
  function restart() {
    closeSheet(root);
    cancelEffects();
    running = true;
    primary.textContent = 'Pause';
    void render(0);
  }
  function toggle() {
    if (running) return pause();
    if (i === n) {
      if (!busy) restart();
      return;
    }
    running = true;
    primary.textContent = 'Pause';
    schedule();
  }
  function cancelEffects() {
    clearTimeout(celebration);
    root.querySelectorAll('.effect').forEach((x) => x.remove());
  }
  function seek(index: number) {
    pause();
    cancelEffects();
    if (busy) {
      pending = index;
      return;
    }
    void render(index);
  }
  function finish() {
    pause();
    const winner = states[n].winner;
    if (winner == null) return;
    if (item.community) track('public_replay_completed');
    sfx.win();
    board.celebrate(winner);
    celebration = window.setTimeout(() => {
      if (closed || i !== n || root.querySelector('.overlay')) return;
      const dialog = sheet(
        root,
        `<h2>🏆 ${esc(winnerName(winner))} wins!</h2>
        <strong>Replay finished</strong>${summary(r)}
        <button class="btn again">▶ Watch again</button>
        <div class="replay-share"></div><button class="btn ghost back">← Back</button>`,
      );
      addShareButton(dialog.querySelector('.replay-share')!, item);
      dialog.querySelector<HTMLButtonElement>('.again')!.onclick = restart;
      dialog.querySelector<HTMLButtonElement>('.back')!.onclick = leave;
      dialog.querySelector('[data-dismiss]')!.textContent = 'View final board';
    }, 1600);
  }
  function update() {
    const e = r.events[i - 1];
    const state = states[i];
    slider.value = String(i);
    q('.players').innerHTML = cards(item, state, takeover[i]);
    q('.counter strong').textContent = 'Move ' + move[i] + ' / ' + count.moves;
    q('.counter span').textContent = duration(e?.ms ?? 0) + ' / ' + count.time;
    q('output').textContent =
      state.winner !== null
      ? '🏆 ' + winnerName(state.winner) + ' wins!'
        : e && shown(e)
          ? description(r, e)
          : r.names[state.turn] + ' to move';
    q<HTMLButtonElement>('.prev').disabled = q<HTMLButtonElement>('.start').disabled = i === 0;
    q<HTMLButtonElement>('.next').disabled = q<HTMLButtonElement>('.end').disabled = i === n;
    if (!running) primary.textContent = i === n ? 'Restart' : 'Play';
  }
  async function render(index: number, animate = false) {
    busy = true;
    i = index;
    update();
    const began = performance.now();
    const e = r.events[i - 1],
      state = states[i];
    if (animate && e?.t === 'play') await board.play(e.seat, e.a, state);
    else if (animate && e?.t === 'undo') await board.rewind(state);
    else if (!animate || e?.t === 'out') await board.sync(state);
    if (closed) return;
    busy = false;
    if (pending !== undefined) {
      const target = pending;
      pending = undefined;
      return void render(target);
    }
    if (e && shown(e) && (e.t === 'throw' || e.t === 'emote')) effect(root, board, e);
    if (i === n) {
      if (animate && running) finish();
      else pause();
      return;
    }
    remaining = i === 0 ? 1000 : Math.max(0, gap() - (performance.now() - began));
    schedule();
  }

  function markers() {
    const bar = q('.markers');
    bar.hidden = !prefs.markers;
    bar.replaceChildren();
    if (!prefs.markers) return;
    for (const group of markerGroups(r, bar.clientWidth, prefs.reactions, prefs.spectators)) {
      const k = group.includes(n) ? n : group[0];
      const e = r.events[k - 1];
      const symbol =
        k === n
          ? '🏆'
          : e.t === 'throw'
            ? e.s
            : e.t === 'emote'
              ? e.e.length <= 4
                ? e.e
                : '💬'
              : e.t === 'undo'
                ? '↶'
                : e.t === 'out'
                  ? '🏳️'
                  : e.t === 'control'
                    ? '🤖'
                    : e.auto
                      ? '⏰'
                      : '🧱';
      const marker = el<HTMLButtonElement>('<button></button>');
      marker.style.left = (100 * k) / n + '%';
      marker.textContent = symbol;
      marker.title = group.length === 1 ? description(r, e) : group.length + ' events';
      marker.setAttribute('aria-label', marker.title);
      if (group.length > 1) marker.append(el(`<small>${group.length}</small>`));
      marker.onclick = () => {
        if (group.length === 1) return seek(k);
        pause();
        const list = sheet(root, '<h2>Timeline</h2><div class="modal-list"></div>');
        for (const j of group) {
          const event = r.events[j - 1];
          const button = el<HTMLButtonElement>('<button class="btn small ghost"></button>');
          button.textContent = duration(event.ms) + ' · ' + description(r, event);
          button.onclick = () => {
            closeSheet(root);
            seek(j);
          };
          list.querySelector('.modal-list')!.append(button);
        }
      };
      bar.append(marker);
    }
  }
  const observer = new ResizeObserver(markers);
  observer.observe(q('.track'));
  const speedButtons = root.querySelectorAll<HTMLButtonElement>('nav button');
  function preferencesChanged() {
    try {
      localStorage.setItem(prefKey, JSON.stringify(prefs));
    } catch {
      /* session only */
    }
    speedButtons.forEach((b, j) => {
      b.classList.toggle('on', speeds[j] === prefs.speed);
      b.setAttribute('aria-pressed', String(speeds[j] === prefs.speed));
    });
    markers();
    update();
  }
  speedButtons.forEach(
    (b, j) =>
      (b.onclick = () => {
        const old = prefs.speed;
        if (timer) remaining = Math.max(0, due - performance.now());
        if (i > 0) remaining *= old / speeds[j];
        prefs.speed = speeds[j];
        preferencesChanged();
        schedule();
      }),
  );
  q('.settings').onclick = () => {
    pause();
    const panel = sheet(
      root,
      '<h2>Replay settings</h2><div class="options"></div><div class="replay-share"></div>',
    );
    addShareButton(panel.querySelector('.replay-share')!, item);
    for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
      const label = el(`<label><input type="checkbox"> ${labels[key]}</label>`);
      const input = label.querySelector('input')!;
      input.checked = prefs[key];
      input.onchange = () => {
        prefs[key] = input.checked;
        if (key === 'smart' && i > 0) remaining = gap();
        if (!input.checked) cancelEffects();
        preferencesChanged();
      };
      panel.querySelector('.options')!.append(label);
    }
  };
  slider.oninput = () => {
    pause();
    q('.counter strong').textContent = 'Move ' + move[Number(slider.value)] + ' / ' + count.moves;
  };
  slider.onchange = () => seek(Number(slider.value));
  primary.onclick = toggle;
  const jump = (delta: number) => seek(step(pending ?? i, delta));
  q('.prev').onclick = () => jump(-1);
  q('.next').onclick = () => jump(1);
  q('.start').onclick = () => seek(0);
  q('.end').onclick = () => seek(n);
  const wrap = q('.boardwrap');
  let down: PointerEvent | undefined;
  wrap.onpointerdown = (e) => {
    if (e.isPrimary && e.button === 0) {
      down = e;
      wrap.setPointerCapture(e.pointerId);
    }
  };
  wrap.onpointercancel = () => {
    down = undefined;
  };
  wrap.onpointerup = (e) => {
    if (!down || e.pointerId !== down.pointerId) return;
    const dx = e.clientX - down.clientX,
      dy = e.clientY - down.clientY;
    down = undefined;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) jump(dx < 0 ? 1 : -1);
    else if (Math.hypot(dx, dy) < 12) toggle();
  };
  const back = () => {
    if (!closeSheet(root)) leave();
  };
  q('.leave').onclick = back;
  root.addEventListener('replay-back', back);
  root.onkeydown = (e) => {
    const key = e.key.toLowerCase();
    if (key === 'escape') {
      e.preventDefault();
      back();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || root.querySelector('.overlay')) return;
    switch (key) {
      case ' ':
        toggle();
        break;
      case 'arrowleft':
        jump(e.shiftKey ? -5 : -1);
        break;
      case 'arrowright':
        jump(e.shiftKey ? 5 : 1);
        break;
      case 'home':
        seek(0);
        break;
      case 'end':
        seek(n);
        break;
      case 'r':
        q('.rotate').click();
        break;
      case 'm':
        q('.sound').click();
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  let dismissed = '';
  function rematch() {
    if (!session || closed) return;
    if (!session.ended) {
      leave();
      return;
    }
    const votes = session.rematchVotes();
    const others = votes.filter((v) => v !== session.viewSeat);
    const key = others.join(',');
    if (!key) dismissed = '';
    root.querySelector('.invite')?.remove();
    if (!key || key === dismissed || votes.includes(session.viewSeat!)) return;
    const invite =
      el(`<aside class="invite card"><strong>🔁 ${esc(session.seats[others[0]].name)} wants a rematch!</strong>
      <button class="btn small green">Join rematch</button><button class="btn small ghost">Dismiss</button></aside>`);
    invite.querySelector<HTMLButtonElement>('.green')!.onclick = () => {
      leave();
      if (onRematch) onRematch(); else session.rematch();
    };
    invite.querySelector<HTMLButtonElement>('.ghost')!.onclick = () => {
      dismissed = key;
      invite.remove();
    };
    root.append(invite);
  }
  const unsubscribe =
    session?.mode === 'online'
      ? session.on((e) => {
          if (e.k === 'room' || e.k === 'sync') rematch();
          if (e.k === 'error') root.querySelector('.invite')?.remove();
        })
      : undefined;
  function leave() {
    if (closed) return;
    closed = true;
    unsubscribe?.();
    observer.disconnect();
    pause();
    cancelEffects();
    board.destroy();
    close();
  }
  preferencesChanged();
  if (unsubscribe) rematch();
  void render(0).then(() => {
    if (!closed) void refreshJourney(item.community ? 'community_replay' : 'open_replay').catch(() => {});
  });
}

function effect(d: HTMLElement, board: BoardView, e: Extract<RecordedEvent, { t: 'throw' | 'emote' }>) {
  const box = d.getBoundingClientRect();
  const from = board.pawnPoint(e.seat) ?? { x: box.left + box.width / 2, y: box.bottom - 120 };
  const to = e.t === 'throw' ? board.pawnPoint(e.to) : null;
  const icon = el('<span class="effect"></span>');
  icon.textContent = e.t === 'throw' ? e.s : e.e;
  const phrase = e.t === 'emote' && e.e.length > 4;
  if (phrase) icon.classList.add('phrase');
  icon.style.left = Math.max(4, Math.min(from.x - box.left - 14, box.width * (phrase ? 0.44 : 0.92))) + 'px';
  icon.style.top = from.y - box.top + d.scrollTop - 20 + 'px';
  d.append(icon);
  if (e.t === 'throw') sfx.toss();
  if (e.t === 'emote') {
    sfx.emote();
    if (e.seat >= 0) board.emoteHop(e.seat, false);
  }
  const dx = to ? to.x - from.x : 0,
    dy = to ? to.y - from.y : -60;
  icon.animate(
    [
      { transform: 'translate(0,0)' },
      { transform: `translate(${dx / 2}px,${dy / 2 - 35}px)` },
      { transform: `translate(${dx}px,${dy}px)`, opacity: to ? 1 : 0 },
    ],
    to ? 360 : 1100,
  ).onfinish = () => {
    if (icon.isConnected && to && e.t === 'throw') {
      const kind = e.s === '🍅' ? 'tomato' : 'poop';
      board.splatPawn(e.to, kind);
      board.react(e.to, kind === 'tomato' ? 'angry' : 'sad', 1800);
      sfx.splat(kind);
    }
    icon.remove();
  };
}
