import { COLORS } from '../shared/protocol';
import { distances, wallsPerPlayer, type GameState } from '../shared/rules';
import type { Replay } from '../shared/replay';
import { pawnSvg } from './game/looks';
import { el, esc, toast } from './ui';
import type { Recording } from './recordings';
import { stats } from './replay-model';

// Preserve the exact originating screen, including a live room and its connection.
export function page(className: string, html: string) {
  const previous =
    document.querySelector<HTMLElement>('.replay-page:not([hidden])') ?? document.getElementById('app')!;
  const focus = document.activeElement;
  const root = el(`<section tabindex="-1" class="replay-page ${className}">${html}</section>`);
  previous.hidden = true;
  document.body.append(root);
  root.focus({ preventScroll: true });
  root.addEventListener('keydown', (e) => e.stopPropagation());
  function close() {
    root.remove();
    previous.hidden = false;
    if (focus instanceof HTMLElement && focus.isConnected) focus.focus({ preventScroll: true });
  }
  return { root, close };
}

export function sheet(root: HTMLElement, html: string) {
  root.querySelector('.overlay')?.remove();
  const overlay = el(`<div class="overlay"><div class="card stack" role="dialog" aria-modal="true">
    ${html}<button class="btn ghost small" data-dismiss>Close</button></div></div>`);
  const dismiss = () => {
    overlay.remove();
    root.focus({ preventScroll: true });
  };
  overlay.querySelector<HTMLButtonElement>('[data-dismiss]')!.onclick = dismiss;
  overlay.onclick = (e) => {
    if (e.target === overlay) dismiss();
  };
  root.append(overlay);
  overlay.querySelector('button')?.focus({ preventScroll: true });
  return overlay;
}

export function closeSheet(root: HTMLElement) {
  const button = root.querySelector<HTMLButtonElement>('[data-dismiss]');
  button?.click();
  return !!button;
}

export async function fetchReplay(code: string): Promise<Replay> {
  if (!/^[a-f0-9-]{36}$/.test(code)) throw Error();
  const response = await fetch('/api/replays/' + code);
  if (!response.ok) throw Error();
  return response.json();
}

export function download(r: Replay) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(r)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'quoridor-' + r.started + '.json';
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function share(code: string) {
  if (
    !confirm(
      'Anyone with this link can see player names and reactions for 30 days after the match. Copy link?',
    )
  )
    return;
  try {
    await fetchReplay(code);
  } catch {
    toast('Link unavailable or expired.');
    return;
  }
  const url = location.origin + '/?replay=' + code;
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied');
  } catch {
    prompt('Copy replay link', url);
  }
}

export function actions(parent: HTMLElement, item: Recording) {
  const save = el<HTMLButtonElement>('<button class="btn small ghost">↓ JSON</button>');
  save.onclick = () => download(item.replay);
  if (item.code) {
    const copy = el<HTMLButtonElement>('<button class="btn small blue">Share link</button>');
    copy.onclick = () => void share(item.code!);
    parent.append(copy);
  }
  parent.append(save);
}

export function avatar(r: Replay, i: number) {
  const hat = r.info?.seats[i]?.cos?.hat;
  return hat && hat !== 'classic'
    ? `<div class="avatar-hat">${pawnSvg(COLORS[i], hat, { tight: true })}</div>`
    : `<div class="avatar c${i}"></div>`;
}

export function cards(item: Recording, state: GameState, takeover: boolean[]) {
  const r = item.replay;
  const steps = distances(state);
  return r.names
    .map((name, i) => {
      const hot = steps[i] >= 0 && steps[i] <= 2;
      const who = takeover[i] ? 'BOT TAKEOVER' : r.info?.seats[i]?.bot ? 'BOT' : item.seat === i ? 'YOU' : '';
      const pips = Array.from(
        { length: wallsPerPlayer(state.n) },
        (_, k) => `<i class="${k < state.wallsLeft[i] ? '' : 'used'}"></i>`,
      ).join('');
      return `<div class="pcard ${state.turn === i && state.winner === null ? 'turn' : ''} ${state.out[i] ? 'out' : ''} ${hot ? 'hot' : ''}" style="--c:${COLORS[i]}">
      ${avatar(r, i)}<div class="info"><div class="pname">${esc(name)}</div>
      <div class="meta"><span class="pips" title="${state.wallsLeft[i]} walls left">${pips}</span>
      <span class="steps">${state.out[i] ? 'OUT' : '🏁 ' + steps[i]}</span>
      ${who ? `<span class="tag">${who}</span>` : ''}</div></div></div>`;
    })
    .join('');
}

export function summary(r: Replay) {
  const s = stats(r);
  const unit = (n: number, label: string) => n + ' ' + label + (n === 1 ? '' : 's');
  return `<p class="muted">${unit(s.moves, 'move')} · ${s.time} · ${unit(s.emotes, 'emote')} · ${unit(s.throws, 'throw')}</p>`;
}
