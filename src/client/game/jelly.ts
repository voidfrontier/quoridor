import type { Shape } from '../../shared/cosmetics';
import type { Layer } from './rig';

export type Expression = 'normal' | 'shock' | 'wink' | 'happy';
export interface JellyPose {
  squash: number;
  bend: number;
  twist: number;
  wave: number;
  melt: number;
  hatLift: number;
  expression: Expression;
}
export const rest: JellyPose = {
  squash: 0,
  bend: 0,
  twist: 0,
  wave: 0,
  melt: 0,
  hatLift: 0,
  expression: 'normal',
};
export const motionNames = [
  'hop',
  'jump',
  'wobble',
  'bend',
  'twist',
  'melt',
  'wink',
  'shock',
  'happy',
] as const;
export type Motion = (typeof motionNames)[number];
const clamp = (v: number) => Math.min(1, Math.max(0, v));
function smooth(v: number) {
  const x = clamp(v);
  return x * x * (3 - 2 * x);
}
const pulse = (v: number) => Math.sin(Math.PI * clamp(v)) ** 2;

// Durations in seconds match the board's anticipation, travel and landing tweens.
export const travelTime = (jump: boolean) => (jump ? 0.48 : 0.34);
export const moveTime = (jump: boolean) => 0.07 + travelTime(jump) + 0.06 + 0.35;
export function movement(seconds: number, jump: boolean, direction = 1): JellyPose {
  if (seconds <= 0 || seconds >= moveTime(jump)) return rest;
  const air = (seconds - 0.07) / travelTime(jump);
  const land = seconds - 0.07 - travelTime(jump);
  const bounce = clamp((land - 0.06) / 0.35);
  const spring = Math.cos(bounce * 3.5 * Math.PI) * (1 - bounce) ** 2;
  const squash =
    air < 0
      ? 0.21 * smooth(seconds / 0.07)
      : land < 0
        ? 0.21 - 0.36 * smooth(air * 2)
        : land < 0.06
          ? -0.15 + 0.38 * smooth(land / 0.06)
          : 0.23 * spring;
  const lean = direction * (jump ? 1.15 : 1);
  return {
    ...rest,
    squash,
    bend: lean * (-5 * pulse(air) + 3.5 * Math.sin(4 * Math.PI * bounce) * (1 - bounce) ** 2),
    twist: jump ? 2.5 * Math.sin(2 * Math.PI * clamp(air)) : 0,
    wave: 0.08 * Math.sin(5 * Math.PI * bounce) * (1 - bounce) ** 2,
    hatLift: 5 * pulse(air) + 7 * pulse((land + 0.04) / 0.21) + 2 * pulse((land - 0.17) / 0.13),
    expression: jump && air > 0.18 && air < 0.78 ? 'shock' : land > 0.05 && land < 0.28 ? 'happy' : 'normal',
  };
}

// Independent motion samples for the review controls, also used by short reactions.
export function sampleMotion(name: Motion, progress: number): JellyPose {
  if (progress <= 0 || progress >= 1) return rest;
  const t = progress;
  const p = { ...rest };
  const envelope = pulse(t);
  switch (name) {
    case 'hop':
    case 'jump':
      return movement(t * moveTime(name === 'jump'), name === 'jump');
    case 'wobble':
      p.wave = 0.18 * Math.sin(6 * Math.PI * t) * Math.sin(Math.PI * t);
      p.squash = 0.15 * Math.sin(4 * Math.PI * t) * Math.sin(Math.PI * t);
      p.hatLift = 5 * pulse(t * 2);
      break;
    case 'bend':
      p.bend = 14 * Math.sin(2 * Math.PI * t) * Math.sin(Math.PI * t);
      break;
    case 'twist':
      p.twist = 7 * Math.sin(3 * Math.PI * t) * Math.sin(Math.PI * t);
      break;
    case 'melt':
      p.melt = smooth(t / 0.38) * (1 - smooth((t - 0.58) / 0.22));
      p.squash = -0.13 * pulse((t - 0.74) / 0.13) + 0.08 * pulse((t - 0.87) / 0.13);
      p.hatLift = 12 * pulse((t - 0.72) / 0.23);
      p.expression = t < 0.1 ? 'normal' : t < 0.6 ? 'shock' : t > 0.82 ? 'happy' : 'normal';
      break;
    case 'wink':
    case 'shock':
    case 'happy':
      if (t > 0.14 && t < 0.8) p.expression = name;
      p.squash = (name === 'shock' ? -0.12 : 0.08) * envelope;
      p.bend = name === 'wink' ? 5 * envelope : 0;
      p.hatLift = name === 'shock' ? 9 * envelope : 0;
      break;
  }
  return p;
}

