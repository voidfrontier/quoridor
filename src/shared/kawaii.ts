import type { CosmeticItem, Shape } from './cosmetics';

const ink = '#301d50',
  pink = '#ff81a8',
  cream = '#fff5df',
  gold = '#ffce56';
const mint = '#70e3bc',
  lilac = '#c9a2ff',
  white = '#ffffff',
  red = '#f74d76';
const path = (d: string, fill: string | null, stroke = ink, sw = 2): Shape => ({ k: 'path', d, fill, stroke, sw });
const oval = (x: number, y: number, rx: number, ry: number, fill: string, sw = 0): Shape => ({
  k: 'ellipse',
  x,
  y,
  rx,
  ry,
  fill,
  stroke: sw ? ink : undefined,
  sw,
});
const sides = (draw: (side: number) => Shape[]) => [-1, 1].flatMap(draw);
const heart = (x: number, y: number, r: number, fill = red): Shape =>
  path(
    `M${x} ${y + r} C${x - 2 * r} ${y - r * 0.4} ${x - r * 0.65} ${y - r * 1.6} ${x} ${y - r * 0.7} C${x + r * 0.65} ${y - r * 1.6} ${x + 2 * r} ${y - r * 0.4} ${x} ${y + r} Z`,
    fill,
    ink,
    1,
  );
const face = (x: number, y: number, gap = 4) => [
  ...sides((s) => [oval(x + s * gap, y, 1.2, 1.6, ink), oval(x + s * (gap + 2), y + 2, 1.6, 1, pink)]),
  path(`M${x - 1.5} ${y + 1} Q${x} ${y + 3.5} ${x + 1.5} ${y + 1}`, null, ink, 1),
];
const bunny = [
  ...sides((s) => [oval(s * 6, -53, 4, 10, white, 1.6), oval(s * 6, -54, 2, 6, pink)]),
  oval(0, -40, 13, 10, white, 2),
  ...face(0, -41),
];
const bow = [path('M0 -34 Q-16 -45 -11 -30 L0 -33 L11 -30 Q16 -45 0 -34Z', pink), oval(0, -34, 3, 3, red, 1)];
const angel = sides((s) => [
  path(`M${s * 10} -42 Q${s * 18} -51 ${s * 25} -49 Q${s * 25} -43 ${s * 20} -42 Q${s * 25} -38 ${s * 10} -35Z`, cream),
]);
export const mochiHats: CosmeticItem[] = [
  { kind: 'hat', id: 'mochi-egg', name: 'Mystery Mochi', level: 5 },
  { kind: 'hat', id: 'mochi-baby', name: 'Baby Bunny', level: 15 },
  { kind: 'hat', id: 'mochi-bow', name: 'Ribbon Bunny', level: 25 },
  { kind: 'hat', id: 'mochi-angel', name: 'Angel Bunny', level: 35 },
  { kind: 'hat', id: 'mochi-crown', name: 'Celestial Bunny', level: 50 },
];

export function evolveMochi(hat: string, before: number, after: number) {
  if (!mochiHats.some((h) => h.id === hat)) return hat;
  for (const h of mochiHats) if (before < h.level && h.level <= after) hat = h.id;
  return hat;
}

export const kawaiiHats: Record<string, Shape[]> = {
  'mochi-egg': [...sides((s) => [oval(5 * s, -44, 4, 6, white, 2)]), oval(0, -38, 14, 9, white, 2)],
  'mochi-baby': bunny,
  'mochi-bow': [...bunny, ...bow],
  'mochi-angel': [...angel, ...bunny, ...bow],
  'mochi-crown': [
    ...angel,
    ...bunny,
    ...bow,
    path('M-7 -48 L-9 -57 L-4 -54 L0 -61 L4 -54 L9 -57 L7 -48Z', gold),
    heart(0, -52, 2),
  ],
  strawberry: [
    path('M-20 -28 Q-23 -52 0 -51 Q23 -52 20 -28 Q0 -34 -20 -28Z', red),
    path('M0 -48 Q-15 -46 -11 -54 L-3 -52 Q0 -63 4 -52 L13 -54 Q12 -46 0 -48Z', mint),
    heart(-11, -38, 3, cream),
    heart(11, -38, 3, cream),
    heart(0, -43, 3, cream),
  ],
  'bunny-ears': [
    path('M-13 -29 C-34 -70 -7 -76 -4 -32Z', white),
    path('M-12 -36 Q-23 -66 -14 -55 L-9 -37Z', pink, pink),
    path('M4 -32 Q8 -72 24 -43 Q23 -37 16 -44 L13 -29Z', white),
    path('M9 -36 Q11 -52 15 -50 L12 -36Z', pink, pink),
  ],
  eggshell: [
    oval(0, -40, 14, 14, gold, 2),
    ...face(0, -44),
    path('M-18 -39 L-10 -34 L-4 -40 L3 -34 L10 -40 L18 -39 Q16 -26 0 -28 Q-16 -26 -18 -39Z', white),
  ],
  loaf: [
    path('M-23 -20 L-23 -34 C-40 -52 -8 -59 0 -54 C12 -59 39 -50 23 -34 L23 -20 Q0 -38 -23 -20Z', '#df9452'),
    path('M-18 -28 Q-32 -48 0 -49 Q32 -48 18 -28 Q0 -40 -18 -28Z', cream),
    heart(0, -42, 4),
  ],
  shortcake: [
    path('M-21 -28 L-21 -42 L21 -42 L21 -28Z', cream),
    path('M-20 -33 L20 -33', null, red, 3),
    path('M-22 -42 Q-20 -49 0 -48 Q23 -49 22 -42 Q22 -35 14 -40 Q8 -30 3 -40 Q-4 -33 -9 -40 Q-20 -33 -22 -42Z', white),
    oval(0, -51, 10, 8, red, 2),
    oval(0, -59, 6, 3, mint, 1),
    heart(0, -51, 3, cream),
    ...sides((s) => [oval(s * 16, -48, 4, 4, gold, 1)]),
  ],
  'moon-bunny': [...bunny, path('M-15 -61 C-40 -27 4 -12 23 -43 Q-15 -25 -15 -61Z', gold), heart(17, -54, 4, gold)],
};

