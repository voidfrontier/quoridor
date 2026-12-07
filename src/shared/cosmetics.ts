// Unlockable cosmetics: pawn hats, wall styles, victory dances and extra emotes, earned with XP.
//
// Everything here is shared: the browser draws the art and keeps the XP, the Room
// Durable Object only checks that a hat or wall id it is sent exists. Art is a tiny
// list of shapes so the same data draws the PixiJS board and the DOM previews.

import { UNLOCK_EMOTES, type Emote } from './protocol';

// ------------------------------------------------------------------ art

/** 'seat' and 'dark' mean the wearer's colour and a darker shade of it. */
export type Paint = string;

interface ShapeBase { fill?: Paint | null; alpha?: number; stroke?: Paint; sw?: number }
export type Shape =
  | (ShapeBase & { k: 'circle'; x: number; y: number; r: number })
  | (ShapeBase & { k: 'ellipse'; x: number; y: number; rx: number; ry: number })
  | (ShapeBase & { k: 'rect'; x: number; y: number; w: number; h: number; r?: number })
  | (ShapeBase & { k: 'poly'; p: number[] })
  /** SVG path data using only M, L, Q, C and Z with absolute coordinates. */
  | (ShapeBase & { k: 'path'; d: string });

const INK = '#1d1240';
const O = { stroke: INK, sw: 2.5 };

function star(cx: number, cy: number, r: number, inner = 0.45, points = 5): number[] {
  const p: number[] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    const rr = i % 2 ? r * inner : r;
    p.push(+(cx + Math.cos(a) * rr).toFixed(1), +(cy + Math.sin(a) * rr).toFixed(1));
  }
  return p;
}

/** Mirror shapes across x = 0 (for ears, horns, leaves). */
function mirror(shapes: Shape[]): Shape[] {
  return shapes.map((s) => {
    switch (s.k) {
      case 'circle': case 'ellipse': case 'rect':
        return { ...s, x: s.k === 'rect' ? -s.x - s.w : -s.x };
      case 'poly':
        return { ...s, p: s.p.map((v, i) => (i % 2 ? v : -v)) };
      case 'path':
        return {
          ...s,
          d: s.d.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_, x, y) => `${-Number(x)} ${y}`),
        };
    }
  });
}