// A horizontal cross-section of the jelly. Anchor the bottom at y=26 so
// compression doesn't make the pawn hover or sink into the board.
function section(p: JellyPose, y: number) {
  const h = clamp((26 - y) / 60);
  const sy = (1 - p.squash) * (1 - 0.82 * p.melt);
  const sx = 1 + 0.8 * p.squash + 0.42 * p.melt + p.wave * Math.sin(2 * Math.PI * h);
  const x = p.bend * h * h + p.twist * Math.sin(2 * Math.PI * h);
  return { x, y: 26 * (1 - sy), sx, sy };
}
export function outline(base: Shape[], p: JellyPose): Shape[] {
  if (!(p.squash || p.bend || p.twist || p.wave || p.melt)) return base;
  return base.map((s) => {
    if (s.k !== 'rect') return s;
    const points: number[] = [];
    const radius = s.r ?? 0;
    for (let corner = 0; corner < 4; corner++) {
      const cx = s.x + (corner === 0 || corner === 3 ? s.w - radius : radius);
      const cy = s.y + (corner < 2 ? s.h - radius : radius);
      for (let i = 0; i <= 12; i++) {
        const angle = ((corner + i / 12) * Math.PI) / 2;
        const x = cx + radius * Math.cos(angle),
          y = cy + radius * Math.sin(angle);
        const row = section(p, y);
        points.push(row.x + x * row.sx, row.y + y * row.sy);
      }
    }
    return { k: 'poly', p: points, fill: s.fill };
  });
}

export function attachments(p: JellyPose, hat: string) {
  const face = section(p, -10);
  const fitted = hat === 'shades' || hat === 'headphones';
  const top = section(p, -32);
  // Rigid hats sit at the crown. Orbiting decorations share the same offset.
  const head = fitted ? face : { x: top.x, y: 58 * (1 - top.sy) - p.hatLift, sx: 1, sy: 1 };
  const torso = section(p, 0);
  const result: Partial<Record<Layer, ReturnType<typeof section>>> = {
    face,
    faceAccessory: face,
    cheeks: face,
    head,
    orbit: head,
    outfit: section(p, 12),
    shine: section(p, -22),
    skin: torso,
    pattern: torso,
    wings: { ...torso, x: 0, sx: 1 },
    pet: { x: 0, y: -p.hatLift * 0.35, sx: 1, sy: 1 },
  };
  return result;
}

export function shadowScale(height: number, p: JellyPose) {
  return (1 - Math.min(0.55, Math.max(0, height) / 180)) * (1 + 0.28 * p.melt + 0.35 * p.squash);
}

export function expressionArt(expression: Expression): Shape[] {
  if (expression === 'normal') return [];
  const ink = '#1d1240';
  const shapes: Shape[] = [];
  for (const x of [-10, 10]) {
    if (expression === 'wink' && x === 10)
      shapes.push({ k: 'path', d: 'M3 -10 Q10 -18 17 -10', fill: null, stroke: ink, sw: 3 });
    else
      shapes.push(
        { k: 'ellipse', x, y: -12, rx: 8, ry: 9, fill: '#ffffff' },
        { k: 'circle', x, y: -11, r: expression === 'shock' ? 2.4 : 4.2, fill: ink },
      );
  }
  if (expression === 'shock') shapes.push({ k: 'ellipse', x: 0, y: 3, rx: 4, ry: 5, fill: ink });
  else
    shapes.push(
      { k: 'path', d: 'M-9 0 Q0 16 9 0 Z', fill: ink },
      { k: 'ellipse', x: 0, y: 6, rx: 4, ry: 2, fill: '#ff7a9c' },
    );
  return shapes;
}
