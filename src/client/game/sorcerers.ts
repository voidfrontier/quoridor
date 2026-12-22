import type { Shape } from '../../shared/cosmetics';

const ink = '#211c32';
const path = (d: string, fill: string, sw = 0): Shape => ({
  k: 'path',
  d,
  fill,
  ...(sw ? { stroke: ink, sw } : {}),
});
const line = (d: string, sw = 1.5): Shape => ({ k: 'path', d, fill: null, stroke: ink, sw });
const face: Shape = { k: 'ellipse', x: 0, y: -8, rx: 24, ry: 24, fill: '#ffe2cd' };

export const gojo = {
  portrait: [
    face,
    path(
      'M-24 -7 Q-31 -10 -34 -19 L-28 -19 Q-36 -23 -37 -32 L-28 -29 Q-34 -37 -30 -46 L-22 -39 Q-23 -50 -14 -57 L-12 -45 Q-6 -58 9 -56 L4 -48 Q15 -54 26 -51 L20 -43 Q28 -44 33 -47 L30 -35 Q34 -32 39 -34 Q38 -26 30 -22 L36 -21 Q32 -16 27 -16 L30 -10 L22 -13 Q0 -30 -24 -7 Z',
      '#fcfbff',
      2.3,
    ),
    path(
      'M-32 -22 L-24 -22 L-29 -32 Q-23 -27 -16 -27 L-17 -40 Q-12 -25 -5 -27 Q3 -28 14 -40 L8 -28 Q18 -34 28 -30 L21 -26 L32 -27 L25 -21 L31 -19 L21 -16 L-24 -14 Z',
      '#d6d2ec',
    ),
    path('M-23 9 Q-8 16 23 8 L19 18 Q0 25 -19 18 Z', '#35264d', 2),
    path('M-16 13 L14 12 L6 19 L1 17 Z', '#785d95'),
  ],
  eyes: [
    path(
      'M-25 -20 Q-9 -27 11 -24 Q23 -22 26 -12 L24 -4 Q17 -5 10 -3 Q6 -2 0 -6 Q-7 -3 -19 -3 L-25 -5 Z',
      '#242435',
      2,
    ),
    path('M-22 -18 Q-18 -21 -10 -21 L-12 -7 L-22 -6 Z', '#373745'),
    path('M-4 -20 Q6 -25 15 -18 Q5 -20 0 -17 Z', '#686879'),
    path('M17 -15 Q23 -15 22 -10 Z', '#807e91'),
  ],
  smile: [
    path('M-10 0 Q-1 -2 10 1 Q0 21 -10 0 Z', '#ed8d9e', 1.6),
    path('M-5 6 Q0 3 5 6 Q0 12 -5 6 Z', '#ffb8bc'),
  ],
};
export const sukuna = {
  portrait: [
    face,
    path(
      'M-24 -6 L-28 -14 L-34 -16 L-29 -20 L-36 -24 L-29 -26 L-35 -34 L-26 -32 L-30 -43 L-20 -37 L-21 -48 L-12 -42 L-10 -52 L-4 -43 L2 -54 L5 -44 L13 -51 L12 -41 L23 -47 L20 -37 L30 -41 L26 -32 L35 -34 L30 -26 L36 -23 L29 -20 L34 -16 L28 -14 L24 -6 L19 -22 Q12 -30 0 -28 Q-14 -30 -20 -20 Z',
      '#ef988f',
      2.2,
    ),
    path(
      'M-31 -23 L-23 -22 L-27 -31 L-17 -25 L-18 -38 L-10 -28 L-8 -39 L-3 -29 L2 -42 L4 -29 L14 -39 L12 -27 L23 -33 L19 -24 L29 -27 L25 -21 L31 -19 L23 -16 Q19 -27 9 -28 L-10 -28 Q-20 -26 -24 -15 Z',
      '#b95f65',
    ),
    path('M-26 -18 L-19 -22 L-24 -6 Z M26 -18 L19 -22 L24 -6 Z', ink),
    path(
      'M-6 -17 L-4 -26 L-2 -21 L0 -19 L2 -21 L4 -26 L6 -17 L2 -19 L0 -14 L-2 -19 Z M-1 -24 L0 -27 L1 -24 L0 -22 Z',
      ink,
    ),
    path('M-22 -9 L-14 -3 L-22 -5 L-18 -2 L-14 2 L-22 -2 Z M22 -9 L14 -3 L22 -5 L18 -2 L14 2 L22 -2 Z', ink),
    line('M-20 1 L-12 9 L-6 11 L-4 15 M20 1 L12 9 L6 11 L4 15', 2),
    path('M-2 10 L0 12 L2 10 L1 16 L-1 16 Z', ink),
  ],
  eyes: [
    path('M-18 -14 L-4 -10 Q-14 -4 -18 -14 Z M18 -14 L4 -10 Q14 -4 18 -14 Z', '#ffffff', 1.4),
    ...[-11, 11].map((x): Shape => ({
      k: 'circle',
      x,
      y: -11,
      r: 2.35,
      fill: '#dc2449',
      stroke: ink,
      sw: 1,
    })),
    path('M-20 -19 Q-9 -18 -3 -12 Z M20 -19 Q9 -18 3 -12 Z', ink),
    line('M-16 -6 L-9 -5 M16 -6 L9 -5', 1.6),
  ],
  smile: [path('M-12 1 Q-2 4 12 -1 Q3 15 -12 1 Z', '#ffffff', 1.8), line('M-6 4 L7 3', 0.8)],
};
export const portraitFor = (skin?: string) =>
  skin === 'gojo' ? gojo : skin === 'sukuna' ? sukuna : undefined;