// Pawn space: the body spans x -28..28, y -34..26 (top of the head is y = -34).
// Eyes sit at y -12. Hats are drawn on top of the face.
const HAT_ART: Record<string, Shape[]> = {
  classic: [],
  party: [
    { k: 'poly', p: [-17, -29, 13, -33, 3, -72], fill: '#ff6fcf', ...O },
    { k: 'poly', p: [-11, -42, 11, -45, 9, -53, -7, -50], fill: '#fff4a8' },
    { k: 'circle', x: -2, y: -37, r: 2.6, fill: '#3ec1ff' },
    { k: 'circle', x: 7, y: -60, r: 2.4, fill: '#3ec1ff' },
    { k: 'circle', x: 3, y: -74, r: 6, fill: '#ffe14d', ...O },
  ],
  shades: [
    { k: 'rect', x: -26, y: -21, w: 22, h: 13, r: 5, fill: INK },
    { k: 'rect', x: 4, y: -21, w: 22, h: 13, r: 5, fill: INK },
    { k: 'rect', x: -6, y: -18, w: 12, h: 3.5, r: 1.5, fill: INK },
    { k: 'poly', p: [-22, -19, -15, -19, -20, -11, -24, -11], fill: '#ffffff', alpha: 0.55 },
    { k: 'poly', p: [8, -19, 15, -19, 10, -11, 6, -11], fill: '#ffffff', alpha: 0.55 },
  ],
  cat: [
    ...[[
      { k: 'poly', p: [-27, -20, -24, -54, -5, -33], fill: 'seat', ...O },
      { k: 'poly', p: [-22, -30, -21, -45, -12, -34], fill: '#ffb3cf' },
    ] as Shape[]].flatMap((ear) => [...ear, ...mirror(ear)]),
  ],
  bow: [
    { k: 'path', d: 'M0 -38 Q -12 -56 -24 -50 Q -28 -38 -24 -28 Q -12 -24 0 -38 Z', fill: '#ff4f9a', ...O },
    { k: 'path', d: 'M0 -38 Q 12 -56 24 -50 Q 28 -38 24 -28 Q 12 -24 0 -38 Z', fill: '#ff4f9a', ...O },
    { k: 'circle', x: -16, y: -44, r: 2.5, fill: '#ffffff', alpha: 0.7 },
    { k: 'circle', x: 0, y: -38, r: 6.5, fill: '#ff86bd', ...O },
  ],
  sprout: [
    { k: 'rect', x: -2.5, y: -52, w: 5, h: 20, r: 2.5, fill: '#3f9b2f' },
    { k: 'path', d: 'M0 -50 Q -16 -68 -26 -52 Q -12 -42 0 -50 Z', fill: '#6ee05a', ...O },
    { k: 'path', d: 'M0 -50 Q 16 -68 26 -52 Q 12 -42 0 -50 Z', fill: '#8cf06e', ...O },
  ],
  headphones: [
    { k: 'path', d: 'M-29 -12 Q -32 -54 0 -54 Q 32 -54 29 -12', fill: null, stroke: INK, sw: 7 },
    { k: 'path', d: 'M-29 -12 Q -32 -54 0 -54 Q 32 -54 29 -12', fill: null, stroke: '#8f63ff', sw: 3.5 },
    { k: 'rect', x: -38, y: -24, w: 13, h: 24, r: 6, fill: '#8f63ff', ...O },
    { k: 'rect', x: 25, y: -24, w: 13, h: 24, r: 6, fill: '#8f63ff', ...O },
    { k: 'rect', x: -35, y: -20, w: 4, h: 10, r: 2, fill: '#ffffff', alpha: 0.6 },
  ],
  horns: [
    ...[[
      { k: 'path', d: 'M-20 -29 Q -34 -42 -25 -64 Q -18 -46 -7 -33 Z', fill: '#e8263f', ...O },
    ] as Shape[]].flatMap((h) => [...h, ...mirror(h)]),
    { k: 'path', d: 'M-22 -38 Q -26 -48 -24 -56', fill: null, stroke: '#ffffff', sw: 2, alpha: 0.6 },
  ],
  wizard: [
    { k: 'poly', p: [-24, -33, 24, -33, 10, -62, 22, -84, -6, -64], fill: '#5b3fd1', ...O },
    { k: 'ellipse', x: 0, y: -33, rx: 33, ry: 7, fill: '#43299e', ...O },
    { k: 'poly', p: star(3, -50, 7), fill: '#ffe14d' },
    { k: 'circle', x: -8, y: -40, r: 2, fill: '#ffe14d' },
    { k: 'circle', x: 12, y: -40, r: 1.6, fill: '#ffe14d' },
  ],
  halo: [
    { k: 'ellipse', x: 0, y: -52, rx: 25, ry: 9, fill: '#fff5b0', alpha: 0.45 },
    { k: 'ellipse', x: 0, y: -52, rx: 19, ry: 6, fill: null, stroke: '#ffcf2e', sw: 6 },
    { k: 'ellipse', x: 0, y: -52, rx: 19, ry: 6, fill: null, stroke: '#fff7c2', sw: 2 },
  ],
  crown: [
    { k: 'poly', p: [-23, -30, -25, -58, -12, -43, 0, -64, 12, -43, 25, -58, 23, -30], fill: '#ffcf2e', ...O },
    { k: 'rect', x: -22, y: -36, w: 44, h: 6, r: 2, fill: '#f0a500' },
    { k: 'circle', x: 0, y: -44, r: 4.5, fill: '#ff3b6b', ...O, sw: 1.5 },
    { k: 'circle', x: -13, y: -38, r: 3, fill: '#3ec1ff' },
    { k: 'circle', x: 13, y: -38, r: 3, fill: '#59d86b' },
    { k: 'circle', x: -25, y: -60, r: 3.5, fill: '#fff3a0', ...O, sw: 1.5 },
    { k: 'circle', x: 0, y: -66, r: 3.5, fill: '#fff3a0', ...O, sw: 1.5 },
    { k: 'circle', x: 25, y: -60, r: 3.5, fill: '#fff3a0', ...O, sw: 1.5 },
  ],
};

