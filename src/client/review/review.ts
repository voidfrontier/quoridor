import { motionNames, sampleMotion, moveTime, travelTime, type Motion } from '../game/jelly';
import { jellySvg } from '../game/jelly-svg';
import { Application } from 'pixi.js';
import { PawnSprite } from '../game/board';
import { pawnSvg, wallSvg } from '../game/looks';
import { playback } from '../game/sheet';
import { DANCES, HATS, WALLS, effects, fxSlots, type Effects, type FxSlot } from '../../shared/cosmetics';
import { accessories, slots, type Accessories } from '../../shared/accessories';
import { COLORS, COLOR_NAMES } from '../../shared/protocol';
import { stages } from '../../shared/evolution';
import { REWARDS } from '../../shared/achievements';
import { bubbles } from '../game/dance-art';
import { previewDance } from '../game/dance-preview';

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
const hat = menu('Topi', HATS, 'classic');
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
const defaults: Effects = {
  skin: 'gojo',
  aura: 'orbit-blue',
  trail: 'rainbow',
  spawn: 'portal',
  victory: 'nova',
};
const fxMenus = fxSlots.map((key, i) =>
  menu(
    ['Skin', 'Aura', 'Trail', 'Spawn', 'Victory FX'][i],
    [{ id: '', name: 'Tanpa efek' }, ...effects.filter((item) => item.kind === key)],
    defaults[key],
  ),
);
const eventMenu = menu('Contoh efek', [
  { id: '', name: 'Normal' },
  { id: 'trail', name: 'Bergerak' },
  { id: 'spawn', name: 'Masuk' },
  { id: 'victory', name: 'Menang' },
]);
fxSlots.forEach((key, i) => {
  if (key !== 'skin' && key !== 'aura')
    fxMenus[i].onchange = () => {
      eventMenu.value = key;
    };
});
const wall = menu('Dinding', WALLS, 'magma');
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
const sheet = bubbles;
let dancing: ReturnType<typeof previewDance> | undefined;
const dance = document.querySelector<HTMLSelectElement>('#dance')!;
dance.add(new Option('Gerakan dasar', ''));
for (const item of DANCES) dance.add(new Option(item.name, item.id));
dance.value = 'levitate';
dance.onchange = () => {
  progress = 0;
  play(true);
  draw();
};
for (const [key, delta] of [
  ['prev', -1],
  ['next', 1],
] as const) {
  document.querySelector<HTMLButtonElement>('#' + key)!.onclick = () => {
    dance.selectedIndex =
      1 + ((Math.max(0, dance.selectedIndex - 1) + delta + DANCES.length) % DANCES.length);
    dance.dispatchEvent(new Event('change'));
  };
}
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let applySvg: ReturnType<typeof jellySvg>;
const names: Record<Motion, string> = {
  hop: 'Langkah',
  jump: 'Lompat',
  wobble: 'Kenyal',
  bend: 'Lentur',
  twist: 'Pilin',
  melt: 'Meleleh',
  wink: 'Kedip',
  shock: 'Kaget',
  happy: 'Senang',
  focus: 'Fokus',
  laugh: 'Tertawa',
};
let motion: Motion = 'hop';
let effectsTimeline: Animation[] = [];
let progress = 0;
let playing = !reduced.matches;
let rate = 1;
const seek = document.querySelector<HTMLInputElement>('#seek')!;
const pause = document.querySelector<HTMLButtonElement>('#pause')!;
const speed = document.querySelector<HTMLButtonElement>('#speed')!;
const buttons = document.querySelector<HTMLElement>('#motions')!;
function play(active: boolean) {
  playing = active;
  pause.textContent = active ? 'Jeda' : 'Putar';
}
for (const key of motionNames) {
  const button = document.createElement('button');
  button.textContent = names[key];
  button.dataset.motion = key;
  button.setAttribute('aria-pressed', String(key === motion));
  button.onclick = () => {
    buttons.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-pressed', 'true');
    motion = key;
    progress = 0;
    play(true);
  };
  buttons.append(button);
}
pause.onclick = () => play(!playing);
speed.onclick = () => {
  rate = rate === 1 ? 0.5 : rate === 0.5 ? 0.25 : 1;
  speed.textContent = rate + '×';
};
seek.oninput = () => {
  play(false);
  progress = Number(seek.value) / 1000;
};
reduced.onchange = () => {
  if (reduced.matches) {
    play(false);
    progress = 0;
  }
};
play(playing);
let lastProgress = -1;
function draw() {
  lastProgress = -1;
  dancing?.destroy();
  dancing = undefined;
  buttons.hidden = !!dance.value;
  toggle.parentElement!.hidden = !!dance.value;
  for (const player of players) player.destroy();
  players = [];
  pawn?.dispose();
  const wear: Accessories & Effects = {};
  const event = (eventMenu.value || undefined) as FxSlot | undefined;
  fxSlots.forEach((key, i) => {
    if (fxMenus[i].value) wear[key] = fxMenus[i].value;
  });
  document.querySelector('#wall')!.innerHTML = wallSvg(COLORS[seat.selectedIndex], wall.value);
  slots.forEach((key, i) => {
    if (wearMenus[i].value) wear[key] = wearMenus[i].value;
  });
  const index = seat.selectedIndex,
    formIndex = stage.selectedIndex;
  pawn = new PawnSprite(index);
  pawn.setHat(hat.value, formIndex);
  pawn.setWear(wear, event);

  app.stage.addChild(pawn.root);
  preview.innerHTML = pawnSvg(COLORS[index], hat.value, { wear, preview: event, form: formIndex });
  const svg = preview.querySelector('svg')!;
  svg.setAttribute('viewBox', '-64 -134 128 173');
  pawn.root.scale.set(184 / 128);
  pawn.root.position.set(92, (134 * 184) / 128);
  effectsTimeline = svg
    .getAnimations({ subtree: true })
    .filter((animation) => animation instanceof CSSAnimation && animation.animationName.startsWith('jfx-'));
  for (const animation of effectsTimeline) animation.pause();
  applySvg = jellySvg(svg, COLORS[index], hat.value);
  status.textContent = '';
  if (dance.value) {
    dancing = previewDance(svg, dance.value, pawn);
  } else if (toggle.checked) {
    const active = (players = [playback(sheet, pawn.slots), playback(sheet, preview.querySelector('svg')!)]);
    Promise.all(active.map((p) => p.ready)).then((ok) => {
      if (active === players)
        status.textContent = ok.every(Boolean)
          ? 'Atlas aktif · 6 frame'
          : 'Aset tidak tersedia. Karakter vektor tetap terlihat.';
    });
  }
}
app.ticker.add((ticker) => {
  if (!pawn) return;
  const jump = motion === 'jump';
  const moving = jump || motion === 'hop';
  const duration = dancing?.tl.duration() ?? (moving ? moveTime(jump) : motion === 'melt' ? 1.9 : 1.25);
  if (playing) progress = (progress + (ticker.deltaMS * rate) / (1000 * (duration + 0.28))) % 1;
  if (lastProgress === progress) return;
  lastProgress = progress;
  seek.value = String(Math.round(progress * 1000));
  const t = progress * (duration + 0.28);
  for (const animation of effectsTimeline) animation.currentTime = t * 1000;
  if (dancing) {
    dancing.seek(Math.min(t, duration));
    pawn.animateWear(t, !reduced.matches);
    return;
  }
  const pose = sampleMotion(motion, t / duration);
  // Compress vertical travel to leave room for the tallest hats on the review cards.
  const air = Math.max(0, Math.min(1, (t - 0.07) / travelTime(jump)));
  const lift = moving ? (jump ? 32 : 19) * 4 * air * (1 - air) : 0;
  pawn.applyJelly(pose);
  pawn.body.y = -lift;
  pawn.updateShadow(lift);
  pawn.animateWear(t, !reduced.matches);
  applySvg(pose, lift);
  for (const player of players) player.seek(reduced.matches ? 0 : t);
});
for (const [skin, aura, id] of [
  ['gojo', 'orbit-blue', 'levitate'],
  ['sukuna', 'rift-red', 'crosscut'],
]) {
  document.querySelector<HTMLButtonElement>('#' + skin + '-demo')!.onclick = () => {
    hat.value = 'classic';
    eventMenu.value = '';
    for (const select of wearMenus) select.value = '';
    fxMenus[fxSlots.indexOf('skin')].value = skin;
    fxMenus[fxSlots.indexOf('aura')].value = aura;
    dance.value = id;
    dance.dispatchEvent(new Event('change'));
  };
}
form.onchange = toggle.onchange = draw;
draw();
