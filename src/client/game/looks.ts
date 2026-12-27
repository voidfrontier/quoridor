import { portraitFor } from './sorcerers';
// Draws cosmetic art (src/shared/cosmetics.ts) on the PixiJS board and as inline SVG
// for menus, so both always match.

import { jellyArt, layers, type Layer } from './rig';
import './effects.css';
import { accents, magmaLight } from './effects';
import type { Effects, FxSlot } from '../../shared/cosmetics';
import { evolution } from '../../shared/evolution';
import { accessoryArt, hasAccessories, type Accessories } from '../../shared/accessories';
import { type Graphics, GraphicsPath } from 'pixi.js';
import { ORBIT, type Paint, type Shape, WALL_LEN, WALL_TH, hatArt, wallArt } from '../../shared/cosmetics';

export const hexNum = (c: string) => parseInt(c.slice(1), 16);
const toHex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

export function darken(c: number, f: number) {
  const r = ((c >> 16) & 255) * f, g = ((c >> 8) & 255) * f, b = (c & 255) * f;
  return ((r & 255) << 16) | ((g & 255) << 8) | (b & 255);
}

function paint(p: Paint, seat: number): number {
  if (p === 'seat') return seat;
  if (p === 'dark') return darken(seat, 0.6);
  return hexNum(p);
}

/** Draw shapes into a Graphics, `seat` being the wearer's colour as a number. */
export function drawShapes(g: Graphics, shapes: Shape[], seat: number) {
  for (const s of shapes) {
    switch (s.k) {
      case 'circle': g.circle(s.x, s.y, s.r); break;
      case 'ellipse': g.ellipse(s.x, s.y, s.rx, s.ry); break;
      case 'rect': if (s.r) g.roundRect(s.x, s.y, s.w, s.h, s.r); else g.rect(s.x, s.y, s.w, s.h); break;
      case 'poly': g.poly(s.p); break;
      case 'path': g.path(new GraphicsPath(s.d)); break;
    }
    const alpha = s.alpha ?? 1;
    if (s.fill !== null) g.fill({ color: paint(s.fill ?? 'seat', seat), alpha });
    if (s.stroke) g.stroke({ width: s.sw ?? 2, color: paint(s.stroke, seat), alpha, join: 'round', cap: 'round' });
  }
}

function svgShape(s: Shape, seat: number): string {
  const fill = s.fill === null ? 'none' : toHex(paint(s.fill ?? 'seat', seat));
  const stroke = s.stroke ? ` stroke="${toHex(paint(s.stroke, seat))}" stroke-width="${s.sw ?? 2}" stroke-linejoin="round" stroke-linecap="round"` : '';
  const a = `fill="${fill}"${stroke}${s.alpha !== undefined && s.alpha !== 1 ? ` opacity="${s.alpha}"` : ''}`;
  switch (s.k) {
    case 'circle': return `<circle cx="${s.x}" cy="${s.y}" r="${s.r}" ${a}/>`;
    case 'ellipse': return `<ellipse cx="${s.x}" cy="${s.y}" rx="${s.rx}" ry="${s.ry}" ${a}/>`;
    case 'rect': return `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="${s.r ?? 0}" ${a}/>`;
    case 'poly': return `<polygon points="${s.p.join(' ')}" ${a}/>`;
    case 'path': return `<path d="${s.d}" ${a}/>`;
  }
}

export function shapesSvg(shapes: Shape[], color: string): string {
  const seat = hexNum(color);
  return shapes.map((s) => svgShape(s, seat)).join('');
}

export function bodyArt(color: string) {
  return jellyArt(color, toHex(darken(hexNum(color), 0.72)));
}

function faceSvg() {
  return `<ellipse cx="-10" cy="-12" rx="8" ry="9" fill="#fff"/><ellipse cx="10" cy="-12" rx="8" ry="9" fill="#fff"/>
    <circle cx="-10" cy="-11" r="4.2" fill="#1d1240"/><circle cx="10" cy="-11" r="4.2" fill="#1d1240"/>
    <path d="M6.3 3.6 A7 7 0 0 1 -6.3 3.6" fill="none" stroke="#1d1240" stroke-width="3" stroke-linecap="round"/>`;
}

