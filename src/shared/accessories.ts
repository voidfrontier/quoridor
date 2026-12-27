import { kawaiiAccessories } from './kawaii';
import type { CosmeticItem, Shape } from './cosmetics';

export const slots = ['outfit', 'wings', 'face', 'pet'] as const;
export type Slot = typeof slots[number];
export type Accessories = Partial<Record<Slot, string>>;

export const accessories: CosmeticItem[] = [
  { kind: 'outfit', id: 'yuta-uniform', name: 'Yuta Uniform', level: 1 },
  { kind: 'face', id: 'yuta-eyes', name: 'Yuta Eyes', level: 1 },
  { kind: 'wings', id: 'yuta-katana', name: 'Yuta Katana', level: 1 },
  { kind: 'outfit', id: 'scarf', name: 'Berry Scarf', level: 6 },
  { kind: 'face', id: 'blush', name: 'Peach Blush', level: 7 },
  { kind: 'wings', id: 'feather', name: 'Cloud Wings', level: 8 },
  { kind: 'pet', id: 'jellypal', name: 'Mint Slime', level: 10 },
  { kind: 'outfit', id: 'knight', name: 'Sun Armor', level: 40 },
  { kind: 'wings', id: 'ember', name: 'Ember Wings', level: 41 },
  { kind: 'face', id: 'sunmark', name: 'Sun Marks', level: 42 },
  { kind: 'pet', id: 'chick', name: 'Fire Chick', level: 43 },
  { kind: 'outfit', id: 'cloak', name: 'Moon Cloak', level: 44 },
  { kind: 'wings', id: 'luna', name: 'Luna Wings', level: 45 },
  { kind: 'face', id: 'stars', name: 'Star Freckles', level: 46 },
  { kind: 'pet', id: 'wisp', name: 'Moon Wisp', level: 47 },
  { kind:'face', id:'star-eyes',name:'Star Eyes',level:11 },
  { kind:'face', id:'pixel-eyes',name:'Pixel Eyes',level:12 },
  { kind:'wings', id:'crystal',name:'Crystal Wings',level:21 },
  { kind:'wings', id:'saturn',name:'Saturn',level:35 },
  { kind:'pet', id:'boo',name:'Boo',level:17 },
  { kind:'pet', id:'luna-pet',name:'Luna',level:36 },
  { kind: 'pet', id: 'starlight-pal', name: 'Starlight Pal', level: 1, journeyDays: 7 },
  { kind: 'wings', id: 'starlight-wings', name: 'Starlight Wings', level: 1, journeyDays: 14 },
  { kind: 'face', id: 'bandage', name: 'Heart Bandage', level: 3 },
  { kind: 'pet', id: 'pudding', name: 'Pudding Pal', level: 5 },
  { kind: 'outfit', id: 'bib', name: 'Baby Bib', level: 6 },
  { kind: 'wings', id: 'teddy', name: 'Teddy Backpack', level: 35 },
  { kind: 'pet', id: 'mochicorn', name: 'Mochicorn', level: 39 },
  { kind: 'wings', id: 'cherub', name: 'Cherub Wings', level: 46 },
  { kind: 'outfit', id: 'princess', name: 'Princess Mochi', level: 49 },
  { kind: 'pet', id: 'dream-dragon', name: 'Dreamy Dragon', level: 50 },
];

/** With no progression arguments this validates catalog IDs for wire/storage, not entitlement. */
export function cleanAccessories(raw: Record<string, unknown>, level = Infinity, journeyDays = level === Infinity ? Infinity : 0): Accessories {
  const result: Accessories = {};
  for (const key of slots) {
    const item = accessories.find(i => i.kind === key && i.id === raw[key]
      && (i.journeyDays === undefined ? i.level <= level : i.journeyDays <= journeyDays));
    if (item) result[key] = item.id;
  }
  return result;
}

export function hasAccessories(look?: Accessories) {
  return slots.some(key => look?.[key]);
}

