import type { Shape } from '../../shared/cosmetics';

export const layers = [
  'backEffect',
  'wings',
  'base',
  'skin',
  'pattern',
  'shine',
  'cheeks',
  'face',
  'outfit',
  'faceAccessory',
  'head',
  'orbit',
  'pet',
  'props',
  'effect',
] as const;
export type Layer = (typeof layers)[number];
export const sockets = {
  center: [0, 0],
  crown: [0, -34],
  gaze: [0, -12],
  companion: [30, 12],
  ground: [0, 26],
} as const;

export function jellyArt(color: string, shade: string): Partial<Record<Layer, Shape[]>> {
  return {
    base: [
      { k: 'rect', x: -28, y: -30, w: 56, h: 56, r: 26, fill: shade },
      { k: 'rect', x: -28, y: -34, w: 56, h: 54, r: 26, fill: color },
    ],
    shine: [{ k: 'ellipse', x: -12, y: -22, rx: 9, ry: 6, fill: '#ffffff', alpha: 0.45 }],
    cheeks: [-17, 17].map((x) => ({ k: 'circle', x, y: -2, r: 5, fill: '#ffffff', alpha: 0.25 })),
  };
}
