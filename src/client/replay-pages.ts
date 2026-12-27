import { portraitFor } from './game/sorcerers';
import { refreshJourney } from './progress';
import { packReplay } from '../shared/replay-transfer';
export { unpackReplay } from '../shared/replay-transfer';
import { evolutionStage } from '../shared/evolution';
import { hasAccessories } from '../shared/accessories';
import { COLORS } from '../shared/protocol';
import { distances, won, wallsPerPlayer, type GameState } from '../shared/rules';
import type { Replay } from '../shared/replay';
import { titleName } from '../shared/achievements';
import { pawnSvg } from './game/looks';
import { el, esc, toast } from './ui';
import type { Recording } from './recordings';
import { stats } from './replay-model';
import { getPerfScene, setPerfScene } from './performance/telemetry';

// Preserve the exact originating screen, including a live room and its connection.
export function page(className: string, html: string, players?: number) {
  const perfPrevious = getPerfScene();
  const previous =
    document.querySelector<HTMLElement>('.replay-page:not([hidden])') ?? document.getElementById('app')!;
  const focus = document.activeElement;
  const root = el(`<section tabindex="-1" class="replay-page ${className}">${html}</section>`);
  previous.hidden = true;
  document.body.append(root);
  setPerfScene('replay', { mode: 'replay', players });
  root.focus({ preventScroll: true });
  root.addEventListener('keydown', (e) => e.stopPropagation());
  function close() {
    root.remove();
    previous.hidden = false;
    setPerfScene(perfPrevious.scene, perfPrevious.context);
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

export async function share(item: Recording) {
  const { code, expires, replay } = item;
  if (!code) return;
  if (
    !confirm(
      expires
        ? 'Copy a permanent replay link containing player names, outfits, moves and reactions? Anyone with it can keep a copy. This does not publish to Community Replays.'
        : 'Anyone with this link can see player names and reactions for 30 days after the match. Copy link?',
    )
  )
    return;
  let url = location.origin + '/?replay=' + code;
  try {
    if (expires) {
      url = location.origin + '/#replay=' + (await packReplay(replay));
    } else await fetchReplay(code);
  } catch {
    toast(expires ? 'Could not create a replay link in this browser.' : 'Link unavailable or expired.');
    return;
  }
  await copyLink(url);
}

async function copyLink(url: string) {
  try {
    await navigator.clipboard.writeText(url);
    void refreshJourney('share_replay').catch(() => {});
    toast('Link copied');
  } catch {
    prompt('Copy replay link', url);
  }
}

export function publicShareButton(id: string) {
  const button = el<HTMLButtonElement>('<button class="btn small blue">Share link</button>');
  button.onclick = () => void copyLink(location.origin + '/#community=' + id);
  return button;
}

export function addShareButton(parent: HTMLElement, item: Recording) {
  if (item.publicId) {
    parent.append(publicShareButton(item.publicId));
    return;
  }
  if (!item.code) {
    parent.remove();
    return;
  }
  const copy = el<HTMLButtonElement>('<button class="btn small blue">Share link</button>');
  copy.onclick = () => void share(item);
  parent.append(copy);
}

export function avatar(r: Replay, i: number, form?: number) {
  const wear = r.info?.seats[i]?.cos;
  const hat = wear?.hat;
  const tall = !!portraitFor(wear?.skin);
  return (hat && hat !== 'classic') || hasAccessories(wear) || wear?.skin || wear?.aura
    ? `<div class="avatar-hat">${pawnSvg(COLORS[i], hat, { tight: !tall, wear, form })}</div>`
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
      ${avatar(r, i, evolutionStage(steps[i], r.info?.seats[i]?.cos?.hat === 'adaptation' ? won(state, i) : state.winner === i))}<div class="info"><div class="pname">${esc(name)}${titleName(r.info?.seats[i]?.cos?.title) ? ' · ' + titleName(r.info?.seats[i]?.cos?.title) : ''}</div>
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
