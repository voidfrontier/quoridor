// Patterned backgrounds behind every screen (#bg in index.html).
//
// Each pattern is two light layers drawn from tiny inline SVGs, so there are no image
// files to download or cache: they ship inside the JS bundle and work offline. The
// layers drift slowly (a compositor-only transform, cheap on low-end phones), sit
// faint and still while a game is on, and stand still for players who prefer reduced motion
// (see the #bg rules in style.css).

import './bg.css';
import { registerProps, track } from './analytics';
import { el } from './ui';

export const PATTERNS = ['solid', 'polka', 'confetti', 'board', 'halftone'] as const;
/** Shuffle only rolls between the patterned looks. */
export const SHUFFLE_POOL = PATTERNS.filter((p) => p !== 'solid');
export type BgPattern = (typeof PATTERNS)[number];
export type BgChoice = BgPattern | 'shuffle';
export const DEFAULT_BG: BgChoice = 'solid';

const KEY = 'qp.bg';
const LAST_KEY = 'qp.bg.last';

interface Layer {
  img: string;
  /** Tile size in px (tiled layers) or a CSS size (corner layers). */
  size: number | string;
  /** Corner layers are drawn once in a corner and do not drift. */
  corner?: 'top left' | 'bottom right';
  /** Drift per loop in px; one loop moves exactly one tile, so it never jumps. */
  dx?: number;
  dy?: number;
  /** Seconds per loop. */
  dur?: number;
  op: number;
}

interface PatternDef {
  label: string;
  /** No layer at all means the plain colour. */
  a?: Layer;
  b?: Layer;
}

const svg = (w: number, h: number, body: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>${body}</svg>`,
  )}")`;

const INK = '#241452';
const SUN = '#ffd23f';
const PINK = '#ffb3d9';
const BLUE = '#8fdcff';
const GREEN = '#8cf09a';

function star(cx: number, cy: number, r: number, fill: string, rot = 0) {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.45 : r;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    pts.push(`${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`);
  }
  return `<polygon points='${pts.join(' ')}' fill='${fill}' stroke='${fill}' stroke-width='2' stroke-linejoin='round' transform='rotate(${rot} ${cx} ${cy})'/>`;
}
const tri = (cx: number, cy: number, s: number, fill: string, rot: number) =>
  `<path d='M${cx} ${cy - s}L${cx + s * 0.9} ${cy + s * 0.6}L${cx - s * 0.9} ${cy + s * 0.6}Z' fill='${fill}' stroke='${fill}' stroke-width='3' stroke-linejoin='round' transform='rotate(${rot} ${cx} ${cy})'/>`;
const strip = (cx: number, cy: number, w: number, fill: string, rot: number) =>
  `<rect x='${cx - w / 2}' y='${cy - 3}' width='${w}' height='6' rx='3' fill='${fill}' transform='rotate(${rot} ${cx} ${cy})'/>`;
const dot = (cx: number, cy: number, r: number, fill: string, op = 1) =>
  `<circle cx='${cx}' cy='${cy}' r='${r}' fill='${fill}'${op < 1 ? ` opacity='${op}'` : ''}/>`;
/** Comic halftone: dots that shrink with distance from one corner of a square tile. */
export function halftoneSvg(size: number, step: number, maxR: number, fill: string, fromCorner: 'tl' | 'br') {
  const reach = size * 0.95;
  let body = '';
  for (let y = step / 2; y < size; y += step) {
    for (let x = step / 2; x < size; x += step) {
      const dx = fromCorner === 'tl' ? x : size - x;
      const dy = fromCorner === 'tl' ? y : size - y;
      const r = maxR * (1 - Math.hypot(dx, dy) / reach);
      if (r >= 0.8) body += `<circle cx='${x}' cy='${y}' r='${r.toFixed(1)}'/>`;
    }
  }
  return svg(size, size, `<g fill='${fill}'>${body}</g>`);
}

