import type { Shape } from './cosmetics';

// The room already synchronizes distances and winners. No new replay state is needed.
export function evolutionStage(distance: number, won: boolean) {
  if (won) return 3;
  if (distance <= 0 || distance > 5) return 0;
  return distance <= 2 ? 2 : 1;
}

export const stages = ['6+ steps', '3–5 steps', '1–2 steps', 'Victory'];
const ink = '#1d1240', gold = '#ffce44', frost = '#a6faff', pink = '#ff77b5';
const edge = { stroke: ink, sw: 2.3 };
const path = (d: string, fill: string): Shape => ({ k: 'path', d, fill, ...edge });
const dot = (x: number, y: number, r: number, fill: string, outline = false): Shape =>
  ({ k: 'circle', x, y, r, fill, ...(outline ? edge : {}) });
const oval = (x: number, y: number, rx: number, ry: number, fill: string): Shape =>
  ({ k: 'ellipse', x, y, rx, ry, fill, ...edge });
function spark(x: number, y: number, radius: number, fill = gold): Shape {
  const p = Array.from({ length: 8 }, (_, i) => {
    const r = i % 2 ? radius * .35 : radius;
    return [x + r * Math.cos(i * Math.PI / 4), y + r * Math.sin(i * Math.PI / 4)];
  }).flat();
  return { k: 'poly', p, fill, stroke: ink, sw: 1.5 };
}
const leaf = path('M-28 -35 Q-8 -52 28 -34 Q-5 -22 -28 -35 Z', '#64d665');
const antennae = path('M-8 -60 Q0 -44 8 -60 L0 -49 Z', ink);
const wings = (fairy: boolean): Shape[] => [
  ...[-1, 1].flatMap((s): Shape[] => [
    path(`M0 -45 Q${s*10} -66 ${s*29} -67 Q${s*36} -48 ${s*17} -44 Q${s*31} -29 ${s*13} -29 Q${s*6} -29 0 -45 Z`, fairy ? '#8f63ff' : '#ff63a5'),
    dot(19*s, -55, 6, fairy ? frost : gold), dot(12*s, -39, 3.5, '#fff3fd'),
    dot(26*s, -62, 2, '#ffffff'),
  ]),
  antennae, oval(0, -42, 5, 11, fairy ? '#ffcc4c' : '#5ceabe'),
];
const butterfly: Shape[][] = [
  [leaf, ...[-14,-5,4].map(x => dot(x, -41, 7, '#bff24d', true)),
    dot(14,-46,10,'#66ea92',true), dot(12,-47,1.8,ink), dot(19,-47,1.8,ink),
    path('M13 -55 L10 -62 L14 -56 L20 -61 L16 -55 Z', ink)],
  [leaf, oval(0,-49,12,18,'#ffe58c'),
    path('M-12 -50 L11 -58 L12 -50 L-10 -42 Z', '#ffaa4e'),
    path('M-9 -40 L11 -46 L7 -38 L-4 -34 Z', gold), spark(19,-61,6)],
  wings(false),
  [...wings(true), dot(0,-52,9,'#fff1d5',true), dot(-3,-52,1.6,ink), dot(3,-52,1.6,ink),
    path('M-8 -60 L-10 -69 L-4 -65 L0 -73 L4 -65 L10 -69 L8 -60 Z',gold),
    spark(-31,-38,6,frost), spark(31,-38,6,frost)],
];

const trunk = path('M-15 -30 Q-3 -37 -6 -51 L-15 -60 L0 -54 L14 -63 L6 -49 Q4 -35 15 -30 Z','#bd6a42');
const canopy = (flowering: boolean): Shape[] => [
  trunk, ...[-1,1].map(s => dot(s*15,-50,13,flowering ? '#ff82ae' : '#17b17c',true)),
  dot(0,-60,16,flowering ? '#ffb3d7' : '#87e35d',true),
  ...[-1,1].map(s => dot(s*8,-53,7,flowering ? '#ffb3d7' : '#87e35d')),
  dot(-7,-66,3,'#fff9d0'),
];
const tree: Shape[][] = [
  [oval(0,-35,15,5,'#974d3d'),path('M0 -34 Q-2 -51 -22 -48 Q-14 -64 0 -50 Q8 -67 23 -57 Q19 -43 4 -46 L4 -34 Z','#81de53')],
  [trunk, ...[-1,1].map(s => oval(12*s,-53,11,7,'#6ce06a')), dot(0,-61,10,'#adeb5e',true)],
  canopy(false),
  [...canopy(true), ...[[-19,-50],[18,-53],[0,-63],[-5,-45]].flatMap(([x,y]): Shape[] => [
    ...[0,1,2,3,4].map(i => dot(x+3*Math.cos(1.257*i),y+3*Math.sin(1.257*i),2.6,'#fff7ee')),
    dot(x,y,2,gold),
  ]), spark(-29,-63,5), spark(28,-39,5)],
];

