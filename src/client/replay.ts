import { frames, type Reaction } from '../shared/replay';
import { COLORS } from '../shared/protocol';
import { BoardView } from './game/board';
import { sfx } from './audio';
import { library, type Recording } from './recordings';
import { el, esc, toast } from './ui';
import './replay.css';

function panel(title: string, body: string) {
  const d = el<HTMLDialogElement>(`<dialog class="film card" aria-label="${title}">
    <header><h2>🎬 ${title}</h2><button class="btn small ghost" aria-label="Close">✕</button></header>${body}</dialog>`);
  d.querySelector('button')!.onclick = () => d.close();
  d.onkeydown = (e) => e.stopPropagation();
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}

function players(names: string[]) {
  return names
    .map((name, i) => `<span class="film-player"><i style="background:${COLORS[i]}"></i>${esc(name)}</span>`)
    .join('');
}

export function openLibrary() {
  const items = library();
  const d = panel(
    'Match replays',
    '<p class="muted">Last 20 completed games on this device</p><div class="modal-list"></div>',
  );
  if (!items.length) d.append('Finish a game to watch it here.');
  for (const item of items) {
    const date = new Date(item.replay.started).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
    const button = el<HTMLButtonElement>(`<button class="entry btn ghost small">
      <span><span class="film-players">${players(item.replay.names)}</span>
      <span class="muted">${esc(date)}</span></span><span aria-hidden="true">▶</span></button>`);
    button.onclick = () => watch(item);
    d.querySelector('.modal-list')!.append(button);
  }
}

async function fetchReplay(code: string) {
  if (!/^[a-f0-9-]{36}$/.test(code)) throw Error();
  const res = await fetch('/api/replays/' + code);
  if (!res.ok) throw Error();
  const replay = await res.json();
  if (replay.version !== 1) throw Error();
  return replay;
}

export async function openLink(code: string) {
  history.replaceState(history.state, '', location.pathname);
  try {
    watch({ replay: await fetchReplay(code), code });
  } catch {
    toast('Replay unavailable or expired.');
  }
}