// Wall space: a horizontal wall centred on 0, x -LEN/2..LEN/2, y -TH/2..TH/2.
// The board draws the drop shadow; these are the body and its pattern.
export const WALL_LEN = 176;
export const WALL_TH = 18;
const HL = WALL_LEN / 2, HT = WALL_TH / 2;
const body = (fill: Paint = 'seat', extra: Partial<ShapeBase> = {}): Shape =>
  ({ k: 'rect', x: -HL, y: -HT, w: WALL_LEN, h: WALL_TH, r: HT, fill, ...extra });
const shine: Shape = { k: 'rect', x: -HL + 8, y: -HT + 3, w: WALL_LEN - 16, h: 4, r: 2, fill: '#ffffff', alpha: 0.45 };
const range = (from: number, to: number, step: number) => {
  const out: number[] = [];
  for (let v = from; v <= to; v += step) out.push(v);
  return out;
};

const WALL_ART: Record<string, Shape[]> = {
  classic: [body(), shine],
  candy: [
    body(),
    ...range(-74, 70, 16).map((x): Shape => ({ k: 'poly', p: [x, -HT, x + 8, -HT, x, HT, x - 8, HT], fill: '#ffffff', alpha: 0.6 })),
    { ...shine, alpha: 0.3 },
  ],
  dots: [
    body(),
    ...range(-72, 72, 16).map((x, i): Shape => ({ k: 'circle', x, y: i % 2 ? 3 : -3, r: 3, fill: '#ffffff', alpha: 0.7 })),
  ],
  bricks: [
    body(),
    { k: 'rect', x: -HL + 4, y: -1, w: WALL_LEN - 8, h: 2, fill: 'dark', alpha: 0.55 },
    ...range(-66, 66, 22).map((x): Shape => ({ k: 'rect', x: x - 1, y: -HT + 1, w: 2, h: HT - 2, fill: 'dark', alpha: 0.55 })),
    ...range(-55, 55, 22).map((x): Shape => ({ k: 'rect', x: x - 1, y: 1, w: 2, h: HT - 2, fill: 'dark', alpha: 0.55 })),
    { k: 'rect', x: -HL + 10, y: -HT + 2, w: WALL_LEN - 20, h: 2.5, r: 1, fill: '#ffffff', alpha: 0.35 },
  ],
  wood: [
    body(),
    { k: 'path', d: 'M-80 -3 Q -60 -7 -40 -3 Q -20 1 0 -3 Q 20 -7 40 -3 Q 60 1 80 -3', fill: null, stroke: 'dark', sw: 2, alpha: 0.45 },
    { k: 'path', d: 'M-76 4 Q -56 0 -36 4 Q -16 8 4 4 Q 24 0 44 4 Q 64 8 78 4', fill: null, stroke: 'dark', sw: 2, alpha: 0.35 },
    { k: 'ellipse', x: 26, y: 0, rx: 5, ry: 3, fill: null, stroke: 'dark', sw: 2, alpha: 0.5 },
    { k: 'ellipse', x: -48, y: 1, rx: 3.5, ry: 2, fill: 'dark', alpha: 0.45 },
  ],
  neon: [
    { k: 'rect', x: -HL - 6, y: -HT - 6, w: WALL_LEN + 12, h: WALL_TH + 12, r: HT + 6, fill: 'seat', alpha: 0.28 },
    body(),
    { k: 'rect', x: -HL + 6, y: -3, w: WALL_LEN - 12, h: 6, r: 3, fill: '#ffffff', alpha: 0.9 },
  ],
  gem: [
    body(),
    ...range(-66, 66, 22).map((x): Shape => ({ k: 'poly', p: [x - 11, -HT + 1, x, 0, x + 11, -HT + 1], fill: '#ffffff', alpha: 0.32 })),
    ...range(-55, 55, 22).map((x): Shape => ({ k: 'poly', p: [x - 11, HT - 1, x, 0, x + 11, HT - 1], fill: 'dark', alpha: 0.25 })),
    { k: 'poly', p: star(-40, -2, 6, 0.3, 4), fill: '#ffffff' },
    { k: 'poly', p: star(48, 1, 4.5, 0.3, 4), fill: '#ffffff' },
  ],
  gold: [
    body(),
    { k: 'rect', x: -HL + 1.5, y: -HT + 1.5, w: WALL_LEN - 3, h: WALL_TH - 3, r: HT - 1.5, fill: null, stroke: '#ffcf2e', sw: 3 },
    ...[-70, 0, 70].map((x): Shape => ({ k: 'circle', x, y: 0, r: 3.2, fill: '#ffcf2e', stroke: '#b07a00', sw: 1 })),
    { ...shine, x: -HL + 14, w: WALL_LEN - 28, y: -HT + 4, h: 2.5, alpha: 0.5 },
  ],
};