const starCore = [spark(0,-48,18), dot(0,-48,4,'#fffdd2')];
const genesis: Shape[][] = [
  [spark(-13,-41,8,frost), spark(6,-49,11), spark(18,-37,5,pink), dot(-9,-58,3,'#ae89ff',true)],
  [...starCore, spark(-19,-57,5,pink), spark(20,-40,6,frost)],
  [dot(0,-48,18,'#7150d9',true), dot(-6,-56,5,'#b896ff'),
    path('M-17 -46 Q-35 -38 -20 -39 Q17 -42 29 -60 Q34 -48 4 -39 Q-33 -28 -31 -40 Q-28 -45 -17 -46 Z',frost), spark(20,-66,5)],
  [oval(0,-49,33,16,'#352177'),
    path('M-30 -48 C-14 -71 24 -60 14 -46 C13 -57 -13 -61 -30 -48 Z','#c796ff'),
    path('M30 -50 C14 -27 -24 -38 -14 -52 C-13 -41 13 -37 30 -50 Z',frost),
    spark(0,-49,13), dot(0,-49,3,'#ffffff'), spark(-22,-65,7,pink), spark(24,-37,6), spark(10,-69,5,frost)],
];

// The board rotates the circular artwork inside a tilted plane. SVG uses its projected coordinates.
export const wheelTilt = 0.46;
export const wheelY = -54;
export function wheelArt(stage: number, projected = true): Shape[] {
  const scale = projected ? wheelTilt : 1;
  const y = (v: number) => (projected ? wheelY : 0) + scale * v;
  const metal = ['#c47948', '#ffb625', '#ffdb47', '#fff9cd'][stage];
  const ring = (offset: number, stroke: string, sw: number): Shape =>
    ({ k: 'ellipse', x: 0, y: y(offset), rx: 25, ry: 25 * scale, fill: null, stroke, sw });
  const art: Shape[] = [];
  if (stage >= 2) art.push({ ...ring(0, gold, 17), alpha: 0.22 });
  art.push(ring(3, ink, 8), ring(3, '#a65323', 5), ring(0, metal, 5), ring(-2, '#fff1ac', 1.5));
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const x = 26 * Math.cos(angle), z = 26 * Math.sin(angle);
    const lit = stage >= 2 || (stage === 1 && i % 2 === 0);
    art.push(
      { k: 'poly', p: [-z / 8, y(x / 8), x, y(z), z / 8, y(-x / 8)], fill: metal, stroke: ink, sw: 1 },
      { k: 'poly', p: [x, y(z - 9), x + 5, y(z), x, y(z + 9), x - 5, y(z)],
        fill: lit ? (stage === 3 ? '#ffffff' : '#fff791') : '#463358', ...edge },
      { k: 'poly', p: [x, y(z - 6), x + 3, y(z), x, y(z + 5)], fill: lit ? '#ffa51e' : '#927798' },
    );
  }
  art.push(oval(0, y(0), 8, 10 * scale, metal),
    { k: 'ellipse', x: 0, y: y(-2), rx: 4, ry: 5 * scale, fill: stage ? '#ffffff' : '#633b53' });
  if (stage === 3) {
    for (const side of [-1, 1]) {
      const x = 31 * side, z = 18 * side;
      art.push({ k: 'poly', fill: '#fffde0', stroke: '#ffbc23', sw: 1.2,
        p: [x, y(z - 12), x + 1.5, y(z - 2), x + 5, y(z), x + 1.5, y(z + 2),
          x, y(z + 12), x - 1.5, y(z + 2), x - 5, y(z), x - 1.5, y(z - 2)] });
    }
  }
  return art;
}

interface Evolution {
  names: [string, string, string, string];
  colors: [number, number];
  forms?: Shape[][];
}
const evolutions = new Map<string, Evolution>([
  ['dragon', { names: ['Egg', 'Hatching', 'Wings', 'Crowned'], colors: [0xff9235, 0xffdb55] }],
  ['adaptation', { names: ['Dormant', 'Awakening', 'Adapted', 'Ascended'], colors: [0xffca34, 0xfff9dc],
    forms: [0, 1, 2, 3].map(stage => wheelArt(stage)) }],
  ['butterfly', { names: ['Caterpillar', 'Cocoon', 'Butterfly', 'Fairy'], colors: [0xff70b4, 0x9b61ff], forms: butterfly }],
  ['worldtree', { names: ['Sprout', 'Sapling', 'Tree', 'Bloom'], colors: [0x79db64, 0xff8dbc], forms: tree }],
  ['genesis', { names: ['Stardust', 'Star', 'Planet', 'Galaxy'], colors: [0x8cefff, 0xffcb55], forms: genesis }],
]);
export const evolution = (hat?: string) => evolutions.get(hat ?? '');