// Kept deliberately quiet: small, sparse shapes at low opacity that drift very slowly,
// so the menus feel less flat without pulling the eye away from the game.
const DEFS: Record<BgPattern, PatternDef> = {
  solid: { label: 'Solid' },
  polka: {
    label: 'Polka',
    a: {
      img: svg(72, 72, dot(18, 18, 3.5, '#fff') + dot(54, 54, 3.5, '#fff')),
      size: 72,
      dx: 72,
      dy: 72,
      dur: 120,
      op: 0.16,
    },
  },
  confetti: {
    label: 'Confetti',
    // Drifts gently down, like confetti.
    a: {
      img: svg(
        260,
        260,
        dot(30, 40, 3.5, SUN) +
          star(170, 60, 6, '#fff', 12) +
          tri(90, 150, 5.5, BLUE, 20) +
          strip(220, 190, 11, GREEN, 35) +
          dot(40, 220, 3, PINK),
      ),
      size: 260,
      dy: 260,
      dur: 110,
      op: 0.32,
    },
  },
  board: {
    label: 'Board',
    // A faint Quoridor board: rounded cells, a few walls in the gaps and a pawn.
    a: {
      img: svg(
        192,
        192,
        `<g fill='#fff'>${Array.from({ length: 16 }, (_, i) => `<rect x='${4 + (i % 4) * 48}' y='${4 + Math.floor(i / 4) * 48}' width='40' height='40' rx='9'/>`).join('')}</g>` +
          `<g fill='${SUN}' opacity='.7'>` +
          `<rect x='4' y='45' width='88' height='6' rx='3'/>` +
          `<rect x='141' y='100' width='6' height='88' rx='3'/></g>`,
      ),
      size: 192,
      dx: 192,
      dy: 192,
      dur: 240,
      op: 0.07,
    },
  },
  halftone: {
    label: 'Halftone',
    // Comic-book halftone fading in from two corners; position-dependent, so it stays put.
    a: {
      img: halftoneSvg(480, 20, 6, '#fff', 'tl'),
      size: 'min(480px, 100vmin)',
      corner: 'top left',
      op: 0.16,
    },
    b: {
      img: halftoneSvg(480, 20, 6, INK, 'br'),
      size: 'min(480px, 100vmin)',
      corner: 'bottom right',
      op: 0.1,
    },
  },
};

export const patternLabel = (p: BgChoice) => (p === 'shuffle' ? 'Shuffle' : DEFS[p].label);

/** Writes a pattern's layers as CSS variables on #bg or on a preview tile (scale < 1). */
export function paintPattern(target: HTMLElement, p: BgPattern, scale = 1) {
  const def = DEFS[p];
  target.dataset.pattern = p;
  (['a', 'b'] as const).forEach((k) => {
    const l = def[k];
    const set = (n: string, v: string) => target.style.setProperty(`--${k}-${n}`, v);
    if (!l) {
      set('img', 'none');
      set('anim', 'none');
      return;
    }
    set('img', l.img);
    set('op', String(l.op));
    if (l.corner) {
      set('size', scale < 1 ? '80%' : String(l.size));
      set('pos', l.corner);
      set('rep', 'no-repeat');
      set('inset', '0');
      set('anim', 'none');
    } else {
      const px = (n: number) => `${Math.round(n * scale)}px`;
      set('size', px(l.size as number));
      set('pos', '0 0');
      set('rep', 'repeat');
      set('inset', '-50%');
      set('dx', px(l.dx ?? 0));
      set('dy', px(l.dy ?? 0));
      set('dur', `${l.dur ?? 60}s`);
      set('anim', 'bg-drift');
    }
  });
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* private mode: the choice lasts until reload */
  }
}

export function isChoice(v: unknown): v is BgChoice {
  return v === 'shuffle' || (PATTERNS as readonly string[]).includes(v as string);
}