// -------------------------------------------------------------- catalog

export type CosmeticKind = 'hat' | 'wall' | 'dance' | 'emote';
export interface CosmeticItem { kind: CosmeticKind; id: string; name: string; level: number }

export const HATS: CosmeticItem[] = [
  { kind: 'hat', id: 'classic', name: 'Classic', level: 1 },
  { kind: 'hat', id: 'party', name: 'Party Hat', level: 2 },
  { kind: 'hat', id: 'shades', name: 'Cool Shades', level: 5 },
  { kind: 'hat', id: 'cat', name: 'Cat Ears', level: 8 },
  { kind: 'hat', id: 'bow', name: 'Big Bow', level: 11 },
  { kind: 'hat', id: 'sprout', name: 'Sprout', level: 13 },
  { kind: 'hat', id: 'headphones', name: 'Headphones', level: 16 },
  { kind: 'hat', id: 'horns', name: 'Devil Horns', level: 19 },
  { kind: 'hat', id: 'wizard', name: 'Wizard Hat', level: 21 },
  { kind: 'hat', id: 'halo', name: 'Halo', level: 24 },
  { kind: 'hat', id: 'crown', name: 'Crown', level: 28 },
];

export const WALLS: CosmeticItem[] = [
  { kind: 'wall', id: 'classic', name: 'Classic', level: 1 },
  { kind: 'wall', id: 'candy', name: 'Candy Stripe', level: 4 },
  { kind: 'wall', id: 'dots', name: 'Polka Dots', level: 7 },
  { kind: 'wall', id: 'bricks', name: 'Bricks', level: 10 },
  { kind: 'wall', id: 'wood', name: 'Wood', level: 14 },
  { kind: 'wall', id: 'neon', name: 'Neon', level: 18 },
  { kind: 'wall', id: 'gem', name: 'Gem', level: 23 },
  { kind: 'wall', id: 'gold', name: 'Gold Trim', level: 26 },
];

/**
 * Victory dances: what the winner's pawn does on the board (and on the results card).
 * The animations live in board.ts (PixiJS) and wardrobe.css (previews). Two are free so
 * everyone has a choice from the start; the rest share a level with another unlock.
 */
export const DANCES: CosmeticItem[] = [
  { kind: 'dance', id: 'classic', name: 'Hop', level: 1 },
  { kind: 'dance', id: 'wiggle', name: 'Wiggle', level: 1 },
  { kind: 'dance', id: 'jelly', name: 'Jelly', level: 4 },
  { kind: 'dance', id: 'flip', name: 'Backflip', level: 9 },
  { kind: 'dance', id: 'disco', name: 'Disco', level: 14 },
  { kind: 'dance', id: 'tornado', name: 'Tornado', level: 19 },
  { kind: 'dance', id: 'rocket', name: 'Rocket', level: 24 },
];

const EMOTE_LEVELS: Record<string, number> = {
  '🥳': 3, '😎': 6, '🤔': 9, '😭': 12, '💀': 15, '🙏': 17, '👀': 20, '🎉': 22, '💯': 25, '🐢': 27,
};
export const EMOTE_ITEMS: CosmeticItem[] = UNLOCK_EMOTES.map((e) => ({
  kind: 'emote', id: e, name: e, level: EMOTE_LEVELS[e] ?? 99,
}));

export const ALL_ITEMS: CosmeticItem[] = [...HATS, ...WALLS, ...DANCES, ...EMOTE_ITEMS];
export const MAX_UNLOCK_LEVEL = Math.max(...ALL_ITEMS.map((i) => i.level));

export function hatArt(id: string | undefined): Shape[] { return HAT_ART[id ?? ''] ?? []; }
export function wallArt(id: string | undefined): Shape[] { return WALL_ART[id ?? ''] ?? WALL_ART.classic; }

/** What a player wears, and how they celebrate. Every id defaults to 'classic'. */
export interface Cosmetics { hat: string; wall: string; dance: string }
export const DEFAULT_COSMETICS: Cosmetics = { hat: 'classic', wall: 'classic', dance: 'classic' };