// An optional, versioned query field leaves the original hat.wall.dance string intact.
export function encodeWear(look: Accessories) {
  return hasAccessories(look) ? ['1', ...slots.map(k => look[k] ?? '')].join('.') : '';
}

export function decodeWear(value?: string | null): Accessories {
  if (!value || value.length > 64) return {};
  const [version, ...ids] = value.split('.');
  if (version !== '1' || ids.length !== slots.length) return {};
  return cleanAccessories(Object.fromEntries(slots.map((key, i) => [key, ids[i]])));
}

const ink = '#1d1240';
const edge = { stroke: ink, sw: 2 };
const path = (d: string, fill: string): Shape => ({ k: 'path', d, fill, ...edge });
const dot = (x: number, y: number, r: number, fill: string): Shape => ({ k: 'circle', x, y, r, fill });
const gem = (x: number, y: number, r: number, fill: string): Shape => ({
  k: 'poly', p: [x, y-r, x+r*.65, y, x, y+r, x-r*.65, y], fill, ...edge,
});
const eyes = [dot(29, 12, 1.6, ink), dot(36, 12, 1.6, ink)];
const gold = '#ffcb44', pink = '#ff5179', mint = '#5bf3cf';

// Wings use one half, mirrored by both renderers. Keep all art inside the cell.
const art: Record<string, Shape[]> = {
  ...kawaiiAccessories,
  'yuta-uniform': [
    path('M-25 1 Q0 9 25 1 Q23 21 0 23 Q-22 21 -25 1 Z', '#f6f7ff'),
    path('M-24 5 L-18 6 L-2 22 L-10 20 Z', '#293349'),
    path('M-25 0 Q-3 6 21 1 L19 9 Q-2 15 -24 7 Z', '#ffffff'),
    { k: 'path', d: 'M-23 3 Q-8 10 18 6 L18 8 Q-3 13 -23 6 Z', fill: '#d1def0' },
    path('M18 2 L16 10 L20 10 L16 17', '#d1def0'),
    ...[6, 15].map(y => ({ ...dot(11, y, 2.5, gold), stroke: ink, sw: 1.4 })),
  ],
  'yuta-eyes': [
    ...[-10, 10].flatMap(x => [
      dot(x, -9, 7.6, '#ce9379'),
      path(`M${x-7} -13 Q${x} -16 ${x+7} -13 Q${x+8} -4 ${x} -4 Q${x-8} -4 ${x-7} -13 Z`, '#ffffff'),
      dot(x, -11, 4, ink),
      { k: 'path' as const, d: `M${x-7} -18 Q${x} -23 ${x+6} -19`, fill: null, ...edge },
    ]),
    { k: 'path', d: 'M-2 -2 Q0 -1 2 -2', fill: null, ...edge },
  ],
  // One rigid diagonal silhouette, unlike the mirrored wing pairs.
  'yuta-katana': [
    path('M-37 -39 L-31 -44 L35 22 L29 28 Z', '#242538'),
    path('M-32 -24 L-35 -27 L-23 -39 L-20 -36 Z', gold),
    path('M25 24 L31 18 L35 22 L29 28 Z', gold),
    ...[-34, -30].map(x => dot(x, x-7, 1.35, '#ffffff')),
  ],
  // A tiny star-shaped companion and matching half-wing, in the Starlight set's
  // jewel-purple, gold and cyan. Shared by the board and SVG wardrobe previews.
  'starlight-pal': [
    path('M32 -3 L36 5 L44 8 L39 14 L40 21 L32 18 L24 21 L25 14 L20 8 L28 5 Z', '#ffd77a'),
    path('M23 9 L28 7 L32 -1 L32 6 L28 12 Z', '#fff2bb'),
    path('M28 18 L32 16 L36 18', '#a966dc'),
    ...eyes, dot(28, 15, 1.7, '#f78aba'), dot(37, 15, 1.7, '#f78aba'),
  ],
  'starlight-wings': [
    path('M20 9 Q27 -10 43 -24 L40 -7 L45 -2 L34 11 L21 13 Z', '#8666d7'),
    path('M23 9 L41 -21 L34 -5 L31 5 Z', '#abedff'),
    path('M25 12 L37 3 L34 11 Z', '#f6c7ff'),
    gem(32, -3, 5, '#ffd77a'),
    dot(37, -11, 1.6, '#fff8e0'),
  ],
  'star-eyes': [-10,10].flatMap(x=>[
    dot(x,-12,7,ink), { k:'poly' as const,fill:gold,p:Array.from({length:10},(_,i)=>{
      const a=i*Math.PI/5-Math.PI/2,r=i%2?2.9:6.5;
      return [x+r*Math.cos(a),-12+r*Math.sin(a)];
    }).flat() },
  ]),
  'pixel-eyes': [-10,10].flatMap((x):Shape[]=>[
    {k:'rect',x:x-7,y:-20,w:14,h:16,fill:ink},
    {k:'rect',x:x-4,y:-17,w:6,h:4,fill:mint},
  ]),
  crystal:[
    path('M19 -11 L44 -30 L39 -8 L44 -6 L33 10 L19 13 Z','#88d8ff'),
    {k:'poly',p:[19,7,42,-26,32,-7],fill:'#ffffff'},
    {k:'poly',p:[21,10,40,-5,31,8],fill:'#9871ff'},
  ],
  saturn:[
    {k:'path',d:'M0 -13 C58 -13 58 13 0 13',stroke:ink,sw:7,fill:null},
    {k:'path',d:'M0 -13 C58 -13 58 13 0 13',stroke:gold,sw:3,fill:null},
    {...dot(39,-6,4,'#fff9bc'),...edge},
  ],
  boo:[path('M23 21 L23 10 C23 -4 42 -4 42 10 L42 21 L37 18 L33 22 L28 18 Z','#fffaff'),...eyes,dot(37,16,2,'#ff9bce')],
  'luna-pet':[{...dot(32,12,10,gold),...edge},...eyes,gem(40,2,4,'#fff9bc')],
  feather: [
    path('M18 7 Q25 -10 43 -23 Q44 -10 39 -7 Q44 1 36 3 Q35 13 20 13 Z', '#f0fbff'),
    path('M22 9 Q29 -1 39 -7 Q33 5 22 9 Z', '#89caff'),
  ],
  ember: [
    path('M20 9 Q24 -18 43 -27 L41 -12 L44 -6 Q36 -9 35 3 Q28 0 25 13 Z', '#ea415b'),
    path('M24 3 Q30 -13 39 -19 L34 -6 Z', gold),
  ],
  luna: [
    path('M20 0 Q27 -24 42 -23 Q47 -10 34 -1 Q44 6 33 12 Q21 13 20 0 Z', '#9661ff'),
    path('M26 -4 Q31 -18 40 -19 Q40 -11 26 -4 Z', '#81f6ff'),
    dot(32, 5, 3, '#ffc2fe'),
  ],
  scarf: [
    path('M-21 12 L-31 24 L-21 23 L-18 28 L-9 16 Z', '#b42055'),
    path('M-25 6 Q0 17 25 6 L21 17 Q0 27 -21 17 Z', pink),
    path('M-17 10 L-13 11 L-16 19 L-20 18 Z', '#fff0ac'),
    dot(15, 14, 4, '#fff0ac'),
  ],
  knight: [
    path('M-25 5 L-12 11 L0 16 L12 11 L25 5 L21 19 L0 27 L-21 19 Z', gold),
    path('M-20 11 L0 20 L20 11 L15 18 L0 24 L-15 18 Z', '#ec8036'),
    gem(0, 17, 7, '#ff485e'),
  ],
  cloak: [
    path('M-24 5 Q0 21 24 5 L29 26 Q0 20 -29 26 Z', '#6543c0'),
    path('M-23 6 L0 15 L23 6 L17 16 L0 21 L-17 16 Z', '#c4abff'),
    gem(0, 17, 7, mint),
  ],
  blush: [-1,1].map((s): Shape => ({ k: 'ellipse', x: 18*s, y: 0, rx: 7, ry: 3.8, fill: '#ff818c', stroke: '#c03867', sw: 1 })),
  sunmark: [-1,1].flatMap(s => [gem(19*s, -1, 5, gold), dot(12*s, 1, 2, '#fff9bc')]),
  stars: [-1,1].flatMap(s => [dot(12*s, 0, 1.6, '#ffffff'), dot(23*s, -3, 1.6, gold), gem(18*s, 1, 4, '#9afaff')]),
  'royal-tyrant': [
    // Wing tips, cape and horns sit behind the round face.
    path('M23 10 Q19 4 16 10 L18 11 L18 14 L23 13 Z M37 10 Q41 4 44 10 L42 11 L42 14 L37 13 Z', '#992563'),
    path('M22 14 L19 21 Q30 25 41 21 L38 14 Z', '#ed1240'),
    path('M25 5 Q17 4 21 -2 Q21 1 26 1 Z M35 5 Q43 4 39 -2 Q39 1 34 1 Z', gold),
    path('M20 12 Q20 0 30 0 Q40 0 40 12 Q40 19 30 19 Q20 19 20 12 Z', '#322049'),
    path('M25 1 L24 -7 L29 -4 L33 -10 L35 -3 L40 -5 L36 3 Z', gold),
    { k: 'poly', p: [32, -5, 34, -2, 32, 0, 30, -2], fill: '#ed1240' },
    path('M30 17 L33 20 L30 23 L27 20 Z', gold),
    ...[26, 34].map(x => dot(x, 11, 1.35, '#fff6d8')),
    { k: 'path', d: 'M24 7 L28 9 M32 9 L36 7 M28.5 15 Q30 12 31.5 15', fill: null, stroke: '#fff6d8', sw: 1.4 },
  ],
  warrior3: [
    path('M22 0 L31 5 L43 0 L41 15 L32 23 L23 15 Z', '#ff7639'),
    path('M23 14 L32 17 L41 14 L32 22 Z', '#fff4ce'), ...eyes,
  ],
  architect3: [
    path('M22 0 H27 V5 H30 V0 H35 V5 H38 V0 H43 V16 Q32 27 22 16 Z', '#86cdff'),
    gem(32, 17, 3, gold), ...eyes,
  ],
  leap3: [
    path('M26 6 Q18 -10 26 -9 Q31 -9 32 5 Q36 -12 41 -8 Q45 -6 38 6 Q50 22 32 22 Q15 22 26 6 Z', '#ffbfea'),
    gem(32, 16, 2, '#fff'), ...eyes,
  ],
  jellypal: [
    path('M22 17 Q20 3 31 2 Q44 1 43 17 Q41 22 36 19 Q33 23 29 19 Q23 22 22 17 Z', mint),
    dot(29, 6, 2, '#ffffff'), ...eyes,
  ],
  chick: [
    path('M27 6 Q24 3 27 -3 L32 2 L35 -4 L38 5 Q48 17 36 21 Q18 23 23 10 Z', gold),
    ...eyes, gem(32.5, 16, 2.5, '#ff6e42'),
  ],
  wisp: [
    path('M23 16 Q19 7 31 3 Q38 2 38 -5 Q48 11 39 19 Q30 26 23 16 Z', '#ab91ff'),
    path('M26 16 Q24 10 33 7 Q42 11 38 17 Q32 22 26 16 Z', '#98fbff'), ...eyes,
  ],
};

export function accessoryArt(id?: string): Shape[] {
  return id && Object.hasOwn(art, id) ? art[id] : [];
}
