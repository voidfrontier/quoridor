import { Application } from 'pixi.js';
import { PawnSprite } from '../game/board';
import { pawnSvg } from '../game/looks';
import { playback, type Sheet } from '../game/sheet';
import { HATS } from '../../shared/cosmetics';
import { accessories, slots, type Accessories } from '../../shared/accessories';
import { COLORS, COLOR_NAMES } from '../../shared/protocol';
import { stages } from '../../shared/evolution';
import { REWARDS } from '../../shared/achievements';
import config from './bubbles.json';
import url from './bubbles.svg?url';

const form = document.querySelector('form')!;
const preview = document.querySelector('#svg')!;
const toggle = document.querySelector<HTMLInputElement>('#sheet')!;
const status = document.querySelector('[role=status]')!;
function menu(label: string, items: readonly { name: string; id: string }[], initial = '') {
  const parent = document.createElement('label');
  parent.textContent = label;
  const select = parent.appendChild(document.createElement('select'));
  for (const item of items) select.add(new Option(item.name, item.id));
  if (initial) select.value = initial;
  form.append(parent);
  return select;
}
const hat = menu('Topi', HATS, 'dragon');
const stage = menu(
  'Evolusi',
  stages.map((name, i) => ({ name, id: String(i) })),
  '2',
);
const wearMenus = slots.map((key, i) =>
  menu(['Pakaian', 'Sayap', 'Wajah', 'Pet'][i], [
    { id: '', name: 'Tanpa aksesori' },
    ...accessories.filter((a) => a.kind === key),
    ...REWARDS.filter((r) => r.kind === key),
  ]),
);
const seat = menu(
  'Warna',
  COLOR_NAMES.map((name, i) => ({ name, id: String(i) })),
);
const app = new Application();
await app.init({
  width: 184,
  height: 248,
  antialias: true,
  backgroundAlpha: 0,
  resolution: 2,
  autoDensity: true,
});
document.querySelector('#pixi')!.append(app.canvas);
app.canvas.style.width = '100%';
app.canvas.style.height = 'auto';
let pawn: PawnSprite | undefined;
let players: ReturnType<typeof playback>[] = [];
const sheet: Sheet = { ...config, url, slot: 'effect', socket: 'center' };
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
function draw() {
  for (const player of players) player.destroy();
  players = [];
  pawn?.dispose();
  const wear: Accessories = {};
  slots.forEach((key, i) => {
    if (wearMenus[i].value) wear[key] = wearMenus[i].value;
  });
  const index = seat.selectedIndex,
    formIndex = stage.selectedIndex;
  pawn = new PawnSprite(index);
  pawn.setHat(hat.value, formIndex);
  pawn.setWear(wear);
  pawn.root.scale.set(2);
  pawn.root.position.set(92, 184);
  app.stage.addChild(pawn.root);
  preview.innerHTML = pawnSvg(COLORS[index], hat.value, { wear, form: formIndex });
  status.textContent = '';
  if (toggle.checked) {
    const active = (players = [playback(sheet, pawn.slots), playback(sheet, preview.querySelector('svg')!)]);
    Promise.all(active.map((p) => p.ready)).then((ok) => {
      if (active === players)
        status.textContent = ok.every(Boolean)
          ? 'Atlas aktif · 6 frame'
          : 'Aset tidak tersedia. Karakter vektor tetap terlihat.';
    });
  }
}
app.ticker.add(() => {
  const t = performance.now() / 1000;
  pawn?.animateWear(t, !reduced.matches);
  for (const player of players) player.seek(reduced.matches ? 0 : t);
});
form.onchange = toggle.onchange = draw;
draw();