export const kawaiiAccessories: Record<string, Shape[]> = {
  bandage: [path('M9 2 L23 -5 L27 3 L13 10Z', cream, ink, 1), heart(18, 2, 3)],
  bib: [
    path('M-18 9 Q0 15 18 9 Q15 29 0 26 Q-15 29 -18 9Z', cream),
    ...sides((s) => [oval(4 * s, 15, 2, 2, '#ab644a')]),
    oval(0, 18, 5, 4, '#ecaf7e'),
    oval(-2, 18, 1, 1, ink),
    oval(2, 18, 1, 1, ink),
  ],
  princess: [
    path('M-23 9 Q0 24 23 9 L27 19 Q25 26 16 23 Q9 30 0 25 Q-10 30 -16 23Z', cream),
    path('M0 17 Q-18 2 -13 22 L0 18 L13 22 Q18 2 0 17Z', pink),
    heart(0, 17, 4),
  ],
  teddy: [
    oval(18, -31, 5, 5, '#c78b65', 2),
    oval(38, -31, 5, 5, '#c78b65', 2),
    oval(28, -22, 14, 13, '#ecaf7e', 2),
    ...face(30, -22),
    heart(30, -9, 5),
  ],
  cherub: [
    path('M18 -6 Q29 -32 47 -36 Q50 -23 40 -18 Q51 -17 38 -6 Q47 0 28 6 L18 4Z', cream),
    path('M28 -11 L40 -22 M30 -6 L39 -12', null, ink, 1),
    heart(37, -24, 4),
  ],
  pudding: [
    path('M23 19 L26 5 Q34 1 42 5 L45 19 Q45 26 34 26 Q23 26 23 19Z', gold),
    path('M25 8 Q25 0 34 1 Q43 0 43 8 Q39 11 38 8 Q34 14 31 8Z', '#bc623d'),
    oval(34, 0, 3, 3, red, 1),
    ...face(34, 15),
  ],
  mochicorn: [
    path('M24 13 L25 0 L34 8 L43 0 L44 13Z', pink),
    oval(34, 15, 12, 10, cream, 2),
    path('M30 6 L34 -8 L38 6Z', gold),
    oval(39, 6, 5, 3, lilac, 1),
    oval(43, 9, 4, 3, mint, 1),
    ...face(34, 15),
  ],
  'dream-dragon': [
    path('M30 7 L22 -2 L24 11 L18 6 L18 17 L30 18 L47 16 L48 5 L42 10 L44 -2 L36 7Z', pink),
    oval(34, 14, 11, 11, mint, 2),
    ...face(34, 11),
    oval(34, 17, 6, 3, cream, 1),
    oval(32, 17, 1, 1, ink),
    oval(36, 17, 1, 1, ink),
    heart(28, -7, 3),
  ],
};

export function candyWall(cake: boolean): Shape[] {
  return Array.from({ length: 9 }, (_, i) => {
    const x = (i - 4) * 18;
    const color = [pink, cake ? lilac : cream, mint][i % 3];
    return cake
      ? [
          path(`M${x - 9} -6 L${x + 9} -6 L${x + 9} 7 L${x - 9} 7Z`, color, ink, 1),
          path(`M${x - 9} -7 L${x + 9} -7 Q${x} 4 ${x - 9} -7Z`, white, ink, 1),
          heart(x, 2, 3, gold),
        ]
      : [oval(x, 0, 9, 7, color, 1), ...face(x, -1, 3)];
  }).flat();
}

export const loveBubbles = sides((s) =>
  [-31, -12, 7].flatMap((y, i) => {
    const x = s * (i === 1 ? 40 : 33);
    return [oval(x, y, 7, 7, '#ffc3de', 1), heart(x, y, 4)];
  }),
);
export const bubblegum: Shape[] = [
  { ...oval(0, -4, 24, 25, pink), alpha: 0.72 },
  ...sides((s) => [oval(19 * s, 3, 5, 5, cream), heart(19 * s, 3, 3), oval(13 * s, 14, 2, 2, white)]),
];
export const ribbonBack = path('M-36 4 C-64 -33 62 -39 38 1', null, pink, 5);
export const ribbonFront = [path('M-36 4 Q-15 49 38 1', null, pink, 4), heart(-32, 8, 6)];
export const heartBurst = Array.from({ length: 10 }, (_, i) =>
  heart(37 * Math.cos((i * Math.PI) / 5), 37 * Math.sin((i * Math.PI) / 5) - 6, 5, i % 2 ? pink : red),
);
export const candyTrail = (paws: boolean) =>
  [pink, lilac, mint, cream].flatMap((color, i) => {
    const x = -39 + i * 9,
      y = 5 + i * 7;
    return paws
      ? [oval(x, y, 4, 3, pink), ...sides((s) => [oval(x + s * 4, y - 4, 1.5, 2, pink)]), oval(x, y - 6, 1.5, 2, pink)]
      : [oval(x, y, 8, 3, color), oval(x, y - 3, 4, 4, color)];
  });