/** Picks a pattern for Shuffle, never the one shown last time when there is a choice. */
export function shufflePick(last: string | null, rand = Math.random): BgPattern {
  const pool = SHUFFLE_POOL.filter((p) => p !== last);
  return pool[Math.floor(rand() * pool.length)] ?? SHUFFLE_POOL[0];
}

let choice: BgChoice = DEFAULT_BG;
let shown: BgPattern = 'solid';

export const bgChoice = () => choice;
export const bgShown = () => shown;

function apply(next: BgChoice, reshuffle: boolean) {
  choice = next;
  if (next !== 'shuffle') shown = next;
  else if (reshuffle) shown = shufflePick(read(LAST_KEY));
  write(LAST_KEY, shown);
  const bg = document.getElementById('bg');
  if (bg) paintPattern(bg, shown);
  registerProps({ background: choice, background_shown: shown });
}

/** Paints the saved background. Shuffle picks a new pattern on every launch. */
export function initBackground() {
  const saved = read(KEY);
  apply(isChoice(saved) ? saved : DEFAULT_BG, true);
}

export function setBackground(next: BgChoice) {
  const previous = choice;
  write(KEY, next);
  // Tapping Shuffle again rolls a new pattern.
  apply(next, next === 'shuffle');
  track('background_changed', { background: next, background_shown: shown, previous });
}

/** The 🎨 picker: tiles preview each pattern live, a tap applies it at once. */
export function openBackgroundPicker() {
  const opened = choice;
  track('background_picker_opened', { background: choice });
  const tiles = [...PATTERNS, 'shuffle' as const]
    .map(
      (p) => `
      <button class="bg-tile${p === choice ? ' on' : ''}${p === 'shuffle' ? ' shuffle' : ''}" data-bg="${p}" aria-pressed="${p === choice}">
        <span class="bgprev" aria-hidden="true">${p === 'shuffle' ? '<span class="dice">🎲</span>' : ''}</span>
        <span class="bg-name">${patternLabel(p)}</span>
      </button>`,
    )
    .join('');
  const node = el(`
    <div class="overlay bgpick" style="position:fixed" role="dialog" aria-modal="true" aria-labelledby="bg-title">
      <div class="card">
        <h2 id="bg-title">🎨 Background</h2>
        <div class="bg-grid">${tiles}</div>
        <p class="muted center bg-hint">Shuffle picks a new one each time you open the game.</p>
        <button class="btn green" data-act="close">Done</button>
      </div>
    </div>`);
  node.querySelectorAll<HTMLElement>('.bg-tile').forEach((t) => {
    const p = t.dataset.bg as BgChoice;
    const prev = t.querySelector<HTMLElement>('.bgprev')!;
    if (p !== 'shuffle') paintPattern(prev, p, p === 'confetti' ? 0.4 : 0.6);
  });
  const paintShuffle = () => {
    const prev = node.querySelector<HTMLElement>('.shuffle .bgprev')!;
    paintPattern(prev, choice === 'shuffle' ? shown : shufflePick(shown), 0.6);
  };
  paintShuffle();
  const close = () => {
    node.remove();
    document.removeEventListener('keydown', onKey);
    if (choice !== opened) track('background_picker_closed', { background: choice, previous: opened });
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  node.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t === node || t.closest('[data-act=close]')) return close();
    const tile = t.closest<HTMLElement>('.bg-tile');
    if (!tile) return;
    setBackground(tile.dataset.bg as BgChoice);
    node.querySelectorAll<HTMLElement>('.bg-tile').forEach((x) => {
      const on = x === tile;
      x.classList.remove('on');
      if (on) void x.offsetWidth; // restart the pop / dice roll on every tap
      x.classList.toggle('on', on);
      x.setAttribute('aria-pressed', String(on));
    });
    paintShuffle();
  });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(node);
  node.querySelector<HTMLButtonElement>('.bg-tile.on')?.focus();
}