export function watch({ replay: r, code }: Recording) {
  const states = frames(r);
  const n = r.events.length;
  const d = panel(
    'Match replay',
    `
    <p class="film-players">${players(r.names)}</p>
    <div class="stage"></div><output></output>
    <input type="range" min="0" max="${n}" value="0" aria-label="Replay timeline">
    <footer>
      <button class="btn small ghost" title="Previous event" aria-label="Previous event">◀</button>
      <button class="btn small primary">Play</button>
      <button class="btn small ghost" title="Next event" aria-label="Next event">▶</button>
      <select class="btn small ghost" aria-label="Playback speed">${[0.5, 1, 2, 4].map((v) => `<option value="${v}" ${v === 1 ? 'selected' : ''}>${v}×</option>`).join('')}</select>
    </footer>
    <p class="options"><label><input type="checkbox" checked> Reactions</label>
    <label><input type="checkbox" checked> Skip long waits</label></p>
    <footer><a class="btn small ghost" download="quoridor-${r.started}.json">Download JSON</a>
    ${code ? '<button class="btn small blue">Copy link</button>' : ''}</footer>
    <p class="note muted">${code ? 'Anyone with the link can watch for 30 days after the match.' : 'Device only'}</p>`,
  );
  const board = new BoardView(d.querySelector('.stage')!, { onAction() {}, onInvalid() {} });
  const [prev, play, next, share] = d.querySelectorAll<HTMLButtonElement>('footer button');
  const slider = d.querySelector('input')!;
  const speed = d.querySelector('select')!;
  const [reactions, skip] = d.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
  const url = URL.createObjectURL(new Blob([JSON.stringify(r)], { type: 'application/json' }));
  d.querySelector('a')!.href = url;
  if (share && code)
    share.onclick = async () => {
      const note = d.querySelector('.note')!;
      const link = location.origin + '/?replay=' + code;
      try {
        await fetchReplay(code);
      } catch {
        note.textContent = 'Link unavailable or expired. Try again later.';
        return;
      }
      try {
        await navigator.clipboard.writeText(link);
        note.textContent = 'Link copied';
      } catch {
        note.textContent = link;
      }
    };

  let i = 0,
    timer = 0,
    running = false,
    busy = false;
  reactions.onchange = () => {
    if (!reactions.checked) d.querySelectorAll('.effect').forEach((x) => x.remove());
  };
  function pause() {
    running = false;
    clearTimeout(timer);
    play.textContent = i === n ? 'Restart' : 'Play';
  }
  function schedule(elapsed = 0) {
    clearTimeout(timer);
    if (i === n) return pause();
    if (!running || busy) return;
    const gap = r.events[i].ms - (r.events[i - 1]?.ms ?? 0);
    timer = window.setTimeout(
      () => void render(i + 1, true),
      Math.max(80, Math.min(gap, skip.checked ? 1800 : Infinity) / Number(speed.value) - elapsed),
    );
  }
  async function render(index: number, animate = false) {
    const began = performance.now();
    busy = true;
    i = index;
    slider.value = String(i);
    slider.disabled = prev.disabled = next.disabled = true;
    const state = states[i],
      e = r.events[i - 1];
    const who = e ? (r.names[e.seat] ?? 'Spectator') : '';
    const label = !e
      ? 'Start'
      : e.t === 'play'
        ? who + (e.auto ? ' · timeout' : '') + ' · ' + e.a.type
        : e.t === 'undo'
          ? who + ' undid a move'
          : e.t === 'out'
            ? who + ' forfeited'
            : !reactions.checked
              ? ''
              : who + ' ' + (e.t === 'emote' ? e.e : e.s + ' → ' + r.names[e.to]);
    d.querySelector('output')!.textContent =
      i + '/' + n + ' · ' + (state.winner === null ? label : '🏆 ' + r.names[state.winner] + ' wins');
    if (animate && e?.t === 'play') await board.play(e.seat, e.a, state);
    else if (animate && e?.t === 'undo') await board.rewind(state);
    else if (!animate || e?.t === 'out') await board.sync(state);
    if (!d.open) return;
    if (e && reactions.checked && (e.t === 'throw' || e.t === 'emote')) effect(d, board, e);
    slider.disabled = busy = false;
    prev.disabled = i === 0;
    next.disabled = i === n;
    if (!running) pause();
    schedule(animate ? performance.now() - began : 0);
  }
  function seek(at: number) {
    pause();
    d.querySelectorAll('.effect').forEach((x) => x.remove());
    void render(at);
  }
  slider.onchange = () => seek(Number(slider.value));
  slider.oninput = pause;
  prev.onclick = () => seek(i - 1);
  next.onclick = () => seek(i + 1);
  speed.onchange = skip.onchange = () => schedule();
  play.onclick = () => {
    if (running) return pause();
    running = true;
    play.textContent = 'Pause';
    if (i === n && !busy) void render(0);
    else schedule();
  };
  d.addEventListener('close', () => {
    pause();
    board.destroy();
    URL.revokeObjectURL(url);
  });
  void render(0);
}

function effect(d: HTMLDialogElement, board: BoardView, e: Reaction) {
  const box = d.getBoundingClientRect();
  const from = board.pawnPoint(e.seat) ?? { x: box.left + box.width / 2, y: box.bottom - 120 };
  const to = e.t === 'throw' ? board.pawnPoint(e.to) : null;
  const icon = el('<span class="effect"></span>');
  icon.textContent = e.t === 'throw' ? e.s : e.e;
  icon.style.left = from.x - box.left - 14 + 'px';
  icon.style.top = from.y - box.top + d.scrollTop - 20 + 'px';
  d.append(icon);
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
      sfx.splat(kind);
    }
    icon.remove();
  };
}
