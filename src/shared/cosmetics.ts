import { kawaiiHats, candyWall, mochiHats } from './kawaii';
// Unlockable cosmetics: pawn hats, wall styles, victory dances and extra emotes, earned with XP.
//
// Everything here is shared: the browser draws the art and keeps the XP, the Room
// Durable Object only checks that a hat or wall id it is sent exists. Art is a tiny
// list of shapes so the same data draws the PixiJS board and the DOM previews.

import { evolution } from './evolution';
export { evolutionStage as dragonStage } from './evolution';
import { accessories, cleanAccessories, type Slot, type Accessories } from './accessories';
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
const horn: Shape[] = [
  { k: 'poly', p: [7,-56,18,-72,19,-50], fill: '#ffd45c', ...O },
];
const wing: Shape[] = [
  { k: 'path', d: 'M13 -42 Q22 -63 38 -60 Q31 -52 36 -44 Q26 -48 23 -37 Z', fill: '#eb4964', ...O },
  { k: 'poly', p: [19,-43,31,-56,25,-44], fill: '#ffad49' },
];
const hatchling: Shape[] = [
  ...horn, ...mirror(horn),
  { k: 'ellipse', x: 0, y: -48, rx: 19, ry: 15, fill: '#24c8a1', ...O },
  { k: 'ellipse', x: -5, y: -58, rx: 6, ry: 2, fill: '#95ffe1' },
  ...[-8,8].flatMap((x): Shape[] => [
    { k: 'ellipse', x, y: -49, rx: 3, ry: 4, fill: INK },
    { k: 'circle', x: x-1, y: -51, r: 1.3, fill: '#ffffff' },
  ]),
];
const shell: Shape = { k: 'path', d: 'M-18 -42 L-9 -37 L-2 -45 L6 -37 L18 -43 Q17 -26 0 -28 Q-17 -26 -18 -42 Z', fill: '#fff2c4', ...O };
const flying = [...wing, ...mirror(wing), ...hatchling, shell];
export const DRAGON_FORMS: Shape[][] = [
  [
    { k: 'path', d: 'M0 -65 C17 -65 29 -28 0 -28 C-29 -28 -17 -65 0 -65 Z', fill: '#fff2c4', ...O },
    { k: 'circle', x: -6, y: -51, r: 5, fill: '#24c8a1' },
    { k: 'circle', x: 7, y: -44, r: 6, fill: '#24c8a1' },
    { k: 'circle', x: -5, y: -36, r: 3, fill: '#24c8a1' },
  ],
  [...hatchling, shell],
  flying,
  [...flying, { k: 'poly', p: [-11,-62,-14,-76,-6,-71,0,-83,6,-71,14,-76,11,-62], fill: '#ffce32', ...O },
    { k: 'circle', x: 0, y: -68, r: 3, fill: '#ff5072' }],
];


export const ORBIT: Shape[] = [
  { k: 'circle', x: 0, y: 0, r: 5, fill: '#ffcc53', ...O },
  { k: 'circle', x: -1, y: -2, r: 1.6, fill: '#fffadd' },
];
const foxEar: Shape[] = [
  { k: 'path', d: 'M4 -34 Q15 -56 30 -61 Q32 -39 22 -24 Z', fill: '#fff4dc', ...O },
  { k: 'poly', p: [12,-34,26,-52,20,-29], fill: '#fa6276' },
  { k: 'poly', p: [19,-52,30,-61,30,-46], fill: '#cf3058' },
];
export function blossom(x: number, y: number, radius: number): Shape[] {
  return Array.from({ length: 5 }, (_, i): Shape => ({
    k: 'circle', x: x + radius * Math.cos(i * 1.257), y: y + radius * Math.sin(i * 1.257),
    r: radius * 0.83, fill: i % 2 ? '#ffa4c7' : '#ffe1ef',
  })).concat({ k: 'circle', x, y, r: radius * 0.58, fill: '#ffbf35' });
}