/**
 * A pawn wearing a hat, as inline SVG. `tight` crops to the head for small avatars
 * (tall hats poke out of the box, which is fine with overflow: visible).
 */
export function pawnSvg(color: string, hat: string | undefined, opts: { wear?: Accessories & Effects; preview?: FxSlot; tight?: boolean; form?: number; reacting?: boolean; cls?: string } = {}): string {
  const wear = opts.wear;
  const character = portraitFor(wear?.skin);
  const vb = opts.tight ? (hasAccessories(wear) || wear?.aura || opts.preview ? '-46 -48 92 82' : '-34 -40 68 68') : '-46 -92 92 124';
  const wings = shapesSvg(accessoryArt(wear?.wings), color);
  const art = bodyArt(color);
  const hatClass = hat === 'dragon' ? 'dragon-idle' : evolution(hat)?.forms ? `evolving ${hat}` : '';
  const content: Partial<Record<Layer, string>> = {
    wings: wear?.wings === 'yuta-katana' || wear?.wings === 'teddy' ? wings : wings ? `<g class="wd-wings">${wings}<g transform="scale(-1 1)">${wings}</g></g>` : '',
    face: wear?.face === 'yuta-eyes' ? '' : character ? shapesSvg([...character.eyes, ...character.smile], color) : faceSvg(),
    outfit: shapesSvg(accessoryArt(wear?.outfit), color),
    faceAccessory: shapesSvg(accessoryArt(wear?.face), color),
    head: `<g class="${hatClass}">${shapesSvg(hatArt(hat, opts.form, opts.reacting), color)}</g>`,
    orbit: hat === 'universe' ? `<g transform="translate(0 -45)"><g class="tiny-moon">${shapesSvg(ORBIT, color)}</g></g>` : '',
    pet: wear?.pet ? `<g class="wd-pet">${shapesSvg(accessoryArt(wear.pet), color)}</g>` : '',
  };
  for (const part of accents({...wear,hat},opts.preview)) {
    content[part.layer] = (content[part.layer] ?? shapesSvg(art[part.layer] ?? [],color)) +
      '<g class="jfx-'+part.motion+'">'+shapesSvg(part.shapes,color)+'</g>';
  }
  const groups = layers.map(key =>
    `<g data-slot="${key}">${content[key] ?? shapesSvg(art[key] ?? [], color)}</g>`
  ).join('');
  return `<svg data-skin="${wear?.skin?.replace(/[^a-z0-9-]/g,'') ?? ''}" ${wear?.skin === 'gojo' && wear.face !== 'yuta-eyes' ? 'data-blindfold' : ''} ${wear?.face === 'yuta-eyes' || wear?.face === 'pixel-eyes' || wear?.face === 'star-eyes' ? 'data-custom-eyes' : ''} data-tint="${color}" data-hat="${hat?.replace(/[^a-z0-9-]/gi,'')??'classic'}" class="pawn-svg ${opts.cls ?? ''}" viewBox="${vb}" overflow="visible" aria-hidden="true">
    <ellipse cx="0" cy="24" rx="26" ry="7" fill="#000" opacity=".18"/>
    <g data-body="">${groups}</g></svg>`;
}

/** A horizontal wall in a given style, as inline SVG. */
export function wallSvg(color: string, style: string | undefined, cls = ''): string {
  const c = hexNum(color);
  const hl = WALL_LEN / 2, ht = WALL_TH / 2;
  return `<svg class="wall-svg ${style === 'magma' ? 'magma-scale' : style === 'galaxy' ? 'galaxy-rift' : style === 'sakura' ? 'sakura-wood' : ''} ${cls}" viewBox="${-hl - 8} ${-ht - 8} ${WALL_LEN + 16} ${WALL_TH + 20}" aria-hidden="true">
    <rect x="${-hl}" y="${-ht + 4}" width="${WALL_LEN}" height="${WALL_TH}" rx="${ht}" fill="${toHex(darken(c, 0.6))}"/>
    ${shapesSvg(wallArt(style), color)}${style==='magma'?'<g class="jfx-pulse">'+shapesSvg(magmaLight,color)+'</g>':''}</svg>`;
}
