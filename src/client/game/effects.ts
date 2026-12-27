import { loveBubbles, ribbonBack, ribbonFront, bubblegum, heartBurst, candyTrail } from '../../shared/kawaii';
import { geto, portraitFor } from './sorcerers';
import type { Cosmetics, Shape, FxSlot } from '../../shared/cosmetics';
import type { Layer } from './rig';

export type Motion = 'spectrum' | 'pulse' | 'spin' | 'rise' | 'flicker' | 'drift' | 'still';
export interface Accent {
  layer: Layer;
  aura?: boolean;
  motion: Motion;
  shapes: Shape[];
}
export const rainbow = ['#ff5588', '#ff9d35', '#ffdf50', '#54f7af', '#55dfff', '#ac86ff'];
const white = '#ffffff',
  ice = '#73faff',
  gold = '#ffdc50';
const dot = (x: number, y: number, r: number, fill: string, alpha = 1): Shape => ({
  k: 'circle',
  x,
  y,
  r,
  fill,
  alpha,
});
const oval = (x: number, y: number, rx: number, ry: number, stroke: string, sw = 2, alpha = 1): Shape => ({
  k: 'ellipse',
  x,
  y,
  rx,
  ry,
  stroke,
  sw,
  alpha,
  fill: null,
});
const poly = (p: number[], fill: string, alpha = 1): Shape => ({ k: 'poly', p, fill, alpha });
function star(x: number, y: number, r: number, fill = white): Shape {
  return poly(
    Array.from({ length: 10 }, (_, i) => {
      const a = (i * Math.PI) / 5 - Math.PI / 2,
        d = i % 2 ? r * 0.46 : r;
      return [x + Math.cos(a) * d, y + Math.sin(a) * d];
    }).flat(),
    fill,
  );
}
const strip = (x: number, y: number, w: number, fill: string): Shape => ({
  k: 'rect',
  x,
  y,
  w,
  h: 3,
  r: 1,
  fill,
  alpha: 0.78,
});
export const magmaLight = Array.from({ length: 7 }, (_, i) => dot(-60 + i * 20, 1, 4, '#fff2a3', 0.75));

