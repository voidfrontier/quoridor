import { Graphics, type Container } from 'pixi.js';
import { blossom, hatArt, mythicDance, type Shape } from '../../shared/cosmetics';
import { drawShapes, hexNum, shapesSvg } from './looks';
import { playback, type Sheet } from './sheet';
import type { Layer } from './rig';
import type { DanceTrack } from './dances';
import config from './bubbles.json';
import url from './bubbles.svg?url';

export const bubbles: Sheet = { ...config, url, slot: 'effect', socket: 'center' };
export const isFantasy = (id: string) => id === 'awakening' || id === 'supernova' || id === 'blossoms';

type Target = Record<Layer, Container> | SVGSVGElement;
// A single set of vector paths and transforms for the board, SVG and the local comparison.
function piece(target: Target, color: string, art: Shape[]) {
  if (target instanceof SVGSVGElement) {
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.innerHTML = shapesSvg(art, color);
    target.querySelector('[data-slot="effect"]')!.append(group);
    return {
      pose(x: number, y: number, r: number, opacity: number, scale = 1, pivot = 0) {
        group.setAttribute(
          'transform',
          `translate(${x} ${y}) rotate(${(r * 180) / Math.PI}) scale(${scale}) translate(0 ${pivot})`,
        );
        group.setAttribute('opacity', String(opacity));
      },
      destroy: () => group.remove(),
    };
  }
  const g = target.effect.addChild(new Graphics());
  drawShapes(g, art, hexNum(color));
  return {
    pose(x: number, y: number, r: number, opacity: number, scale = 1, pivot = 0) {
      g.position.set(x, y);
      g.rotation = r;
      g.alpha = opacity;
      g.scale.set(scale);
      g.pivot.y = -pivot;
    },
    destroy: () => g.destroy(),
  };
}
const spark = (fill: string): Shape => ({
  k: 'poly',
  p: [0, -12, 3, -3, 9, 0, 3, 3, 0, 12, -3, 3, -9, 0, -3, -3],
  fill,
});
export function danceArt(id: string, target: Target, color: string, preview = false, skin?: string) {
  const floating = id === 'levitate';
  const colors =
    skin === 'gojo'
      ? ['#48bcff', '#a16aff']
      : skin === 'sukuna'
        ? ['#ff344d', '#571535']
        : [color, floating ? '#76dcff' : '#ff3255'];
  const signature = Array.from({ length: floating ? 6 : id === 'crosscut' ? 3 : 0 }, (_, i) => {
    const fill = colors[i % 2];
    return piece(
      target,
      color,
      floating
        ? [
            { k: 'circle', x: 0, y: 0, r: 7, fill, alpha: 0.35 },
            { k: 'circle', x: 0, y: 0, r: 4, fill, stroke: '#ffffff', sw: 1.3 },
          ]
        : [
            { k: 'path', d: 'M-54 0 Q-7 -9 54 -2 Q6 0 -54 0 Z', fill, stroke: fill, sw: 1 },
            { k: 'path', d: 'M-39 -1 Q-10 -6 38 -3', fill: null, stroke: '#ffffff', sw: 1 },
          ],
    );
  });
  const sheet = id === 'meltdown' ? playback(bubbles, target) : undefined;
  const dragon = id === 'awakening',
    flowers = id === 'blossoms';
  const pieces = Array.from({ length: dragon ? 1 : isFantasy(id) ? 10 : 0 }, (_, i) =>
    piece(
      target,
      color,
      dragon ? hatArt('dragon', 2) : flowers ? blossom(0, 0, 4) : [spark(i % 2 ? '#ffdd66' : '#7defff')],
    ),
  );
  const flame = dragon
    ? piece(target, color, [
        { k: 'poly', p: [0, 0, 14, -7, 12, -3, 31, -6, 20, 1, 26, 5, 10, 4], fill: '#ff632d' },
        { k: 'poly', p: [0, 0, 18, -2, 10, 2], fill: '#ffdd46' },
      ])
    : undefined;
  // On the board these bursts use the native particle pool. Previews must be seekable.
  const theme = preview ? mythicDance(id) : undefined;
  const halo = theme
    ? piece(target, color, [
        {
          k: 'ellipse',
          x: 0,
          y: 24,
          rx: 34,
          ry: 8,
          fill: null,
          stroke: '#' + theme.colors[0].toString(16).padStart(6, '0'),
          sw: 2,
          alpha: 0.7,
        },
      ])
    : undefined;
  const palette = ['#ff5a5f', '#ffc93c', '#59d86b', '#3ec1ff', '#8f63ff', '#ff6fcf'];
  const accents = Array.from(
    { length: !preview ? 0 : (theme?.points ?? (['disco', 'rocket', 'tornado'].includes(id) ? 6 : 0)) },
    (_, i) => {
      const fill = theme
        ? '#' + theme.colors[i % 2].toString(16).padStart(6, '0')
        : id === 'rocket'
          ? i % 2
            ? '#ff7b29'
            : '#ffd23f'
          : id === 'tornado'
            ? i % 2
              ? color
              : '#ffffff'
            : palette[i];
      return piece(
        target,
        color,
        theme?.shape === 'rect'
          ? [{ k: 'rect', x: -7, y: -5, w: 14, h: 10, fill }]
          : theme?.shape === 'circle' || id === 'tornado' || id === 'rocket'
            ? [{ k: 'circle', x: 0, y: 0, r: 8, fill }]
            : [spark(fill)],
      );
    },
  );
  return {
    render(track: DanceTrack, time = 0) {
      sheet?.seek(track.bubbles);
      halo?.pose(0, 0, 0, 0.8);
      const progress = track.progress;
      signature.forEach((part, i) => {
        if (floating) {
          const a = progress * Math.PI * 4 + (i * Math.PI) / 3;
          const radius = 42 + 6 * Math.sin(progress * Math.PI * 6);
          part.pose(
            Math.cos(a) * radius,
            Math.sin(a) * radius - 9,
            0,
            Math.min(1, progress * 6, (1 - progress) * 6),
            0.85 + 0.2 * Math.sin(a),
          );
        } else {
          const u = (progress * 2.12 - 0.32 - i * 0.4) / 0.46;
          part.pose(
            0,
            -12 + 12 * Math.max(0, Math.min(1, u)),
            [-0.62, 0.62, -0.2][i],
            u < 0 || u > 1 ? 0 : Math.sin(u * Math.PI),
            Math.min(1, Math.max(0, u * 4)),
          );
        }
      });
      pieces.forEach((part, i) => {
        const a = progress * Math.PI * 4 + (i * Math.PI * 2) / pieces.length;
        const radius = dragon ? 46 : flowers ? 47 : 39 + progress * 35;
        const x = Math.cos(a) * radius,
          y = Math.sin(a) * radius * (dragon ? 0.58 : 1) - 7;
        part.pose(x, y, dragon ? 0 : a, track.alpha, dragon ? 0.58 : 1, dragon ? 48 : 0);
        flame?.pose(x + 8, y, 0, progress > 0.91 ? track.alpha : 0);
      });
      accents.forEach((part, i) => {
        const a = (i * Math.PI * 2) / accents.length + time * 3;
        if (id === 'rocket') {
          const u = (time * 3 + i / 6) % 1;
          part.pose(Math.sin(i * 4) * 8, 25 + u * 32, 0, time > 0.35 && time < 1.15 ? 1 - u : 0, 0.75);
        } else if (id === 'tornado') {
          part.pose(Math.cos(a + time * 6) * 46, Math.sin(a + time * 6) * 10, 0, time < 1.8 ? 0.88 : 0, 0.45);
        } else {
          const u = theme ? ((time % 0.76) - 0.42) / 0.34 : (time % 0.27) / 0.27;
          const radius = 30 + Math.max(0, u) * 24;
          part.pose(Math.cos(a) * radius, Math.sin(a) * radius - 9, a, u < 0 ? 0 : 1 - u, 0.55);
        }
      });
    },
    destroy() {
      sheet?.destroy();
      signature.forEach((p) => p.destroy());
      pieces.forEach((p) => p.destroy());
      flame?.destroy();
      halo?.destroy();
      accents.forEach((p) => p.destroy());
    },
  };
}
