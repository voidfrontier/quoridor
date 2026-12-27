import { COLORS } from '../shared/protocol';
import { moodForPhrase, toneOf } from '../shared/quickchat';
import { moodForEmote } from '../shared/taunt';
import { sfx } from './audio';
import type { BoardView } from './game/board';
import { impactMs, type RecordedEvent } from './replay-model';

type Reaction = Extract<RecordedEvent, { t: 'throw' | 'emote' }>;

export function replayEffects(root: HTMLElement, board: BoardView, rate: number) {
  const wrap = root.querySelector<HTMLElement>('.boardwrap')!;
  const active = new Map<HTMLElement, { animation: Animation; place: () => void }>();
  function show(e: Reaction) {
    const icon = document.createElement('span');
    icon.className = 'effect';
    const to = e.t === 'throw' ? e.to : -1;
    const target = e.t === 'throw' ? board.pawnPoint(to) : null;
    const phrase = e.t === 'emote' && (toneOf(e.e) || e.e.length > 4);
    icon.textContent = e.t === 'throw' ? e.s : e.e;
    if (e.t === 'emote') {
      const previous = root.querySelector<HTMLElement>('.effect[data-seat="' + e.seat + '"]');
      if (previous) active.get(previous)?.animation.cancel();
      icon.dataset.seat = String(e.seat);
      icon.classList.add('speech');
      if (phrase) icon.classList.add('phrase');
      icon.style.borderColor = COLORS[e.seat] ?? '#ac9cfa';
      sfx.emote();
      if (e.seat >= 0) {
        board.emoteHop(e.seat);
        const mood = moodForPhrase(e.e) ?? moodForEmote(e.e);
        if (mood) board.react(e.seat, mood, 1800);
      }
    } else {
      sfx.toss();
      if (e.seat >= 0) board.emoteHop(e.seat);
    }
    root.append(icon);
    const life = target ? impactMs : phrase ? Math.min(3500, 2450 + 40 * icon.textContent.length) : 2000;
    const animation = icon.animate([
      { opacity: 0, transform: 'scale(.65)' },
      { opacity: 1, transform: 'scale(1.08)', offset: 140 / life },
      { transform: 'scale(1)', offset: 220 / life },
      { opacity: 1, offset: .88 },
      { opacity: target ? 1 : 0, transform: target ? 'scale(1.25)' : 'scale(.95)' },
    ], life);
    animation.playbackRate = rate;
    active.set(icon, { animation, place });
    const start = board.pawnPoint(e.seat);
    let frame = 0;
    function place() {
      cancelAnimationFrame(frame);
      if (!active.has(icon)) return;
      const box = root.getBoundingClientRect();
      const bounds = wrap.getBoundingClientRect();
      const from = (target ? start : board.pawnPoint(e.seat)) ??
        { x: bounds.left + bounds.width / 2, y: bounds.bottom - 10, r: 0 };
      let x = from.x, y = from.y;
      const height = icon.offsetHeight, width = icon.offsetWidth;
      if (target) {
        // Wind up for 160ms, then arc toward the moving pawn.
        const t = Math.max(0, Math.min(1, (Number(animation.currentTime) - 160) / (impactMs - 160)));
        const end = board.pawnPoint(to) ?? target;
        x += (end.x - x) * t;
        y += (end.y - y) * t - 4 * t * (1 - t) * Math.min(95, box.height * .14);
      } else {
        const shift = from.r + height / 2 + 8;
        y += y - bounds.top < shift + height / 2 ? shift : -shift;
      }
      icon.style.left = Math.max(5, Math.min(box.width - width - 5, x - box.left - width / 2)) + 'px';
      icon.style.top = root.scrollTop + Math.max(4, y - box.top - height / 2) + 'px';
      if (animation.playState === 'running') frame = requestAnimationFrame(place);
    }
    animation.oncancel = animation.onfinish = () => {
      if (!active.delete(icon)) return;
      icon.remove();
      if (target && e.t === 'throw' && animation.playState === 'finished') {
        const kind = e.s === '🍅' ? 'tomato' : 'poop';
        board.splatPawn(e.to, kind);
        board.react(e.to, kind === 'tomato' ? 'angry' : 'sad', 2000);
        sfx.splat(kind);
      }
    };
    place();
  }
  return {
    show,
    pause() {
      active.forEach(({ animation }) => {
        if (animation.playState === 'running') animation.pause();
      });
    },
    resume() {
      active.forEach(({ animation, place }) => {
        if (animation.playState !== 'paused') return;
        animation.play();
        place();
      });
    },
    speed(value: number) {
      rate = value;
      active.forEach(({ animation }) => animation.updatePlaybackRate(rate));
    },
    clear() {
      active.forEach(({ animation }, icon) => {
        animation.cancel();
        icon.remove();
      });
      active.clear();
    },
  };
}
