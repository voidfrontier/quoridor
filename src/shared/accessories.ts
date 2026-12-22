import type { CosmeticItem, Shape } from './cosmetics';

export const slots = ['outfit', 'wings', 'face', 'pet'] as const;
export type Slot = typeof slots[number];
export type Accessories = Partial<Record<Slot, string>>;

export const accessories: CosmeticItem[] = [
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
];

export function cleanAccessories(raw: Record<string, unknown>, level = Infinity): Accessories {
  const result: Accessories = {};
  for (const key of slots) {
    const item = accessories.find(i => i.kind === key && i.id === raw[key] && i.level <= level);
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