const HAT_ART: Record<string, Shape[]> = {
  ...kawaiiHats,
  'yuta-hair': [
    { k: 'path', d: 'M-25 -3 L-30 -15 L-33 -13 Q-32 -24 -25 -31 Q-17 -42 -6 -39 Q3 -49 20 -39 Q28 -35 30 -25 L35 -18 L30 -19 L31 -12 L27 -14 L24 -5 Q24 -21 15 -28 Q18 -21 14 -16 Q14 -28 6 -30 Q9 -23 4 -12 Q5 -27 -2 -29 L-9 -24 L-8 -28 Q-18 -25 -20 -12 L-21 -20 Z', fill: '#192334', ...O },
    { k: 'path', d: 'M-29 -20 Q-23 -38 -8 -37 L-4 -33 Q-17 -35 -29 -20 M-4 -38 Q9 -47 23 -33 L16 -35 L23 -29 Q9 -36 4 -33 Z', fill: '#34465a' },
    { k: 'path', d: 'M-23 -29 Q-18 -36 -12 -34 Q-15 -31 -23 -29 M8 -39 Q15 -39 17 -36 Q10 -36 8 -39', fill: '#53637a' },
  ],
  'starlight-crown': [
    { k: 'path', d: 'M-24 -32 L-24 -49 L-13 -43 L0 -66 L13 -43 L24 -49 L24 -32 Q0 -25 -24 -32 Z', fill: '#6943ac', ...O },
    { k: 'path', d: 'M-23 -34 L-23 -47 L-13 -40 L0 -62 L13 -40 L23 -47 L23 -34', fill: null, stroke: '#ffd77a', sw: 3.2 },
    { k: 'path', d: 'M-22 -35 Q0 -29 22 -35', fill: null, stroke: '#ffd77a', sw: 4 },
    { k: 'poly', p: star(0,-47,10,0.33,4), fill: '#abedff', stroke: '#fff8e0', sw: 1.4 },
    { k: 'circle', x: -15, y: -36, r: 2.5, fill: '#f6c7ff' },
    { k: 'circle', x: 15, y: -36, r: 2.5, fill: '#f6c7ff' },
  ],
  'prism-tiara': [
    { k:'poly',p:[-21,-30,-24,-51,-10,-42,0,-62,10,-42,24,-51,21,-30],fill:'#6935cf',...O },
    { k:'poly',p:[-20,-33,0,-43,20,-33],fill:'#dc92ff' },
    { k:'poly',p:[0,-56,6,-44,0,-36,-6,-44],fill:'#69fff6',stroke:'#ffffff',sw:1.5 },
  ],
  cloud: [
    { k: 'path', d: 'M-21 -31 C-40 -32 -35 -53 -20 -52 C-18 -73 14 -73 17 -54 C39 -57 40 -31 22 -31 Z', fill: '#ecf9ff', ...O },
    { k: 'path', d: 'M-25 -39 Q0 -34 25 -39', fill: null, stroke: '#aad7ff', sw: 5 },
  ],
  sleepy: [
    { k: 'path', d: 'M-23 -32 Q-29 -40 -23 -63 L-10 -55 Q0 -58 10 -55 L24 -63 Q31 -37 21 -32 Q0 -27 -23 -32 Z', fill: '#ffad57', ...O },
    { k: 'poly', p: [-4,-55,0,-48,4,-55], fill: '#d76430' },
    { k: 'circle', x: 0, y: -40, r: 2, fill: '#b13d56' },
    ...[-14,14].map((x): Shape => ({ k: 'ellipse', x, y: -32, rx: 7, ry: 4, fill: '#fff1da', ...O })),
  ],
  universe: [
    { k: 'ellipse', x: 0, y: -45, rx: 29, ry: 8, fill: null, stroke: INK, sw: 5 },
    { k: 'ellipse', x: 0, y: -45, rx: 29, ry: 8, fill: null, stroke: '#73eaff', sw: 2 },
    { k: 'circle', x: 0, y: -47, r: 17, fill: '#6241bf', ...O },
    { k: 'path', d: 'M-16 -43 Q-5 -39 14 -55 Q17 -51 16 -46 Q0 -35 -14 -39 Z', fill: '#bd86ff' },
    { k: 'poly', p: star(-6,-55,5), fill: '#ffffff' },
    { k: 'poly', p: star(20,-64,6,0.36,4), fill: '#ffd350', ...O },
  ],
  kitsune: [
    ...foxEar, ...mirror(foxEar),
    { k: 'path', d: 'M-24 -29 Q0 -44 24 -29', fill: null, stroke: '#d82652', sw: 5 },
    ...blossom(17,-34,6),
    { k: 'circle', x: -18, y: -29, r: 5, fill: '#ffd45c', ...O },
  ],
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
  dango: [body(), ...candyWall(false)],
  'candy-kingdom': [body(), ...candyWall(true)],
  classic: [body(), shine],
  galaxy: [
    body(),
    { k: 'rect', x: -81, y: -6, w: 162, h: 12, r: 6, fill: '#29195e' },
    { k: 'path', d: 'M-78 2 Q-35 -10 0 0 Q36 10 78 -3 Q35 5 0 -3 Q-35 -12 -78 2 Z', fill: '#ab74ff' },
    ...range(-70,70,14).map((x): Shape => ({ k: 'poly', p: star(x,0,x % 28 ? 3 : 6,0.32,4), fill: x % 28 ? '#72efff' : '#fff7d9' })),
  ],
  sakura: [
    body(),
    { k: 'rect', x: -81, y: -6, w: 162, h: 12, r: 6, fill: '#88334a' },
    { k: 'path', d: 'M-77 2 Q-40 -5 0 1 Q40 6 77 -2', fill: null, stroke: '#f69c72', sw: 2 },
    ...range(-66,66,33).flatMap(x => blossom(x,0,3.2)),
  ],
  magma: [
    body(),
    { k: 'rect', x: -81, y: -6, w: 162, h: 12, r: 6, fill: '#ff6728' },
    ...range(-70,70,20).map((x): Shape => ({
      k: 'poly', p: [x-9,-6,x+9,-6,x+7,0,x,4,x-7,0], fill: '#411d40',
    })),
    ...range(-60,60,20).map((x): Shape => ({
      k: 'poly', p: [x,-3,x+3,2,x,5,x-3,2], fill: '#fff29a',
    })),
  ],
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

export const fxSlots = ['skin','aura','trail','spawn','victory'] as const;
export type FxSlot = typeof fxSlots[number];
export type Effects = Partial<Record<FxSlot,string>>;
export type CosmeticKind = FxSlot | Slot | 'hat' | 'wall' | 'dance' | 'emote';
export interface CosmeticItem {
  kind: CosmeticKind; id: string; name: string; level: number;
  /** A Daily Journey collectible uses this milestone instead of XP level. */
  journeyDays?: 7 | 14 | 30;
}

export const effects: CosmeticItem[] = [
  { kind: 'aura', id: 'orbit-blue', name: 'Azure Orbit', level: 1 },
  { kind: 'aura', id: 'rift-red', name: 'Crimson Rift', level: 1 },
  { kind: 'skin', id: 'deku', name: 'Deku', level: 15 },
  { kind: 'skin', id: 'bakugo', name: 'Bakugo', level: 23 },
  { kind: 'skin', id: 'all-might', name: 'All Might', level: 35 },
  { kind: 'skin', id: 'gojo', name: 'Gojo Satoru', level: 20 },
  { kind: 'skin', id: 'sukuna', name: 'Ryomen Sukuna', level: 25 },
  { kind: 'skin', id: 'geto', name: 'Geto Suguru', level: 30 },
  {kind:'skin', id:'galaxy-skin',name:'Galaxy',level:32},
  {kind:'skin', id:'lava',name:'Lava',level:29},
  {kind:'skin', id:'holo',name:'Hologram',level:18},
  {kind:'aura', id:'volt',name:'Lightning',level:20},
  {kind:'aura', id:'flame',name:'Fire & Smoke',level:30},
  {kind:'aura', id:'cosmic',name:'Cosmic',level:33},
  {kind:'aura', id:'glitch',name:'Glitch',level:26},
  {kind:'trail', id:'rainbow',name:'Rainbow',level:13},
  {kind:'trail', id:'dust',name:'Stardust',level:15},
  {kind:'trail', id:'echo',name:'Afterimage',level:25},
  {kind:'spawn', id:'portal',name:'Portal',level:23},
  {kind:'spawn', id:'phase',name:'Dissolve',level:37},
  {kind:'victory', id:'nova',name:'Nova Burst',level:34},
  {kind:'victory', id:'aurora',name:'Aurora',level:47},
  { kind: 'aura', id: 'love', name: 'Love Bubbles', level: 10 },
  { kind: 'trail', id: 'paws', name: 'Paw Prints', level: 15 },
  { kind: 'aura', id: 'ribbon', name: 'Magical Ribbon', level: 41 },
  { kind: 'skin', id: 'bubblegum', name: 'Bubblegum', level: 43 },
  { kind: 'trail', id: 'cotton', name: 'Cotton Candy', level: 47 },
  { kind: 'victory', id: 'hearts', name: 'Heart Explosion', level: 48 },
];

export function cleanEffects(raw: Record<string,unknown>, level=Infinity): Effects {
  const result:Effects={};
  for(const key of fxSlots){
    const item=effects.find(i=>i.kind===key && i.id===raw[key] && i.level<=level);
    if(item) result[key]=item.id;
  }
  return result;
}

// Version 1: one digit per slot. Append only, never reorder or reuse a code.
const wireEffects = {
  skin: ['', 'galaxy-skin', 'lava', 'holo', 'gojo', 'sukuna', 'geto', 'bubblegum', 'deku', 'bakugo', 'all-might'],
  aura: ['', 'volt', 'flame', 'cosmic', 'glitch', 'orbit-blue', 'rift-red', 'love', 'ribbon'],
  trail: ['', 'rainbow', 'dust', 'echo', 'paws', 'cotton'],
  spawn: ['', 'portal', 'phase'],
  victory: ['', 'nova', 'aurora', 'hearts'],
} satisfies Record<FxSlot, string[]>;

export function encodeEffects(look: Effects): string {
  const digits = fxSlots.map(key => Math.max(0, wireEffects[key].indexOf(look[key] ?? '')).toString(36)).join('');
  return digits === '00000' ? '' : '1' + digits;
}

export function decodeEffects(value?: string | null): Effects {
  const result: Effects = {};
  if (!value || value.length !== 6 || !/^1[0-9a-z]{5}$/.test(value)) return result;
  fxSlots.forEach((key, index) => {
    const id = wireEffects[key][parseInt(value[index + 1], 36)];
    if (id) result[key] = id;
  });
  return result;
}

export const HATS: CosmeticItem[] = [
  { kind: 'hat', id: 'classic', name: 'Classic', level: 1 },
  { kind: 'hat', id: 'yuta-hair', name: 'Yuta Hair', level: 1 },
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
  { kind: 'hat', id: 'dragon', name: 'Dragon Egg', level: 30 },
  { kind: 'hat', id: 'universe', name: 'Tiny Universe', level: 32 },
  { kind: 'hat', id: 'kitsune', name: 'Kitsune Ears', level: 35 },
  { kind: 'hat', id: 'cloud', name: 'Moody Cloud', level: 38 },
  { kind: 'hat', id: 'sleepy', name: 'Sleepy Cat', level: 39 },
  { kind: 'hat', id: 'adaptation', name: 'Wheel of Adaptation', level: 47 },
  { kind: 'hat', id: 'butterfly', name: 'Butterfly Dream', level: 48 },
  { kind: 'hat', id: 'worldtree', name: 'World Tree', level: 49 },
  { kind: 'hat', id: 'prism-tiara', name: 'Prism Tiara', level: 28 },
  { kind: 'hat', id: 'genesis', name: 'Cosmic Genesis', level: 50 },
  { kind: 'hat', id: 'starlight-crown', name: 'Starlight Crown', level: 1, journeyDays: 30 },
  { kind: 'hat', id: 'strawberry', name: 'Strawberry Hat', level: 2 },
  { kind: 'hat', id: 'bunny-ears', name: 'Bunny Ears', level: 4 },
  { kind: 'hat', id: 'eggshell', name: 'Eggshell', level: 9 },
  { kind: 'hat', id: 'loaf', name: 'Bread Loaf', level: 12 },
  { kind: 'hat', id: 'shortcake', name: 'Royal Shortcake', level: 37 },
  { kind: 'hat', id: 'moon-bunny', name: 'Moon Bunny', level: 45 },
  ...mochiHats,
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
  { kind: 'wall', id: 'magma', name: 'Magma Scale', level: 29 },
  { kind: 'wall', id: 'galaxy', name: 'Galaxy Rift', level: 33 },
  { kind: 'wall', id: 'sakura', name: 'Sakura Wood', level: 36 },
  { kind: 'wall', id: 'dango', name: 'Dango Wall', level: 8 },
  { kind: 'wall', id: 'candy-kingdom', name: 'Candy Kingdom', level: 44 },
];

/**
 * Victory dances: what the winner's pawn does on the board (and on the results card).
 * Shared choreography lives in client/game/dances.ts.
 */
export const mythicDances = [
  { kind: 'dance', id: 'prism', name: 'Prism Waltz', level: 48, colors: [0xff74cd, 0x71eeff], shape: 'circle', points: 6 },
  { kind: 'dance', id: 'grove', name: 'Grove Rising', level: 49, colors: [0x55efac, 0xffdc65], shape: 'rect', points: 8 },
  { kind: 'dance', id: 'eclipse', name: 'Eclipse Orbit', level: 50, colors: [0xb795ff, 0x79eaff], shape: 'star', points: 5 },
] as const;

export function mythicDance(id?: string) {
  return mythicDances.find(d => d.id === id);
}

export const DANCES: CosmeticItem[] = [
  { kind: 'dance', id: 'classic', name: 'Hop', level: 1 },
  { kind: 'dance', id: 'wiggle', name: 'Wiggle', level: 1 },
  { kind: 'dance', id: 'jelly', name: 'Jelly', level: 4 },
  { kind: 'dance', id: 'flip', name: 'Backflip', level: 9 },
  { kind: 'dance', id: 'disco', name: 'Disco', level: 14 },
  { kind: 'dance', id: 'tornado', name: 'Tornado', level: 19 },
  { kind: 'dance', id: 'rocket', name: 'Rocket', level: 24 },
  { kind: 'dance', id: 'awakening', name: 'Dragon Awakening', level: 31 },
  { kind: 'dance', id: 'supernova', name: 'Supernova', level: 34 },
  { kind: 'dance', id: 'blossoms', name: 'Thousand Blossoms', level: 37 },
  ...mythicDances,
  { kind: 'dance', id: 'levitate', name: 'Gravity Bloom', level: 1 },
  { kind: 'dance', id: 'crosscut', name: 'Crimson Cross', level: 1 },
  { kind: 'dance', id: 'meltdown', name: 'Meltdown', level: 1 },
];

const EMOTE_LEVELS: Record<string, number> = {
  '🥳': 3, '😎': 6, '🤔': 9, '😭': 12, '💀': 15, '🙏': 17, '👀': 20, '🎉': 22, '💯': 25, '🐢': 27,
};
export const EMOTE_ITEMS: CosmeticItem[] = UNLOCK_EMOTES.map((e) => ({
  kind: 'emote', id: e, name: e, level: EMOTE_LEVELS[e] ?? 99,
}));

export const ALL_ITEMS: CosmeticItem[] = [...HATS, ...WALLS, ...DANCES, ...EMOTE_ITEMS, ...accessories, ...effects];
export type JourneyCosmetic = CosmeticItem & { journeyDays: 7 | 14 | 30 };
/** Starlight Traveler set, ordered by completed journey-day milestone. */
export const JOURNEY_COSMETICS = ALL_ITEMS
  .filter((i): i is JourneyCosmetic => i.journeyDays !== undefined)
  .sort((a, b) => a.journeyDays - b.journeyDays);
export const MAX_UNLOCK_LEVEL = Math.max(...ALL_ITEMS.filter(i => i.journeyDays === undefined).map(i => i.level));

export function hatArt(id: string | undefined, stage = 2, reacting = false): Shape[] {
  if (id === 'sleepy' || id === 'cloud') {
    const face: Shape[] = [...HAT_ART[id]];
    if (id === 'cloud' && reacting) {
      face[0] = { ...face[0], fill: '#9692db' };
      face.push({ k: 'poly', p: [-2,-40,3,-40,0,-35,5,-35,-3,-26,-1,-33,-5,-33], fill: '#ffce36' });
    }
    for (const x of [-10, 10]) {
      face.push(reacting === (id === 'sleepy')
        ? { k: 'circle', x, y: -45, r: 3, fill: INK }
        : { k: 'path', d: `M${x - 4} -46 Q${x} -41 ${x + 4} -46`, fill: null, ...O });
    }
    return face;
  }
  if (id === 'dragon') return DRAGON_FORMS[stage] ?? DRAGON_FORMS[0];
  const forms = evolution(id)?.forms;
  if (forms) return forms[stage] ?? forms[0];
  return HAT_ART[id ?? ''] ?? [];
}
export function wallArt(id: string | undefined): Shape[] { return WALL_ART[id ?? ''] ?? WALL_ART.classic; }

/** What a player wears, and how they celebrate. Every id defaults to 'classic'. */
export interface Cosmetics extends Accessories, Effects { title?: string; hat: string; wall: string; dance: string }
export const DEFAULT_COSMETICS: Cosmetics = { hat: 'classic', wall: 'classic', dance: 'classic' };

/** Accept only known ids (the server runs this on what a browser sends). */
export function cleanCosmetics(raw: unknown): Cosmetics {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const hat = typeof o.hat === 'string' && HATS.some((h) => h.id === o.hat) ? o.hat : 'classic';
  const wall = typeof o.wall === 'string' && WALLS.some((w) => w.id === o.wall) ? o.wall : 'classic';
  const dance = typeof o.dance === 'string' && DANCES.some((d) => d.id === o.dance) ? o.dance : 'classic';
  return { hat, wall, dance, ...cleanAccessories(o), ...cleanEffects(o) };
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

export function isUnlocked(item: CosmeticItem, level: number, journeyDays = 0): boolean {
  return item.journeyDays === undefined ? level >= item.level : journeyDays >= item.journeyDays;
}

/** Items that unlock when going from level `from` to level `to`. */
export function unlocksBetween(from: number, to: number): CosmeticItem[] {
  return ALL_ITEMS.filter((i) => i.journeyDays === undefined && i.level > from && i.level <= to);
}

/** The next item still locked at `level`, if any. */
export function nextUnlock(level: number): CosmeticItem | null {
  return ALL_ITEMS.filter((i) => i.journeyDays === undefined && i.level > level).sort((a, b) => a.level - b.level)[0] ?? null;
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