export function accents(c: Partial<Cosmetics>, preview?: FxSlot) {
  const parts: Accent[] = [];
  const add = (layer: Layer, motion: Motion, ...shapes: Shape[]) => parts.push({ layer, motion, shapes });
  const character = portraitFor(c.skin);
  if (!character && c.face === 'yuta-eyes') add('cheeks', 'still', { k: 'ellipse', x: 0, y: -7, rx: 24, ry: 24, fill: '#ffdfc8' });
  if (character) add('cheeks', 'still', ...character.portrait);
  if (c.skin === 'geto') {
    add('wings', 'still', ...geto.locks);
    const orb = (x: number, y: number) => [
      dot(x, y, 6, '#1a112c'),
      dot(x, y, 4.8, '#49206d'),
      dot(x + 0.8, y + 1, 3.6, '#301344'),
      dot(x - 1.8, y - 2, 1.5, '#e4baff'),
      dot(x + 2, y + 2, 0.8, '#bb7feb'),
    ];
    add('backEffect', 'spin', ...orb(-34, -16), ...orb(34, -16), ...orb(0, 31));
  }
  if (c.hat === 'prism-tiara') {
    add('head', 'pulse', star(-24, -52, 6), star(24, -52, 6));
    add('head', 'spectrum', star(0, -64, 7));
  }
  if (c.skin === 'bubblegum') add('skin', 'still', ...bubblegum);
  if (c.aura === 'love') add('backEffect', 'rise', ...loveBubbles);
  if (c.aura === 'ribbon') {
    add('backEffect', 'pulse', ribbonBack);
    parts.push({ layer: 'effect', motion: 'pulse', shapes: ribbonFront, aura: true });
  }
  if (c.skin === 'galaxy-skin') {
    add('skin', 'still', dot(0, -5, 24, '#421984', 0.44), oval(0, -4, 24, 23, '#ddaaff', 1, 0.65));
    add('pattern', 'pulse', star(-20, -7, 4), star(14, 10, 4, ice), star(5, -27, 3), dot(-10, 12, 2, white));
  }
  if (c.skin === 'lava')
    add(
      'pattern',
      'pulse',
      poly([-23, 1, -12, 8, -9, 3, 0, 17, -11, 10, -13, 13], gold),
      poly([25, -12, 21, 3, 11, 10, 17, 1, 15, -2], '#ff782b'),
      dot(8, 12, 3, gold),
    );
  if (c.skin === 'holo')
    add('pattern', 'drift', ...rainbow.map((color, i) => strip(-18, -22 + i * 7, 36, color)));
  if (c.aura === 'cosmic' || c.aura === 'volt') {
    const color = c.aura === 'volt' ? ice : '#c68eff';
    add('backEffect', 'pulse', oval(0, -3, 33, 33, color, 10, 0.28), oval(0, -3, 34, 34, color, 3));
    if (c.aura === 'cosmic')
      add('backEffect', 'spin', star(34, 0, 6, gold), star(-34, 0, 5), star(0, 34, 4, ice));
    else
      add(
        'backEffect',
        'flicker',
        ...[-1, 1].map((d) =>
          poly([34 * d, -24, 27 * d, 1, 34 * d, -2, 30 * d, 19, 37 * d, -9, 35 * d, -5, 36 * d, -24], white),
        ),
      );
  }
  if (c.aura === 'orbit-blue') {
    add(
      'backEffect',
      'spin',
      oval(0, -2, 39, 24, '#448aff', 3),
      dot(-39, -2, 5, ice),
      dot(39, -2, 5, '#ae72ff'),
    );
    add('backEffect', 'pulse', oval(0, -4, 34, 35, ice, 5, 0.45));
  }
  if (c.aura === 'rift-red') {
    add('backEffect', 'pulse', oval(0, -4, 33, 34, '#a31745', 6, 0.6));
    add(
      'backEffect',
      'flicker',
      ...[-1, 1].map((d) =>
        poly([d * 41, -34, d * 26, -9, d * 36, -14, d * 25, 23, d * 42, -21, d * 33, -16], '#ff3245'),
      ),
    );
  }
  if (c.aura === 'flame') {
    add('backEffect', 'rise', dot(-25, -28, 6, '#776787', 0.48), dot(21, -33, 5, '#776787', 0.4));
    add(
      'backEffect',
      'pulse',
      ...[-1, 1].map((d) =>
        poly([18 * d, 22, 36 * d, 7, 31 * d, -13, 28 * d, -5, 23 * d, -39, 12 * d, 8], '#ff722e'),
      ),
      oval(0, -2, 30, 31, gold, 4),
    );
  }
  if (c.aura === 'glitch')
    add('backEffect', 'flicker', ...rainbow.map((v, i) => strip(i % 2 ? -38 : 18, -24 + i * 8, 21, v)));
  if (preview === 'trail' && (c.trail === 'paws' || c.trail === 'cotton'))
    add('backEffect', 'rise', ...candyTrail(c.trail === 'paws'));
  else if (preview === 'trail' && c.trail)
    add(
      'backEffect',
      'rise',
      ...rainbow.map((v, i) =>
        c.trail === 'echo'
          ? dot(-27 - i * 2, 21 - i * 4, 7, 'seat', 0.3)
          : star(-29 + i * 11, 28 - (i % 2) * 5, 4, c.trail === 'dust' ? gold : v),
      ),
    );
  if (preview === 'spawn' && c.spawn)
    add(
      'effect',
      'pulse',
      ...(c.spawn === 'portal'
        ? [oval(0, 23, 37, 9, ice, 4), oval(0, 23, 31, 6, '#9956ff')]
        : rainbow.map((v, i) => strip(-20 + i * 6, 21 - i * 8, 16, v))),
    );
  if (preview === 'victory' && c.victory === 'hearts') add('effect', 'pulse', ...heartBurst);
  else if (preview === 'victory' && c.victory)
    add(
      'effect',
      'spin',
      ...Array.from({ length: 12 }, (_, i) =>
        star(
          37 * Math.cos((i * Math.PI) / 6),
          37 * Math.sin((i * Math.PI) / 6),
          5,
          c.victory === 'nova' ? gold : rainbow[i % 6],
        ),
      ),
    );
  return parts;
}