/** Accept only known ids (the server runs this on what a browser sends). */
export function cleanCosmetics(raw: unknown): Cosmetics {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const hat = typeof o.hat === 'string' && HATS.some((h) => h.id === o.hat) ? o.hat : 'classic';
  const wall = typeof o.wall === 'string' && WALLS.some((w) => w.id === o.wall) ? o.wall : 'classic';
  const dance = typeof o.dance === 'string' && DANCES.some((d) => d.id === o.dance) ? o.dance : 'classic';
  return { hat, wall, dance };
}

/** Compact form for a WebSocket URL: "hat.wall.dance" (older clients send "hat.wall"). */
export function encodeCosmetics(c: Cosmetics): string { return `${c.hat}.${c.wall}.${c.dance}`; }
export function decodeCosmetics(s: string | null | undefined): Cosmetics {
  const [hat, wall, dance] = (s ?? '').slice(0, 60).split('.');
  return cleanCosmetics({ hat, wall, dance });
}

// ------------------------------------------------------------------- XP

/** XP needed to go from `level` to `level + 1`. */
export function xpToNext(level: number): number { return 50 + 10 * (level - 1); }

/** Total XP at which `level` starts (level 1 starts at 0). */
export function xpForLevel(level: number): number {
  const n = Math.max(0, level - 1);
  return 50 * n + 5 * n * (n - 1);
}

export function levelFor(xp: number): number {
  let lv = 1;
  while (xpForLevel(lv + 1) <= xp) lv++;
  return lv;
}

/** Progress inside the current level, for an XP bar. */
export function levelProgress(xp: number): { level: number; into: number; need: number } {
  const level = levelFor(xp);
  return { level, into: xp - xpForLevel(level), need: xpToNext(level) };
}

export function isUnlocked(item: CosmeticItem, level: number): boolean { return level >= item.level; }

/** Items that unlock when going from level `from` to level `to`. */
export function unlocksBetween(from: number, to: number): CosmeticItem[] {
  return ALL_ITEMS.filter((i) => i.level > from && i.level <= to);
}

/** The next item still locked at `level`, if any. */
export function nextUnlock(level: number): CosmeticItem | null {
  return ALL_ITEMS.filter((i) => i.level > level).sort((a, b) => a.level - b.level)[0] ?? null;
}

export function unlockedEmotes(level: number): Emote[] {
  return EMOTE_ITEMS.filter((e) => isUnlocked(e, level)).map((e) => e.id as Emote);
}

export type XpMode = 'online' | 'bot' | 'hotseat';
export interface XpGame {
  mode: XpMode;
  won: boolean;
  players: number;
  /** Bot difficulty (the hardest bot) for 'bot' games. */
  botLevel?: 'easy' | 'medium' | 'hard' | 'champion';
  /** Rounds played (moves each). Very short games give nothing. */
  rounds: number;
  /** No win was rewarded yet today. */
  firstWinToday: boolean;
}
export interface XpLine { label: string; xp: number }

/** Games shorter than this many rounds give no XP (stops instant-forfeit farming). */
export const MIN_XP_ROUNDS = 4;
export const FIRST_WIN_BONUS = 40;

/** XP for one finished game, line by line. */
export function xpForGame(g: XpGame): XpLine[] {
  if (g.rounds < MIN_XP_ROUNDS) return [];
  const lines: XpLine[] = [];
  if (g.mode === 'online') {
    lines.push({ label: 'Online game', xp: 25 });
    if (g.won) lines.push({ label: g.players === 4 ? '4-player win' : 'Win', xp: g.players === 4 ? 50 : 35 });
  } else if (g.mode === 'bot') {
    const lv = g.botLevel ?? 'medium';
    lines.push({ label: 'Game vs bot', xp: { champion: 25, hard: 20, medium: 15, easy: 10 }[lv] });
    if (g.won) lines.push({ label: `Beat ${lv} bot`, xp: { champion: 80, hard: 30, medium: 15, easy: 5 }[lv] });
  } else {
    lines.push({ label: 'Pass & Play game', xp: 10 });
  }
  // Pass & play has no "me", so it never counts as my win.
  if (g.won && g.mode !== 'hotseat' && g.firstWinToday) lines.push({ label: 'First win today', xp: FIRST_WIN_BONUS });
  return lines;
}
