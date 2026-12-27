import { portraitFor, gojo } from './sorcerers';
// PixiJS board: renders the game state, animates every move and wall with
// GSAP, and turns pointer input into actions.

import { choreograph, jellyDance, danceTrack } from './dances';
import { danceArt, isFantasy } from './dance-art';
import { gsap } from 'gsap';
import { Application, Container, Graphics, Text, Point, Rectangle, UPDATE_PRIORITY, type FederatedPointerEvent } from 'pixi.js';
import { teamHints, type TeamHint } from './team-hints';
import type { Mark, Target } from '../../shared/protocol';
import { COLORS } from '../../shared/protocol';
import { evolution, evolutionStage, wheelArt, wheelTilt, wheelY } from '../../shared/evolution';
import { accessoryArt, encodeWear, type Accessories } from '../../shared/accessories';
import { type Shape, type Cosmetics, mythicDance, WALL_LEN, WALL_TH, ORBIT, hatArt, wallArt } from '../../shared/cosmetics';
import {
  type Action, type GameState, type Orientation, type Pos, type Wall, SIZE, WSIZE,
  canPlaceWall, distances, goalOf, pawnMoves, team, won,
} from '../../shared/rules';
import { canvasReplayWanted } from '../analytics';
import { createBoardTelemetry, perfEnabled, recordPerfOperation } from '../performance/telemetry';
import { buzz, sfx } from '../audio';
import { readLocker } from '../collection';
import { Particles } from './particles';
import { ANNOY_MIN_STEPS, type Mood, wallImpact } from '../../shared/taunt';
import { attachments, expressionArt, movement, moveTime, outline, rest, sampleMotion, shadowScale, travelTime, type JellyPose, type Motion } from './jelly';
import { layers, type Layer } from './rig';
import { accents, magmaLight, rainbow, type Accent } from './effects';
import type { Effects, FxSlot } from '../../shared/cosmetics';
import { bodyArt, darken, drawShapes } from './looks';

// Board geometry in "board units"; the whole board is scaled to fit the screen.
const C = 78; // cell size
const G = 20; // groove (wall slot) width
const PAD = 34;
const STEP = C + G;
export const BOARD = PAD * 2 + SIZE * C + (SIZE - 1) * G;

const cellX = (x: number) => PAD + x * STEP;
const cellCenter = (x: number) => cellX(x) + C / 2;

const BOARD_BG = 0x4b2fb8;
const BOARD_EDGE = 0x2e1a80;
const CELL = 0xf1ebff;
const CELL_SHADE = 0xc9bdf2;

const hex = (c: string) => parseInt(c.slice(1), 16);
const SEAT_COLORS = COLORS.map(hex);

export interface BoardCallbacks {
  onAction(a: Action): void;
  onPlanTarget?(a: Action): boolean;
  onInvalid(action: Action['type']): void;
}

/** Stops every GSAP tween on a display object, its scale and all its children. */
function killTweensDeep(node: Container) {
  // Kill targets individually so GSAP also cancels uninitialized gaze tweens on a replay seek.
  gsap.killTweensOf(node);
  gsap.killTweensOf(node.scale);
  for (const c of node.children) killTweensDeep(c);
}

/** Empties a layer, stopping tweens (a hint dot pops in after a delay) before destroying. */
function clearLayer(layer: Container) {
  for (const c of layer.removeChildren()) {
    killTweensDeep(c);
    c.destroy();
  }
}

export class PawnSprite {
  root = new Container();
  shadow = new Graphics();
  body = new Container();
  readonly slots = Object.fromEntries(layers.map(key => [key, new Container({ label: key })])) as Record<Layer, Container>;
  glow = new Graphics();
  sigil = new Graphics({ visible: false });
  theme?: ReturnType<typeof mythicDance>;
  trailIndex = 0;

  setDance(id?: string) {
    const theme = mythicDance(id);
    if (theme === this.theme) return;
    this.theme = theme;
    this.sigil.clear();
    if (!theme) return;
    this.sigil.circle(0, 0, 34).stroke({ width: 2, color: theme.colors[0], alpha: 0.85 });
    for (let i = 0; i < theme.points; i++) {
      const a = i * 2 * Math.PI / theme.points;
      const x = 34 * Math.cos(a), y = 34 * Math.sin(a);
      const color = theme.colors[i % 2];
      if (theme.shape === 'circle') this.sigil.circle(x, y, 4).fill(color);
      else if (theme.shape === 'rect') this.sigil.ellipse(x, y, 3, 6).fill(color);
      else this.sigil.star(x, y, 4, 6, 2).fill(color);
    }
  }
  reactionUntil = 0;
  nextTrail = 0;
  moving = false;
  aura = new Graphics();
  ring = new Graphics();
  eyes = new Container();
  pupils: Graphics[] = [];
  lids = new Graphics();
  bobPhase = Math.random() * Math.PI * 2;
  lift = 0;
  /** Sideways offset along the screen's x axis, for dances. */
  sway = 0;
  hopping = false;
  moon = new Graphics();
  private wearId = '';
  private leftWing = new Graphics();
  private rightWing = new Graphics();
  private clothing = new Graphics();
  private characterFace = new Graphics();
  private character?: ReturnType<typeof portraitFor>;

  private refreshExpression(expression: JellyPose['expression']) {
    const normal = expression === 'normal';
    this.eyes.visible = this.brows.visible = this.mouth.visible = normal && !this.character && !this.yutaFace;
    this.characterFace.visible = normal && !!this.character;
    this.faceAccessory.visible = !this.customEyes || normal;
  }

  private yutaFace = false;
  private customEyes = false;
  private faceAccessory = new Graphics();
  private pet = new Graphics();
  hat = new Container();
  private hatArt = this.hat.addChild(new Graphics());
  hatId = 'classic';
  mouth = new Graphics();
  brows = new Graphics();
  halfLids = new Graphics();
  mood: Mood | null = null;
  private moodTimer = 0;
  private blinkTimer = 0;
  private readonly baseArt: Shape[];
  private readonly jellyBase = new Graphics();
  private expression = new Graphics();
  private pose = rest;
  private accent?: {name: Motion; start: number};

  constructor(readonly seat: number, hat?: string) {
    const col = SEAT_COLORS[seat];
    this.aura.circle(0, 0, 46).fill({ color: 0xff3b3b, alpha: 0.35 });
    this.aura.visible = false;
    this.ring.circle(0, 0, 40).stroke({ width: 6, color: 0xffffff, alpha: 0.9 });
    this.ring.visible = false;
    this.shadow.ellipse(0, 22, 26, 9).fill({ color: 0x000000, alpha: 0.28 });

    const art = bodyArt(COLORS[seat]);
    this.baseArt = art.base!;
    for (const key of layers) {
      const slot = this.body.addChild(this.slots[key]);
      const shapes = art[key];
      if (shapes) drawShapes(slot.addChild(key === 'base' ? this.jellyBase : new Graphics()), shapes, col);
    }
    // Keep both wing tips and the pet inside the 78-unit cell, clear of wall grooves.
    this.leftWing.scale.x = -0.83;
    this.rightWing.scale.x = 0.83;
    this.pet.position.x = -6;
    this.slots.wings.addChild(this.leftWing, this.rightWing);

    for (const ex of [-10, 10]) {
      const white = new Graphics().ellipse(ex, -12, 8, 9).fill(0xffffff);
      const pupil = new Graphics().circle(0, 0, 4.2).fill(0x1d1240);
      pupil.position.set(ex, -11);
      this.pupils.push(pupil);
      this.eyes.addChild(white, pupil);
    }
    this.lids.visible = false;
    this.lids.rect(-19, -22, 38, 20).fill(col);
    // Smug, sleepy eyes: the top half of each eye covered.
    this.halfLids.rect(-19, -22, 38, 10).fill(col);
    this.halfLids.moveTo(-18, -12).lineTo(-2, -12).stroke({ width: 2.5, color: darken(col, 0.6) });
    this.halfLids.moveTo(2, -12).lineTo(18, -12).stroke({ width: 2.5, color: darken(col, 0.6) });
    this.halfLids.visible = false;
    this.eyes.addChild(this.halfLids, this.lids);
    this.drawFace(null);
    this.slots.face.addChild(this.eyes, this.brows, this.mouth, this.expression, this.characterFace);
    this.slots.outfit.addChild(this.clothing);
    this.slots.faceAccessory.addChild(this.faceAccessory);
    this.slots.head.addChild(this.hat);
    this.slots.orbit.addChild(this.moon);
    this.slots.pet.addChild(this.pet);
    drawShapes(this.moon, ORBIT, SEAT_COLORS[this.seat]);
    this.glow.ellipse(0, 18, 33, 13).stroke({ width: 4, color: SEAT_COLORS[seat], alpha: 0.6 })
      .ellipse(0, 18, 30, 10).stroke({ width: 2, color: 0xffffff, alpha: 0.85 });
    this.glow.visible = false;
    this.root.addChild(this.glow, this.sigil, this.aura, this.ring, this.shadow, this.body);
    this.setHat(hat);
  }

  // Animate parent slots; hat evolution, reactions and wing flutter own their children.
  applyJelly(pose: JellyPose) {
    if (this.root.destroyed || (pose === rest && this.pose === rest)) return;
    const col = SEAT_COLORS[this.seat];
    drawShapes(this.jellyBase.clear(), outline(this.baseArt, pose), col);
    for (const [key, tr] of Object.entries(attachments(pose, this.hatId))) {
      const slot = this.slots[key as Layer];
      slot.position.set(tr.x, tr.y);
      slot.scale.set(tr.sx, tr.sy);
    }
    if (this.pose.expression !== pose.expression) {
      this.refreshExpression(pose.expression);
      drawShapes(this.expression.clear(), expressionArt(pose.expression), col);
      if (this.character === gojo && pose.expression !== 'normal') drawShapes(this.expression, gojo.eyes, col);
    }
    this.pose = pose;
  }

  accentMotion(name: Motion) {
    if (!this.hopping) this.accent = { name, start: performance.now() };
  }

  updateJelly(now: number, animate: boolean) {
    if (!animate || (this.accent && this.hopping)) {
      this.accent = undefined;
      if (!this.moving || !animate) this.applyJelly(rest);
    }
    if (!this.accent) return;
    const progress = (now - this.accent.start) / 650;
    if (progress >= 1) {
      this.accent = undefined;
      this.applyJelly(rest);
      return;
    }
    const p = sampleMotion(this.accent.name, progress);
    // Keep the existing sad face visible during a short droop.
    this.applyJelly(this.accent.name === 'melt'
      ? { ...p, expression: 'normal', melt: p.melt * 0.32, hatLift: p.hatLift * 0.25 }
      : p);
  }

  updateShadow(lift: number) {
    this.shadow.scale.set(shadowScale(lift, this.pose));
  }

  form = 0;
  private decorationKey = '';
  private decorations: { art: Graphics; part: Accent }[] = [];

  setWear(look: Accessories & Effects = {}, preview?: FxSlot) {
    this.yutaFace = look.face === 'yuta-eyes';
    const character = this.yutaFace ? undefined : portraitFor(look.skin);
    if (character !== this.character) {
      this.character = character;
      this.characterFace.clear();
      if (character) drawShapes(this.characterFace, [...character.eyes, ...character.smile], SEAT_COLORS[this.seat]);
      this.refreshExpression(this.pose.expression);
    }
    const decor = JSON.stringify([this.hatId, look.skin, this.yutaFace, look.aura, preview, preview && look[preview]]);
    if (this.decorationKey !== decor) {
      this.decorationKey = decor;
      for (const { art } of this.decorations) art.destroy();
      this.decorations = accents({ ...look, hat: this.hatId }, preview).map(part => {
        const art = this.slots[part.layer].addChild(new Graphics());
        drawShapes(art, part.shapes, SEAT_COLORS[this.seat]);
        return { art, part };
      });
    }
    const key = encodeWear(look);
    if (key === this.wearId) return;
    this.wearId = key;
    const col = SEAT_COLORS[this.seat];
    this.leftWing.visible = look.wings !== 'yuta-katana' && look.wings !== 'teddy';
    this.leftWing.clear();
    if (this.leftWing.visible) drawShapes(this.leftWing, accessoryArt(look.wings), col);
    drawShapes(this.rightWing.clear(), accessoryArt(look.wings), col);
    this.rightWing.scale.x = this.leftWing.visible ? -this.leftWing.scale.x : 1;
    drawShapes(this.clothing.clear(), accessoryArt(look.outfit), col);
    this.customEyes = this.yutaFace || look.face === 'pixel-eyes' || look.face === 'star-eyes';
    this.refreshExpression(this.pose.expression);
    drawShapes(this.faceAccessory.clear(), accessoryArt(look.face), col);
    drawShapes(this.pet.clear(), accessoryArt(look.pet), col);
  }

  animateWear(t: number, motion: boolean, aura = true) {
    for (const { art, part } of this.decorations) {
      art.visible = aura || (part.layer !== 'backEffect' && !part.aura);
      const time = motion ? t : 0;
      switch (part.motion) {
        case 'spin': art.rotation = time * 1.6; break;
        case 'pulse': art.alpha = 0.75 + 0.25 * Math.sin(time * 4); break;
        case 'drift': art.y = 3 * Math.sin(time * 3); break;
        case 'rise': art.y = -12 * (time % 1); art.alpha = 1 - time % 1; break;
        case 'spectrum': art.tint = hex(rainbow[Math.floor(time * 5) % rainbow.length]); break;
        case 'flicker': art.alpha = Math.sin(time * 19) < -0.5 ? 0.45 : 1; break;
      }
    }
    if (!this.wearId) return;
    const phase = t * 3 + this.bobPhase;
    this.pet.y = motion ? 2 * Math.sin(phase) : 0;
    const scale = motion ? 0.79 + 0.04 * Math.cos(phase * (this.hopping ? 3 : 1)) : 0.83;
    this.leftWing.scale.x = -scale;
    this.rightWing.scale.x = this.leftWing.visible ? scale : 1;
  }

  setHat(id: string | undefined, form = 0) {
    this.form = form;
    this.hat.rotation = this.hat.y = 0;
    this.hatId = id ?? 'classic';
    this.moon.visible = id === 'universe';
    this.moon.position.set(29, -45);
    // Keep the highest crown inside the top edge even during idle movement.
    this.hat.scale.set(id === 'dragon' && form === 3 ? 0.84 : evolution(id)?.forms ? 0.9 : 1);
    this.reactionUntil = 0;
    const wheel = id === 'adaptation';
    this.hat.alpha = 1;
    this.hat.y = wheel ? wheelY * 0.9 : 0;
    if (wheel) this.hat.scale.y *= wheelTilt;
    gsap.killTweensOf(this.hatArt);
    this.hatArt.rotation = 0;
    this.hatArt.clear();
    drawShapes(this.hatArt, wheel ? wheelArt(form, false) : hatArt(this.hatId, form), SEAT_COLORS[this.seat]);
  }

  spinWheel(event: 'move' | 'wall' | 'victory') {
    const victory = event === 'victory';
    const duration = victory ? 1.1 : 0.42;
    gsap.fromTo(this.hatArt, { rotation: 0 }, {
      rotation: victory ? Math.PI * 4 : Math.PI / 2,
      duration, ease: event === 'wall' ? 'back.out(2)' : 'power2.out', overwrite: true,
    });
    const pulse = this.hat.addChild(new Graphics().circle(0, 0, 26).stroke({ width: 4, color: 0xffdf66 }));
    gsap.to(pulse.scale, { x: victory ? 3 : 1.42, y: victory ? 3 : 1.42, duration });
    gsap.to(pulse, { alpha: 0, duration, onComplete: () => pulse.destroy() });
  }

  reactHat() {
    this.reactionUntil = performance.now() + 1150;
    this.hatArt.clear();
    drawShapes(this.hatArt, hatArt(this.hatId, this.form, true), SEAT_COLORS[this.seat]);
  }

  lookAt(dx: number, dy: number) {
    const len = Math.hypot(dx, dy) || 1;
    for (const [i, p] of this.pupils.entries()) {
      const base = i === 0 ? -10 : 10;
      gsap.to(p, { x: base + (dx / len) * 3, y: -11 + (dy / len) * 3, duration: 0.2 });
    }
  }

  blink() {
    if (this.mood === 'smirk') return;
    this.lids.visible = true;
    this.blinkTimer = window.setTimeout(() => { this.lids.visible = false; }, 110);
  }

  /** Pull a face for a while, then go back to the usual smile. */
  setMood(mood: Mood | null, ms = 1600) {
    window.clearTimeout(this.moodTimer);
    this.drawFace(mood);
    if (mood) this.moodTimer = window.setTimeout(() => this.drawFace(null), ms);
  }

  /** Destroys the sprite with its tweens and timers, so nothing keeps animating it. */
  dispose() {
    window.clearTimeout(this.moodTimer);
    window.clearTimeout(this.blinkTimer);
    gsap.killTweensOf(this);
    killTweensDeep(this.root);
    this.root.destroy({ children: true });
  }

  private drawFace(mood: Mood | null) {
    this.mood = mood;
    const ink = 0x1d1240;
    const m = this.mouth, b = this.brows;
    m.clear();
    b.clear();
    this.halfLids.visible = mood === 'smirk';
    switch (mood) {
      case 'angry':
        // Brows slanting down to the middle, a tight frown.
        b.moveTo(-19, -27).lineTo(-4, -21).stroke({ width: 4, color: ink, cap: 'round' });
        b.moveTo(19, -27).lineTo(4, -21).stroke({ width: 4, color: ink, cap: 'round' });
        m.arc(0, 10, 7, 1.15 * Math.PI, 1.85 * Math.PI).stroke({ width: 3, color: ink, cap: 'round' });
        break;
      case 'smirk':
        // One raised brow and a lopsided grin.
        b.moveTo(-18, -25).lineTo(-4, -24).stroke({ width: 3.5, color: ink, cap: 'round' });
        b.moveTo(4, -29).quadraticCurveTo(12, -34, 19, -29).stroke({ width: 3.5, color: ink, cap: 'round' });
        m.moveTo(-8, 4).quadraticCurveTo(2, 7, 10, -1).stroke({ width: 3, color: ink, cap: 'round' });
        break;
      case 'sad':
        b.moveTo(-18, -22).lineTo(-5, -27).stroke({ width: 3.5, color: ink, cap: 'round' });
        b.moveTo(18, -22).lineTo(5, -27).stroke({ width: 3.5, color: ink, cap: 'round' });
        m.arc(0, 11, 7, 1.2 * Math.PI, 1.8 * Math.PI).stroke({ width: 3, color: ink, cap: 'round' });
        m.ellipse(-15, 0, 2.6, 4).fill({ color: 0x5ecbff, alpha: 0.9 });
        break;
      case 'happy':
        // Big open grin.
        m.moveTo(-9, 0).quadraticCurveTo(0, 16, 9, 0).closePath().fill(ink);
        m.ellipse(0, 6, 4, 2).fill(0xff7a9c);
        break;
      default:
        m.arc(0, 2, 7, 0.15 * Math.PI, 0.85 * Math.PI).stroke({ width: 3, color: ink });
    }
  }
}

type PerfStart = { time: number; epoch: number };

export class BoardView {
  private reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  app = new Application();
  private root = new Container();
  private bg = new Graphics();
  private tints = new Graphics();
  private hints = new Container();
  private wallsLayer = new Container();
  private ghost = new Graphics();
  private ghostPawn = new Graphics();
  private pawnsLayer = new Container();
  private readonly effects = readLocker();
  private readonly trails = new Particles(16);
  private readonly magic = new Particles(24);
  private fx!: Particles;
  private screenFx!: Particles;
  private pawns: PawnSprite[] = [];
  private wallSprites = new Map<string, Container>();
  /** Cosmetics per seat; missing means classic. */
  private looks: (Cosmetics | undefined)[] = [];
  private state: GameState | null = null;
  private viewRotation = 0;
  private ready: Promise<void>;
  private destroyed = false;
  private resizeObs: ResizeObserver | null = null;
  private readonly perfActive: boolean;
  private readonly perf: ReturnType<typeof createBoardTelemetry>;
  private perfCanvas: HTMLCanvasElement | null = null;
  private perfClosed = false;
  private perfContextMissing = false;
  private perfEpoch = 0;
  private perfInput: { start: PerfStart; action: 'move' | 'wall' | 'wall_preview' } | null = null;

  /** Seat that can act on this device right now (null = input locked). */
  private activeSeat: number | null = null;
  wallMode = false;
  orient: Orientation = 'h';
  private pending: Wall | null = null; // touch: previewed wall waiting for a confirming tap
  private hoverWall: Wall | null = null;
  private hoverCell: Pos | null = null;
  private legal: Pos[] = [];
  private busy = false;
  private blinkTimer = 0;
  private danger = new Set<number>();
  /** Timelines this board started. Killing a target's tweens leaves its timeline (and the
   * callbacks in it) running, so destroy() kills these as a whole. */
  private timelines = new Set<gsap.core.Timeline>();
  private victoryDance?: gsap.core.Timeline;
  onDanger: (seat: number, steps: number) => void = () => {};
  onPendingChange: (w: Wall | null) => void = () => {};

  constructor(private host: HTMLElement, private cb: BoardCallbacks) {
    this.perfActive = perfEnabled();
    this.perf = createBoardTelemetry(host);
    this.ready = this.init().catch((error: unknown) => {
      this.endPerf();
      throw error;
    });
  }

  private async init() {
    await this.app.init({
      resizeTo: this.host,
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      // Session replay copies canvas frames; WebGL clears its buffer after each frame
      // unless asked to keep it, which would record a blank board.
      preserveDrawingBuffer: canvasReplayWanted(),
    });
    if (this.destroyed) { this.app.destroy(true); return; }
    this.host.appendChild(this.app.canvas);
    this.fx = new Particles();
    this.screenFx = new Particles();
    this.drawBoard();
    this.ghost.visible = false;
    this.ghostPawn.visible = false;
    this.root.addChild(this.bg, this.tints, this.hints, this.ghostPawn, this.wallsLayer, this.ghost, this.trails.layer, this.pawnsLayer, this.plans, this.magic.layer, this.fx.layer);
    this.root.pivot.set(BOARD / 2, BOARD / 2);
    this.app.stage.addChild(this.root, this.screenFx.layer);

    const stage = this.app.stage;
    stage.eventMode = 'static';
    stage.hitArea = new Rectangle(0, 0, 1e5, 1e5);
    stage.on('pointermove', (e) => this.onPointerMove(e));
    stage.on('pointerdown', (e) => this.onPointerDown(e));
    stage.on('pointerleave', () => { if (!this.pending) this.clearHover(); });
    this.app.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.rotateWall();
    });

    this.app.ticker.add((t) => this.tick(t.deltaMS));
    this.layout();
    this.app.renderer.on('resize', () => this.layout());
    // Pixi's resizeTo only reacts to window resizes. The board's slot also changes size
    // when the controls below it change height, so follow the element itself.
    this.resizeObs = new ResizeObserver(() => { if (!this.destroyed) this.app.resize(); });
    this.resizeObs.observe(this.host);
    // Telemetry is optional; renderer initialization must not fail because of it.
    try { this.initPerf(); } catch { this.endPerf(); }
  }

  private initPerf() {
    if (!this.perfActive || this.perfClosed) return;
    const renderer = this.app.renderer;
    const gl = 'gl' in renderer ? renderer.gl : undefined;
    const attrs = gl?.getContextAttributes();
    const rendererName = 'gl' in renderer
      ? (renderer.context.webGLVersion === 2 ? 'webgl2' : 'webgl')
      : renderer.name.toLowerCase();
    const canvas = this.app.canvas;
    this.perfCanvas = canvas;
    canvas.addEventListener('webglcontextlost', this.onPerfContextLost);
    canvas.addEventListener('webglcontextrestored', this.onPerfContextRestored);
    document.addEventListener('visibilitychange', this.onPerfVisibility);
    window.addEventListener('pagehide', this.invalidatePerfTiming);
    this.perf.ready({
      renderer: rendererName,
      resolution: renderer.resolution,
      antialias: attrs?.antialias ?? renderer.view.antialias,
      preserveDrawingBuffer: attrs?.preserveDrawingBuffer ?? (gl ? canvasReplayWanted() : false),
      targetFps: this.app.ticker.maxFPS || null,
    });
    // Application renders at LOW priority. UTILITY follows it on the existing ticker:
    // this timestamp is CPU-side render completion, not hardware/presentation timing.
    this.app.ticker.add(this.afterPerfRender, undefined, UPDATE_PRIORITY.UTILITY);
  }

  private endPerf() {
    if (this.perfClosed) return;
    this.perfClosed = true;
    this.invalidatePerfTiming();
    if (this.perfCanvas) {
      this.perfCanvas.removeEventListener('webglcontextlost', this.onPerfContextLost);
      this.perfCanvas.removeEventListener('webglcontextrestored', this.onPerfContextRestored);
      document.removeEventListener('visibilitychange', this.onPerfVisibility);
      window.removeEventListener('pagehide', this.invalidatePerfTiming);
      this.app.ticker.remove(this.afterPerfRender);
      this.perfCanvas = null;
    }
    this.perf.destroy();
  }

  private invalidatePerfTiming = () => {
    this.perfEpoch++;
    this.perfInput = null;
  };

  private onPerfVisibility = () => {
    if (document.hidden) this.invalidatePerfTiming();
  };

  private onPerfContextLost = () => {
    this.invalidatePerfTiming();
    this.perfContextMissing = true;
    this.perf.contextLost();
  };

  private onPerfContextRestored = () => {
    this.perfContextMissing = false;
    this.perf.contextRestored();
  };

  private perfVisible() {
    return this.perfActive && !this.perfClosed && !this.destroyed && !this.perfContextMissing
      && !document.hidden && this.host.isConnected && !this.host.closest('[hidden]');
  }

  private perfStart(): PerfStart | null {
    return this.perfVisible() ? { time: performance.now(), epoch: this.perfEpoch } : null;
  }

  private markPerfInput(start: PerfStart | null, action: 'move' | 'wall' | 'wall_preview') {
    if (start) this.perfInput = { start, action };
  }

  private afterPerfRender = () => {
    if (this.perfClosed || this.perfContextMissing) return;
    const now = performance.now();
    const phase = this.state === null ? 'initializing' : this.state.winner === null ? 'playing' : 'finished';
    this.perf.frame(now, phase);
    const input = this.perfInput;
    this.perfInput = null;
    if (input && input.start.epoch === this.perfEpoch && this.perfVisible()) {
      // Proxy for next board feedback, not server round-trip or time to move completion.
      recordPerfOperation('input_render', now - input.start.time, { action: input.action });
    }
  };

  private finishPerfAnimation(start: PerfStart | null, action: 'move' | 'wall' | 'undo', players: number) {
    if (start && start.epoch === this.perfEpoch && this.perfVisible()) {
      recordPerfOperation('animation', performance.now() - start.time, { action, players });
    }
  }

  whenReady() { return this.ready; }

  private timeline(vars?: gsap.TimelineVars): gsap.core.Timeline {
    if (this.timelines.size > 32) {
      for (const t of this.timelines) if (t.progress() === 1 && !t.isActive()) this.timelines.delete(t);
    }
    const tl = gsap.timeline(vars);
    this.timelines.add(tl);
    return tl;
  }

  destroy() {
    this.destroyed = true;
    this.endPerf();
    this.resizeObs?.disconnect();
    // Tweens outlive the objects they animate: the turn ring's pulse repeats forever and would
    // keep every finished game's pawns alive (and animated) after the board is gone.
    for (const t of this.timelines) t.kill();
    this.timelines.clear();
    for (const p of this.pawns) p.dispose();
    this.pawns = [];
    killTweensDeep(this.root);
    try { this.app.destroy(true, { children: true }); } catch { /* not initialised yet */ }
  }

  private layout() {
    if (this.destroyed) return;
    const w = this.app.screen.width, h = this.app.screen.height;
    const s = Math.min(w, h) / BOARD * 0.98;
    this.root.scale.set(s);
    this.root.position.set(w / 2, h / 2);
  }

  private drawBoard() {
    const g = this.bg;
    g.clear();
    g.roundRect(0, 10, BOARD, BOARD, 40).fill(BOARD_EDGE);
    g.roundRect(0, 0, BOARD, BOARD, 40).fill(BOARD_BG);
    // Subtle dotted pattern in the grooves.
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        g.roundRect(cellX(x), cellX(y) + 5, C, C, 16).fill(CELL_SHADE);
        g.roundRect(cellX(x), cellX(y), C, C, 16).fill(CELL);
      }
    }
    for (let y = 0; y < WSIZE; y++) {
      for (let x = 0; x < WSIZE; x++) {
        g.circle(cellX(x + 1) - G / 2, cellX(y + 1) - G / 2, 3.5).fill({ color: 0xffffff, alpha: 0.25 });
      }
    }
  }

  private drawTints(s: GameState) {
    const g = this.tints;
    g.clear();
    for (let seat = 0; seat < s.n; seat++) {
      if (s.out[seat]) continue;
      const goal = goalOf(s.n, seat, s.formation);
      const col = s.formation === 'Parallel' ? (team(s.formation, seat) === 'A' ? 0x61ebed : 0xffbb70) : SEAT_COLORS[seat];
      if (s.formation === 'Parallel' && seat % 2 === 1 && !s.out[seat - 1]) continue;
      for (let i = 0; i < SIZE; i++) {
        const [x, y] = goal === 'top' ? [i, 0] : goal === 'bottom' ? [i, SIZE - 1]
          : goal === 'left' ? [0, i] : [SIZE - 1, i];
        g.roundRect(cellX(x) + 4, cellX(y) + 4, C - 8, C - 8, 12).fill({ color: col, alpha: 0.22 });
      }
      // Goal stripe on the board edge
      const t = 10;
      if (goal === 'top') g.roundRect(PAD, PAD - t - 8, BOARD - PAD * 2, t, 5).fill(col);
      if (goal === 'bottom') g.roundRect(PAD, BOARD - PAD + 8, BOARD - PAD * 2, t, 5).fill(col);
      if (goal === 'left') g.roundRect(PAD - t - 8, PAD, t, BOARD - PAD * 2, 5).fill(col);
      if (goal === 'right') g.roundRect(BOARD - PAD + 8, PAD, t, BOARD - PAD * 2, 5).fill(col);
    }
  }

  /** Rotate so that `seat` starts at the bottom. */
  setViewSeat(seat: number | null, n: number, formation?: GameState['formation']) {
    if (formation === 'Parallel' && seat !== null) seat = seat < 2 ? 0 : 2;
    let r = 0;
    if (seat !== null) r = n === 2 ? (seat === 1 ? Math.PI : 0) : -seat * Math.PI / 2;
    this.viewRotation = r;
    this.root.rotation = r;
    for (const p of this.pawns) { p.body.rotation = -r; p.shadow.rotation = -r; }
    this.drawMarks(this.marks);
  }

  /** Hats and wall styles per seat. Pawns update now; walls use them when drawn. */
  setLooks(looks: (Cosmetics | undefined)[]) {
    this.looks = looks;
    for (const p of this.pawns) {
      const hat = looks[p.seat]?.hat ?? 'classic';
      if (p.hatId !== hat) {
        const state = this.state;
        const form = state && evolution(hat) ? evolutionStage(distances(state)[p.seat], hat === 'adaptation' ? won(state, p.seat) : state.winner === p.seat) : 0;
        p.setHat(hat, form);
      }
      p.setWear(looks[p.seat]);
      p.setDance(looks[p.seat]?.dance);
    }
  }

  /** Replace the whole state without animation. */
  async sync(s: GameState) {
    await this.ready;
    if (this.destroyed) return;
    this.trails.clear();
    this.magic.clear();
    const entering = !this.state && s.ply === 0 && !this.reducedMotion.matches;
    // Seeking, replay restarts and rematches replace the winner's sprite.
    this.victoryDance?.kill();
    this.victoryDance = undefined;
    this.state = s;
    this.drawTints(s);
    if (s.formation && !this.markLayer.parent) this.root.addChild(this.markLayer);
    // Pawns
    for (const p of this.pawns) p.dispose();
    this.pawns = [];
    for (let i = 0; i < s.n; i++) {
      const p = new PawnSprite(i, this.looks[i]?.hat);
      p.setWear(this.looks[i]);
      p.setDance(this.looks[i]?.dance);
      p.body.rotation = -this.viewRotation;
      p.shadow.rotation = -this.viewRotation;
      p.root.position.set(cellCenter(s.pawns[i].x), cellCenter(s.pawns[i].y));
      p.root.visible = !s.out[i];
      if (s.formation) {
        const color = team(s.formation, i) === 'A' ? 0x61ebed : 0xffbb70;
        p.root.addChildAt(new Graphics().circle(0, 0, 35).stroke({ color: 0x211645, width: 10 }).circle(0, 0, 35).stroke({ color, width: 6 }), 0);
      }
      this.pawnsLayer.addChild(p.root);
      const look = this.looks[i];
      if (entering && look?.spawn && p.root.visible) {
        const flash = p.root.addChild(new Graphics());
        flash.rotation = p.body.rotation;
        for (const part of accents({ spawn: look.spawn }, 'spawn')) drawShapes(flash, part.shapes, SEAT_COLORS[i]);
        gsap.from(p.body, { alpha: 0, duration: 0.48, ease: look.spawn === 'phase' ? 'steps(6)' : 'power2.out' });
        gsap.to(flash, { alpha: 0, delay: 0.18, duration: 0.55, onComplete: () => flash.destroy() });
      }
      this.pawns.push(p);
    }
    // Walls
    clearLayer(this.wallsLayer);
    this.wallSprites.clear();
    for (const w of s.walls) this.wallsLayer.addChild(this.makeWall(w, w.by));
    this.danger.clear();
    this.refresh();
  }

  private makeWall(w: Wall, by: number, preview = false): Container {
    const col = SEAT_COLORS[by];
    const c = new Container();
    const len = WALL_LEN, th = WALL_TH;
    // The shadow keeps its screen direction; the styled body is drawn lying down and
    // turned upright for vertical walls.
    const shadow = new Graphics();
    const body = new Graphics();
    drawShapes(body, wallArt(this.looks[by]?.wall), col);
    if (w.o === 'h') {
      shadow.roundRect(-len / 2, -th / 2 + 4, len, th, th / 2).fill(darken(col, 0.6));
      c.position.set(cellX(w.x) + len / 2, cellX(w.y + 1) - G / 2);
    } else {
      shadow.roundRect(-th / 2 + 3, -len / 2 + 3, th, len, th / 2).fill(darken(col, 0.6));
      body.rotation = Math.PI / 2;
      c.position.set(cellX(w.x + 1) - G / 2, cellX(w.y) + len / 2);
    }
    c.addChild(shadow, body);
    if (this.looks[by]?.wall === 'magma') {
      const light = c.addChild(new Graphics({ label: 'magma' }));
      light.rotation = body.rotation;
      drawShapes(light, magmaLight, col);
    }
    if (!preview) this.wallSprites.set(`${w.x},${w.y},${w.o}`, c);
    return c;
  }

  /** Animate one action from `before` to `after`. Resolves when the animation finishes. */
  async play(seat: number, a: Action, after: GameState): Promise<void> {
    await this.ready;
    if (this.destroyed) return;
    this.busy = true;
    this.clearHover();
    clearLayer(this.hints);
    const before = this.state!;
    this.state = after;
    const perfStart = this.perfStart();
    try {
      if (a.type === 'move') await this.animateMove(seat, before.pawns[seat], a);
      else await this.animateWall(seat, a);
    } finally {
      this.busy = false;
    }
    if (this.destroyed || this.state !== after) return;
    this.finishPerfAnimation(perfStart, a.type, after.n);
    if (a.type === 'wall') this.reactToWall(seat, before, after);
    this.drawTints(after);
    for (let i = 0; i < after.n; i++) {
      if (after.out[i] && this.pawns[i]?.root.visible) this.poof(i);
    }
    this.refresh(true);
    if (!this.reducedMotion.matches && after.winner === null) {
      for (const p of this.pawns) {
        if (p.hatId !== 'adaptation' || after.out[p.seat]) continue;
        const opponent = p.seat !== seat && (!after.formation || team(after.formation, seat) !== team(after.formation, p.seat));
        if (a.type === 'move' && p.seat === seat) p.spinWheel('move');
        if (a.type === 'wall' && opponent) p.spinWheel('wall');
      }
    }
  }

  /**
   * Undo: play the board backwards to `after` (an earlier state). Pawns float back with a
   * reverse spin and taken-back walls pop off the board, all at once.
   */
  async rewind(after: GameState): Promise<void> {
    await this.ready;
    if (this.destroyed) return;
    const before = this.state;
    if (!before) { await this.sync(after); return; }
    this.busy = true;
    this.clearHover();
    this.cancelPending();
    this.magic.clear();
    this.trails.clear();
    clearLayer(this.hints);
    this.state = after;
    const kept = new Set(after.walls.map((w) => `${w.x},${w.y},${w.o}`));
    const perfStart = this.perfStart();
    const tasks: Promise<void>[] = [];
    before.walls.forEach((w, i) => {
      const key = `${w.x},${w.y},${w.o}`;
      const g = this.wallSprites.get(key);
      if (!kept.has(key) && g) tasks.push(this.liftWall(key, g, w.by, i * 0.06));
    });
    for (let i = 0; i < after.n; i++) {
      const from = before.pawns[i], to = after.pawns[i];
      if (this.pawns[i] && (from.x !== to.x || from.y !== to.y)) tasks.push(this.floatBack(i, to));
    }
    try {
      await Promise.all(tasks);
    } finally {
      this.busy = false;
    }
    if (this.destroyed) return;
    if (this.state === after) this.finishPerfAnimation(perfStart, 'undo', after.n);
    this.danger.clear();
    this.drawTints(after);
    this.refresh();
  }

  private floatBack(seat: number, to: Pos): Promise<void> {
    const p = this.pawns[seat];
    const tx = cellCenter(to.x), ty = cellCenter(to.y);
    const col = SEAT_COLORS[seat];
    p.lookAt(...this.screenDir(Math.sign(tx - p.root.x), Math.sign(ty - p.root.y)));
    return new Promise((resolve) => {
      p.hopping = true;
      let n = 0;
      this.timeline({
        onComplete: () => {
          p.hopping = false;
          p.body.rotation = -this.viewRotation;
          sfx.land();
          this.dust(tx, ty + 18, col, 10);
          resolve();
        },
      })
        .to(p.body.scale, { x: 0.8, y: 1.2, duration: 0.1, ease: 'power2.out' })
        .to(p, { lift: 70, duration: 0.18, ease: 'power2.out' }, '<')
        // A ghost trail of the pawn's colour while it travels back in time.
        .to(p.root, {
          x: tx, y: ty, duration: 0.55, ease: 'power2.inOut',
          onUpdate: () => {
            if (n++ % 2) return;
            this.fx.spawn({
              x: p.root.x, y: p.root.y - p.lift, vx: 0, vy: 0, size: 26, color: col,
              life: 0.35, gravity: 0, shape: 'circle',
            });
          },
        })
        .to(p.body, { rotation: -this.viewRotation - Math.PI * 2, duration: 0.55, ease: 'power2.inOut' }, '<')
        .to(p, { lift: 0, duration: 0.2, ease: 'bounce.out' })
        .to(p.body.scale, { x: 1.2, y: 0.8, duration: 0.06 }, '<')
        .to(p.body.scale, { x: 1, y: 1, duration: 0.35, ease: 'elastic.out(1.2, 0.4)' });
    });
  }

  private liftWall(key: string, g: Container, by: number, delay: number): Promise<void> {
    this.wallSprites.delete(key);
    sfx.wallWhoosh();
    return new Promise((resolve) => {
      this.timeline({
        delay,
        onComplete: () => { g.destroy(); resolve(); },
      })
        // Wobble loose, then fly up and away.
        .to(g, { rotation: 0.08, duration: 0.05, yoyo: true, repeat: 3 })
        .add(() => { this.sparkle(g.x, g.y, SEAT_COLORS[by], 8); buzz(15); })
        .to(g.scale, { x: 1.8, y: 1.8, duration: 0.32, ease: 'back.in(2)' })
        .to(g, { alpha: 0, y: g.y - 40, duration: 0.32, ease: 'power2.in' }, '<');
    });
  }

  private animateMove(seat: number, from: Pos, to: Pos): Promise<void> {
    const p = this.pawns[seat];
    const dx = to.x - from.x, dy = to.y - from.y;
    const isJump = Math.abs(dx) + Math.abs(dy) > 1;
    const [screenX, screenY] = this.screenDir(dx, dy);
    p.lookAt(screenX, screenY);
    const tx = cellCenter(to.x), ty = cellCenter(to.y);
    const height = isJump ? 90 : 46;
    const dur = travelTime(isJump);
    const direction = Math.abs(screenX) < 0.001 ? 0 : Math.sign(screenX);
    p.moving = true;
    if (isJump && p.hatId === 'sleepy') p.reactHat();
    if (isJump) sfx.jump(); else sfx.hop();
    return new Promise((resolve) => {
      p.hopping = true;
      const tl = this.timeline({
        onComplete: () => {
          p.applyJelly(rest);
          p.moving = false;
          p.hopping = false;
          sfx.land();
          this.dust(tx, ty + 18, SEAT_COLORS[seat], isJump ? 16 : 9);
          resolve();
        },
      });
      const clock = { seconds: 0 };
      const total = moveTime(isJump);
      tl.to(clock, {
        seconds: total, duration: total, ease: 'none',
        onUpdate: () => {
          if (!this.reducedMotion.matches && !p.root.destroyed) {
            p.applyJelly(movement(clock.seconds, isJump, direction));
          }
        },
      }, 0)
        .to(p.root, { x: tx, y: ty, duration: dur, ease: 'power1.inOut' }, 0.07)
        .to(p, {
          lift: height, duration: dur / 2, ease: 'power2.out', yoyo: true, repeat: 1,
        }, '<')
        .to(p.body, { rotation: -this.viewRotation + (isJump ? Math.PI * 2 * Math.sign(dx || 1) : 0), duration: dur }, '<');
      if (isJump) tl.set(p.body, { rotation: -this.viewRotation });
    });
  }

  private animateWall(seat: number, w: Wall): Promise<void> {
    const g = this.makeWall(w, seat);
    this.wallsLayer.addChild(g);
    const style = this.looks[seat]?.wall;
    const magma = style === 'magma';
    const fantasy = magma || style === 'galaxy' || style === 'sakura';
    if (fantasy && this.reducedMotion.matches) {
      sfx.wallThud();
      return Promise.resolve();
    }
    const fy = g.y;
    g.alpha = 0;
    if (magma) g.scale.set(w.o === 'h' ? 0.05 : 1, w.o === 'v' ? 0.05 : 1);
    else g.scale.set(2.2);
    sfx.wallWhoosh();
    return new Promise((resolve) => {
      this.timeline({ onComplete: resolve })
        .to(g, { alpha: 1, duration: 0.1 })
        .to(g.scale, { x: 1, y: 1, duration: 0.28, ease: magma ? 'power2.out' : 'power3.in' }, '<')
        .add(() => {
          sfx.wallThud();
          buzz(30);
          this.shake(10);
          const along = w.o === 'h';
          for (let i = -2; i <= 2; i++) {
            const ox = along ? i * 34 : 0, oy = along ? 0 : i * 34;
            if (style === 'galaxy') {
              this.sparkle(g.x + ox, fy + oy, i % 2 ? 0x77efff : 0xc39aff, 3);
              continue;
            }
            if (style === 'sakura') {
              this.fx.spawn({ x: g.x + ox, y: fy + oy, vx: i * 14, vy: -48, gravity: 200,
                life: 0.44, size: 9, shape: 'rect', spin: i * 5, color: 0xff93bf });
              continue;
            }
            this.dust(g.x + ox, fy + oy, magma ? 0xff792d : 0xffffff, 3);
          }
          if (!fantasy || magma) this.sparkle(g.x, fy, magma ? 0xffd54a : SEAT_COLORS[seat], 10);
        })
        .to(g.scale, { x: w.o === 'h' ? 1.06 : 0.9, y: w.o === 'h' ? 0.9 : 1.06, duration: 0.06 })
        .to(g.scale, { x: 1, y: 1, duration: 0.3, ease: 'elastic.out(1, 0.35)' });
    });
  }

  /** Pawns blocked by a wall get cross, the one who placed it looks smug. */
  private reactToWall(by: number, before: GameState, after: GameState) {
    const detours = wallImpact(before, after, by);
    for (const { seat } of detours) {
      const pawn = this.pawns[seat];
      if (pawn?.hatId === 'cloud') pawn.reactHat();
    }
    const hit = detours.filter((h) => h.added >= ANNOY_MIN_STEPS);
    if (!hit.length) return;
    for (const h of hit) this.react(h.seat, 'angry');
    window.setTimeout(() => { if (!this.destroyed) this.react(by, 'smirk'); }, 250);
    if (hit.length) sfx.grumble();
  }

  /** A pawn pulls a face, with a little body language to go with it. */
  react(seat: number, mood: Mood, ms = 1700) {
    const p = this.pawns[seat];
    if (!p || !p.root.visible || this.destroyed) return;
    p.setMood(mood, ms);
    if (!this.reducedMotion.matches) {
      if (mood === 'sad') p.accentMotion('melt');
      if (mood === 'angry') p.accentMotion('focus');
      if (mood === 'smirk') p.accentMotion('bend');
    }
    const x = p.root.x, y = p.root.y;
    gsap.killTweensOf(p, 'sway');
    switch (mood) {
      case 'angry': {
        // Shake with rage, puffs of steam from the head.
        this.timeline().to(p, { sway: 5, duration: 0.04, yoyo: true, repeat: 9 }).to(p, { sway: 0, duration: 0.05 });
        gsap.fromTo(p.body.scale, { x: 1.15, y: 0.88 }, { x: 1, y: 1, duration: 0.5, ease: 'elastic.out(1.2, 0.4)' });
        for (let i = 0; i < 6; i++) {
          window.setTimeout(() => {
            if (this.destroyed) return;
            const side = i % 2 ? 1 : -1;
            this.fx.spawn({
              x: x + side * 20, y: y - 52, vx: side * (40 + Math.random() * 40), vy: -90 - Math.random() * 40,
              size: 10 + Math.random() * 6, color: 0xffffff, life: 0.6, gravity: -60, shape: 'circle', drag: 1.5,
            });
          }, i * 90);
        }
        break;
      }
      case 'smirk':
        this.timeline()
          .to(p.body.scale, { x: 1.08, y: 0.94, duration: 0.12 })
          .to(p.body.scale, { x: 1, y: 1, duration: 0.4, ease: 'elastic.out(1.2, 0.4)' });
        this.timeline().to(p, { sway: -4, duration: 0.18 }).to(p, { sway: 0, duration: 0.3, ease: 'back.out(3)' });
        this.fx.spawn({ x: x + 26, y: y - 50, vx: 30, vy: -40, size: 14, color: 0xffe14d, life: 0.6, gravity: 0, shape: 'star' });
        break;
      case 'sad':
        gsap.fromTo(p.body.scale, { x: 1.06, y: 0.9 }, { x: 1, y: 1, duration: 0.8, ease: 'power2.out' });
        break;
      case 'happy':
        if (!p.hopping) {
          this.timeline().to(p, { lift: 24, duration: 0.14, ease: 'power2.out' }).to(p, { lift: 0, duration: 0.25, ease: 'bounce.out' });
        }
        break;
    }
  }

  /**
   * Where a pawn's body is on the page (client px) and how big it looks, so DOM effects
   * such as a thrown sticker can fly to it. Null while the pawn is hidden or not drawn yet.
   */
  pawnPoint(seat: number): { x: number; y: number; r: number } | null {
    const p = this.pawns[seat];
    if (!p || !p.root.visible || this.destroyed || !this.app.canvas) return null;
    const g = p.body.toGlobal(new Point(0, -6));
    const c = this.app.canvas.getBoundingClientRect();
    return { x: c.left + g.x, y: c.top + g.y, r: 30 * this.root.scale.x };
  }

  /** A sticker lands on a pawn: goo on its head that slides off, and a burst of drops. */
  splatPawn(seat: number, kind: 'tomato' | 'poop') {
    const p = this.pawns[seat];
    if (!p || !p.root.visible || this.destroyed) return;
    const col = kind === 'tomato' ? 0xe8333a : 0x7a4a22;
    const hi = kind === 'tomato' ? 0xff7a6b : 0xa8703f;
    // Goo rides on the body, so it follows the pawn and stays upright on a rotated board.
    const goo = new Graphics();
    goo.ellipse(0, -30, 24, 11).fill(col);
    for (const [x, y, r] of [[-20, -24, 7], [19, -25, 6], [-6, -38, 6], [10, -36, 5]] as const) goo.circle(x, y, r).fill(col);
    for (const [x, len] of [[-14, 18], [3, 26], [16, 14]] as const) goo.roundRect(x - 3, -30, 6, len, 3).fill(col);
    goo.ellipse(-7, -33, 7, 3.5).fill({ color: hi, alpha: 0.85 });
    goo.alpha = 0.95;
    p.slots.effect.addChild(goo);
    gsap.fromTo(goo.scale, { x: 0.3, y: 0.3 }, { x: 1, y: 1, duration: 0.35, ease: 'back.out(2.5)' });
    gsap.timeline({ onComplete: () => goo.destroy() })
      .to(goo, { y: 10, duration: 2.2, ease: 'power1.in', delay: 0.4 })
      .to(goo, { alpha: 0, duration: 0.5 }, '-=0.6');
    // The squash comes from react(), which the screen calls on the same hit.
    const x = p.root.x, y = p.root.y;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.4;
      const v = 120 + Math.random() * 160;
      this.fx.spawn({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: 6 + Math.random() * 9,
        color: i % 4 === 0 ? hi : col, life: 0.5 + Math.random() * 0.3, gravity: 0, shape: 'circle', drag: 3,
      });
    }
  }

  /** The sender's pawn bounces when they emote; a combo makes it jump and sparkle. */
  emoteHop(seat: number, combo = false) {
    const p = this.pawns[seat];
    if (!p || !p.root.visible || p.hopping || this.destroyed) return;
    if (!this.reducedMotion.matches) p.accentMotion(combo ? 'laugh' : 'wink');
    const h = combo ? 60 : 22;
    this.timeline()
      .to(p.body.scale, { x: 1.15, y: 0.85, duration: 0.06 })
      .to(p, { lift: h, duration: combo ? 0.22 : 0.13, ease: 'power2.out' })
      .to(p.body.scale, { x: 0.9, y: 1.12, duration: 0.12 }, '<')
      .to(p, { lift: 0, duration: combo ? 0.35 : 0.25, ease: 'bounce.out' })
      .to(p.body.scale, { x: 1, y: 1, duration: 0.3, ease: 'elastic.out(1.2, 0.4)' }, '<');
    if (combo) {
      gsap.to(p.body, { rotation: `+=${Math.PI * 2}`, duration: 0.5, ease: 'power2.inOut' });
      this.sparkle(p.root.x, p.root.y - 20, SEAT_COLORS[seat], 18);
      this.punch(0.03);
    }
  }

  /** Convert a board-space direction to the screen direction for eye tracking. */
  private screenDir(dx: number, dy: number): [number, number] {
    const r = this.viewRotation;
    // Pupils live inside the counter-rotated body, i.e. in screen space.
    return [dx * Math.cos(r) - dy * Math.sin(r), dx * Math.sin(r) + dy * Math.cos(r)];
  }

  private shake(intensity: number) {
    if (this.destroyed) return;
    const ox = this.root.x, oy = this.root.y;
    const tl = this.timeline({ onComplete: () => this.layout() });
    for (let i = 0; i < 6; i++) {
      const k = intensity * (1 - i / 6);
      tl.to(this.root, { x: ox + (Math.random() - 0.5) * k * 2, y: oy + (Math.random() - 0.5) * k * 2, duration: 0.035 });
    }
    tl.to(this.root, { x: ox, y: oy, duration: 0.05 });
  }

  /** Short zoom punch, used for dramatic moments. */
  punch(amount = 0.04) {
    if (this.destroyed) return;
    const s = this.root.scale.x;
    this.timeline()
      .to(this.root.scale, { x: s * (1 + amount), y: s * (1 + amount), duration: 0.12, ease: 'power2.out' })
      .to(this.root.scale, { x: s, y: s, duration: 0.4, ease: 'elastic.out(1, 0.5)' });
  }

  private dust(x: number, y: number, color: number, n: number) {
    if (this.destroyed) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 60 + Math.random() * 160;
      this.fx.spawn({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6 - 40,
        size: 5 + Math.random() * 7, color, life: 0.45 + Math.random() * 0.3, gravity: 200, shape: 'circle',
      });
    }
  }

  private sparkle(x: number, y: number, color: number, n: number) {
    if (this.destroyed) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 150 + Math.random() * 250;
      this.fx.spawn({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, size: 6 + Math.random() * 6,
        color, life: 0.5 + Math.random() * 0.4, gravity: 300, shape: 'star',
      });
    }
  }

  private poof(seat: number) {
    const p = this.pawns[seat];
    this.dust(p.root.x, p.root.y, 0xdddddd, 24);
    gsap.to(p.root.scale, { x: 0, y: 0, duration: 0.3, ease: 'back.in', onComplete: () => { p.root.visible = false; } });
  }

  /** Confetti across the whole screen and the winner's victory dance. */
  celebrate(winner: number) {
    if (this.destroyed) return;
    const p = this.pawns[winner];
    if (this.state?.formation) {
      for (const pawn of this.pawns) if (won(this.state, pawn.seat)) this.sparkle(pawn.root.x, pawn.root.y, SEAT_COLORS[pawn.seat], 40);
    } else if (p) {
      if (p.theme && this.reducedMotion.matches) {
        p.setMood('happy', 4000);
        return;
      }
      this.dance(p, this.looks[winner]?.dance ?? 'classic');
      this.sparkle(p.root.x, p.root.y, SEAT_COLORS[winner], 40);
    }
    if (!this.reducedMotion.matches) for (const pawn of this.pawns) {
      const victory = this.looks[pawn.seat]?.victory;
      if (!victory || (pawn !== p && !(this.state?.formation && won(this.state, pawn.seat)))) continue;
      const hearts = victory === 'hearts';
      const nova = victory === 'nova' || hearts;
      for (let i = 0; i < 24; i++) {
        const angle = i * Math.PI / 12;
        this.fx.spawn({ x: pawn.root.x + (nova ? 0 : (i - 12) * 6), y: pawn.root.y,
          vx: Math.cos(angle) * (nova ? 160 : 35), vy: nova ? Math.sin(angle) * 160 : -120 - i * 4,
          size: 16, life: 1.1, gravity: 80, spin: 3, shape: hearts && i % 3 ? 'heart' : nova ? 'star' : 'rect',
          color: hearts ? (i % 2 ? 0xff81a8 : 0xf74d76) : nova ? 0xffdc50 : hex(rainbow[i % rainbow.length]) });
      }
    }
    // Everyone else is a bit gutted.
    for (const o of this.pawns) if (o !== p && o.root.visible && !(this.state?.formation && won(this.state, o.seat))) o.setMood('sad', 4000);
    this.punch(0.06);
    const w = this.app.screen.width, h = this.app.screen.height;
    const burst = (delay: number) => window.setTimeout(() => {
      if (this.destroyed || this.pawns[winner] !== p) return;
      sfx.confettiPop();
      for (let i = 0; i < 90; i++) {
        const fromLeft = i % 2 === 0;
        this.screenFx.spawn({
          x: fromLeft ? 0 : w, y: h * 0.75,
          vx: (fromLeft ? 1 : -1) * (200 + Math.random() * 500), vy: -(500 + Math.random() * 700),
          size: 7 + Math.random() * 8, color: SEAT_COLORS[i % 4] ?? 0xffffff,
          life: 2.2 + Math.random(), gravity: 700, shape: 'rect', spin: (Math.random() - 0.5) * 16, drag: 0.6,
        });
      }
    }, delay);
    burst(0); burst(600); burst(1300);
  }

  private dance(p: PawnSprite, id: string) {
    this.victoryDance?.kill();
    p.setMood('happy', isFantasy(id) ? 5000 : 6000);
    if (this.reducedMotion.matches) {
      // Keep the static fantasy finale. Its graphics are owned by this pawn.
      if (isFantasy(id)) danceArt(id, p.slots, COLORS[p.seat]).render({ ...danceTrack(), progress: 1 });
      return;
    }
    const r0 = -this.viewRotation;
    const col = SEAT_COLORS[p.seat];
    const rainbow = [0xff5a5f, 0xffc93c, 0x59d86b, 0x3ec1ff, 0x8f63ff, 0xff6fcf];
    let n = 0;
    const track = danceTrack();
    const art = danceArt(id, p.slots, COLORS[p.seat], false, this.looks[p.seat]?.skin);
    p.hopping = !isFantasy(id);
    const done = () => {
      art.destroy();
      if (p.root.destroyed) return;
      p.hopping = false;
      p.lift = p.sway = 0;
      p.body.rotation = r0;
      p.body.scale.set(1);
      if (jellyDance(id)) p.applyJelly(rest);
    };
    const tl = this.timeline({
      onComplete: done,
      onInterrupt: done,
      onUpdate: () => {
        if (p.root.destroyed) return;
        if (jellyDance(id)) p.applyJelly({ ...track.jelly });
        art.render(track);
      },
    });
    this.victoryDance = tl;
    choreograph(
      tl,
      id,
      p,
      track,
      (cue, i = 0) => {
        switch (cue) {
          case 'magic': {
            const theme = mythicDance(id)!;
            const step = i;
            const side = step === 1 ? -1 : 1;
            if (this.reducedMotion.matches) return;
            for (let i = 0; i < theme.points; i++) {
              const a = (i * 2 * Math.PI) / theme.points + step;
              this.magic.spawn({
                x: p.root.x + p.body.x,
                y: p.root.y + p.body.y,
                vx: 110 * Math.cos(a),
                vy: 100 * Math.sin(a) - 30,
                gravity: 90,
                color: theme.colors[i % 2],
                shape: theme.shape,
                size: 13,
                spin: side * 5,
                life: 0.62,
              });
            }
            break;
          }
          case 'disco': {
            for (let k = 0; k < 6; k++) {
              const a = Math.random() * Math.PI * 2;
              this.fx.spawn({
                x: p.root.x,
                y: p.root.y - 70,
                vx: Math.cos(a) * 220,
                vy: Math.sin(a) * 220,
                size: 9,
                color: rainbow[(i + k) % rainbow.length],
                life: 0.6,
                gravity: 0,
                shape: 'star',
              });
            }
            break;
          }
          case 'spin': {
            if (n++ % 2) return;
            const a = n * 0.7;
            this.fx.spawn({
              x: p.root.x + Math.cos(a) * 44,
              y: p.root.y - p.lift + Math.sin(a) * 14,
              vx: -Math.sin(a) * 120,
              vy: -60,
              size: 7,
              color: n % 4 ? 0xffffff : col,
              life: 0.5,
              gravity: 0,
              shape: 'circle',
            });
            break;
          }
          case 'fire': {
            for (let k = 0; k < 2; k++) {
              this.fx.spawn({
                x: p.root.x + (Math.random() - 0.5) * 24,
                y: p.root.y - p.lift + 30,
                vx: (Math.random() - 0.5) * 80,
                vy: 160 + Math.random() * 120,
                size: 10 + Math.random() * 8,
                color: n++ % 3 ? 0xff7b29 : 0xffd23f,
                life: 0.45,
                gravity: 0,
                shape: 'circle',
              });
            }
            break;
          }
          case 'land':
            sfx.land();
            this.dust(p.root.x, p.root.y + 18, col, 10);
            break;
          case 'slam':
            this.shake(8);
            this.dust(p.root.x, p.root.y + 18, col, 18);
            break;
          case 'jump':
            sfx.jump();
            this.shake(6);
            break;
          case 'burst':
            this.sparkle(p.root.x, p.root.y - 260, col, 30);
            break;
        }
      },
      r0,
    );
  }

  /** Screen position (CSS px, relative to the canvas) of a seat's pawn. */
  pawnScreenPos(seat: number): { x: number; y: number } | null {
    const p = this.pawns[seat];
    if (!p) return null;
    const g = p.root.getGlobalPosition();
    return { x: g.x, y: g.y };
  }

  // ------------------------------------------------------------ input state

  private projected?: GameState;
  private allowWalls = true;
  private readonly plans = new Container();

  highlightPlan(index: number) {
    const badge = this.plans.children.find(child => child.label === 'step-' + index);
    if (!badge || this.reducedMotion.matches) return;
    gsap.fromTo(badge.scale, { x: 1, y: 1 }, {
      x: 1.65, y: 1.65, duration: 0.25, repeat: 3, yoyo: true, overwrite: true,
    });
  }

  private shownSteps: Action[] = [];

  showPlan(seat: number, steps: Action[], start = this.state?.pawns[seat]) {
    // The queue mutates in place, but its individual actions are immutable.
    const previous = this.shownSteps;
    if (previous.length === steps.length && steps.every((step, i) => step === previous[i])) return;
    this.shownSteps = steps.slice();
    clearLayer(this.plans);
    if (!steps.length || !start) return;
    let from = start;
    let first = true;
    const path = this.plans.addChild(new Graphics());
    const color = SEAT_COLORS[seat];
    steps.forEach((step, i) => {
      let x = cellCenter(step.x), y = cellCenter(step.y);
      if (step.type === 'wall') {
        const wall = this.plans.addChild(this.makeWall(step, seat, true));
        wall.alpha = 0.48;
        x = wall.x;
        y = wall.y;
        const edge = wall.addChild(new Graphics());
        if (step.o === 'v') edge.rotation = Math.PI / 2;
        for (let d = -WALL_LEN / 2; d < WALL_LEN / 2; d += 16) {
          edge.moveTo(d, 0).lineTo(d + 9, 0);
        }
        edge.stroke({ width: 4, color: 0xffffff });
      } else {
        const dx = x - cellCenter(from.x), dy = y - cellCenter(from.y);
        const length = Math.hypot(dx, dy);
        for (let d = 18; d < length - 10; d += 18) {
          path.circle(x - dx * d / length, y - dy * d / length, 5).fill(color);
        }
        from = step;
        if (first) {
          const pawn = new PawnSprite(seat, this.looks[seat]?.hat);
          pawn.setWear(this.looks[seat]);
          pawn.root.rotation = -this.viewRotation;
          pawn.root.position.set(x, y);
          pawn.ring.visible = false;
          pawn.root.alpha = 0.45;
          this.plans.addChild(pawn.root);
          if (!this.reducedMotion.matches) gsap.to(pawn.root, { alpha: 0.68, duration: 0.7, repeat: -1, yoyo: true });
          first = false;
          x += 24;
          y += 22;
        }
      }
      const badge = this.plans.addChild(new Graphics().circle(0, 0, 20).fill(0x241452).stroke({ color: 0xffffff, width: 3 }));
      badge.label = 'step-' + i;
      badge.position.set(x, y);
      badge.rotation = -this.viewRotation;
      const label = badge.addChild(new Text({ text: String(i + 1), style: { fontSize: 25, fill: 0xffffff, fontWeight: 'bold' } }));
      label.anchor.set(0.5);
      if (label.width > 34) label.scale.set(34 / label.width);
      if (i >= previous.length && !this.reducedMotion.matches) gsap.from(badge.scale, { x: 0, y: 0, duration: 0.15 });
    });
  }

  setActiveSeat(seat: number | null, projected?: GameState, allowWalls = true) {
    this.projected = projected;
    this.allowWalls = allowWalls;
    this.activeSeat = seat;
    this.pending = null;
    this.clearHover();
    this.onPendingChange(null);
    this.refresh();
  }

  setWallMode(on: boolean) {
    this.wallMode = on;
    this.pending = null;
    this.onPendingChange(null);
    this.clearHover();
    this.refresh();
  }

  rotateWall() {
    this.orient = this.orient === 'h' ? 'v' : 'h';
    sfx.rotate();
    if (this.pending) {
      this.pending = { ...this.pending, o: this.orient };
      this.onPendingChange(this.pending);
      this.showGhost(this.pending);
    } else if (this.hoverWall) {
      this.hoverWall = { ...this.hoverWall, o: this.orient };
      this.showGhost(this.hoverWall);
    }
  }

  /** Confirm the wall previewed on touch devices. */
  confirmPending(start = this.perfStart()) {
    if (!this.pending || this.activeSeat === null || !this.state) return;
    const w = this.pending;
    if (canPlaceWall(this.projected ?? this.state, this.activeSeat, w)) {
      this.markPerfInput(start, 'wall');
      this.pending = null;
      this.onPendingChange(null);
      this.clearHover();
      this.cb.onAction({ type: 'wall', ...w });
    } else {
      this.cb.onInvalid('wall');
      this.flashGhost();
    }
  }

  cancelPending() {
    this.pending = null;
    this.onPendingChange(null);
    this.clearHover();
  }

  // Only live actions and linear replay advance with particles. Seek, sync and undo stay quiet.
  private burstForm(p: PawnSprite, colors: [number, number]) {
    const a = this.viewRotation;
    const x = p.root.x - 42 * Math.sin(a), y = p.root.y - 42 * Math.cos(a);
    if (p.hatId === 'adaptation' && p.form === 3) p.spinWheel('victory');
    const count = p.form === 3 ? 12 : 7;
    for (let i = 0; i < count; i++) {
      const angle = 2 * Math.PI * i / count;
      this.magic.spawn({
        x, y, vx: 82 * Math.cos(angle), vy: 68 * Math.sin(angle) - 16,
        shape: p.hatId === 'worldtree' ? 'rect' : p.hatId === 'butterfly' && i % 2 ? 'circle' : 'star',
        size: 7 + (i % 3) * 2, color: colors[i % 2], spin: i % 2 ? 6 : -6,
        life: 0.48, gravity: 80, drag: 1,
      });
    }
  }

  private refresh(animateForms = false) {
    const s = this.state;
    if (!s || this.destroyed) return;
    this.drawMarks(this.marks);
    clearLayer(this.hints);
    this.legal = [];
    for (let i = 0; i < s.n; i++) {
      const p = this.pawns[i];
      if (!p) continue;
      p.ring.visible = s.winner === null && s.turn === i && !s.out[i];
      if (p.ring.visible) {
        gsap.killTweensOf(p.ring.scale);
        p.ring.scale.set(1);
        gsap.to(p.ring.scale, { x: 1.18, y: 1.18, duration: 0.6, yoyo: true, repeat: -1, ease: 'sine.inOut' });
      }
    }
    // Danger: someone is 1-2 steps from their goal.
    const d = distances(s);
    for (let i = 0; i < s.n; i++) {
      const close = !s.out[i] && s.winner === null && d[i] >= 1 && d[i] <= 2;
      const p = this.pawns[i];
      if (p) p.aura.visible = close;
      const growth = evolution(p?.hatId);
      if (p && growth) {
        const form = evolutionStage(d[i], p.hatId === 'adaptation' ? won(s, i) : s.winner === i);
        const advanced = form > p.form;
        if (form !== p.form) p.setHat(p.hatId, form);
        if (animateForms && advanced && !this.reducedMotion.matches) this.burstForm(p, growth.colors);
      }
      if (close && !this.danger.has(i)) {
        this.danger.add(i);
        this.onDanger(i, d[i]);
      } else if (close && d[i] === 1 && this.danger.has(i) && !this.danger.has(100 + i)) {
        this.danger.add(100 + i);
        this.onDanger(i, 1);
      }
      if (!close) { this.danger.delete(i); this.danger.delete(100 + i); }
    }
    const input = this.projected ?? s;
    if (this.activeSeat === null || input.winner !== null || input.turn !== this.activeSeat || this.busy) return;
    this.legal = pawnMoves(input, this.activeSeat);
    if (this.wallMode) return;
    const col = this.projected ? 0x7945ef : SEAT_COLORS[this.activeSeat];
    for (const m of this.legal) {
      const dot = new Graphics().circle(0, 0, 14).fill({ color: col, alpha: 0.7 });
      dot.circle(0, 0, 22).stroke({ width: 4, color: col, alpha: 0.35 });
      dot.position.set(cellCenter(m.x), cellCenter(m.y));
      dot.scale.set(0);
      gsap.to(dot.scale, { x: 1, y: 1, duration: 0.35, ease: 'back.out(3)', delay: Math.random() * 0.1 });
      this.hints.addChild(dot);
    }
  }

  ping?: (target: Target) => void;
  private marks: Mark[] = [];
  private markLayer = new Container({ eventMode: 'none' });
  private markShapes = this.markLayer.addChild(new Container());
  private markBadges = this.markLayer.addChild(new Container());
  private markNodes = new Map<string, { shape: Container; badge: Container; style: string }>();

  private removeMark(id: string) {
    const node = this.markNodes.get(id);
    if (!node) return;
    for (const part of [node.shape, node.badge]) {
      killTweensDeep(part);
      part.destroy({ children: true });
    }
    this.markNodes.delete(id);
  }

  private makeMark(hint: TeamHint, animate: boolean) {
    const { target: t, seat, inner, number, badgeX, badgeY } = hint;
    const color = SEAT_COLORS[seat];
    const shape = this.markShapes.addChild(new Container());
    const base = shape.addChild(new Graphics());
    const halo = shape.addChild(new Graphics());
    halo.visible = animate;
    if (t.type === 'wall') {
      // A translucent, dashed slot is a suggestion, not a solid placed wall.
      const h = t.o === 'h';
      const width = inner ? 8 : 17;
      base.rotation = halo.rotation = h ? 0 : Math.PI / 2;
      base.roundRect(-82, -width / 2, 164, width, 5)
        .fill({ color: 0x241452, alpha: 0.55 })
        .stroke({ color, width: 4 });
      for (let d = -73; d < 73; d += 19) base.roundRect(d, -2.5, 10, 5, 2.5).fill(0xffffff);
      halo.roundRect(-86, -12, 172, 24, 8).stroke({ color, width: 6, alpha: 0.8 });
    } else {
      const r = (t.type === 'pawn' ? 45 : 26) - (inner ? 10 : 0);
      base.circle(0, 0, r).stroke({ color: 0x241452, width: 10 })
        .circle(0, 0, r).stroke({ color, width: 6 });
      if (t.type === 'move') base.circle(0, 0, 6).fill(color);
      halo.circle(0, 0, r + 5).stroke({ color, width: 6, alpha: 0.8 });
    }
    // Two short waves on arrival. The static outline and badge never blink.
    if (animate) {
      gsap.fromTo(halo, { alpha: 0.95 }, { alpha: 0, duration: 0.8, repeat: 1, repeatDelay: 0.15, ease: 'sine.out',
        onComplete: () => { halo.visible = false; } });
      gsap.fromTo(halo.scale, { x: 1, y: 1 }, {
        x: t.type === 'wall' ? 1.09 : 1.26, y: t.type === 'wall' ? 1.85 : 1.26,
        duration: 0.8, repeat: 1, repeatDelay: 0.15, ease: 'sine.out',
      });
    }
    const badge = this.markBadges.addChild(new Container());
    const disc = badge.addChild(new Graphics().circle(0, 3, 23).fill(0x241452)
      .circle(0, 0, 23).fill(0x241452).stroke({ color: 0xffffff, width: 3 })
      .circle(0, 0, 18.5).stroke({ color, width: 4 }));
    disc.position.set(badgeX, badgeY);
    const label = disc.addChild(new Text({ text: String(number), style: { fontSize: 28, fill: 0xffffff, fontWeight: 'bold' } }));
    label.anchor.set(0.5);
    return { shape, badge };
  }

  drawMarks(marks: Mark[]) {
    this.marks = marks;
    const s = this.state;
    if (this.destroyed) return;
    const hints = s?.formation && s.winner === null ? teamHints(marks, s.pawns) : [];
    const ids = new Set(hints.map(h => h.id));
    for (const id of this.markNodes.keys()) if (!ids.has(id)) this.removeMark(id);
    let index = 0;
    for (const hint of hints) {
      const t = hint.target;
      const pos = t.type === 'pawn' ? s!.pawns[t.seat] : t;
      if (!pos) continue;
      const x = t.type === 'wall' ? cellX(pos.x + 1) - G / 2 : cellCenter(pos.x);
      const y = t.type === 'wall' ? cellX(pos.y + 1) - G / 2 : cellCenter(pos.y);
      const style = [hint.number, hint.inner, hint.badgeX, hint.badgeY].join('/');
      let node = this.markNodes.get(hint.id);
      if (node?.style !== style) {
        const fresh = !node;
        this.removeMark(hint.id);
        node = { ...this.makeMark(hint, fresh && !this.reducedMotion.matches), style };
        this.markNodes.set(hint.id, node);
      }
      node.shape.position.set(x, y);
      node.badge.position.set(x, y);
      node.badge.rotation = -this.viewRotation;
      // Keep the nested target outline above its outer one even after rebuilding a badge.
      this.markShapes.setChildIndex(node.shape, index);
      this.markBadges.setChildIndex(node.badge, index++);
    }
  }

  private boardPoint(e: FederatedPointerEvent) {
    return this.root.toLocal(e.global);
  }

  /** Nearest wall anchor to a board point. */
  private anchorAt(px: number, py: number, o: Orientation): Wall {
    const ax = Math.round((px - PAD + G / 2) / STEP) - 1;
    const ay = Math.round((py - PAD + G / 2) / STEP) - 1;
    // For a horizontal wall the anchor is the left cell; centre the wall on the pointer.
    const cx = o === 'h' ? Math.floor((px - PAD - C / 2) / STEP) : ax;
    const cy = o === 'v' ? Math.floor((py - PAD - C / 2) / STEP) : ay;
    return {
      x: Math.max(0, Math.min(WSIZE - 1, cx)),
      y: Math.max(0, Math.min(WSIZE - 1, cy)),
      o,
    };
  }

  /** Which groove (if any) a board point sits in. */
  private grooveAt(px: number, py: number): Orientation | null {
    const lx = px - PAD, ly = py - PAD;
    if (lx < 0 || ly < 0 || lx > BOARD - 2 * PAD || ly > BOARD - 2 * PAD) return null;
    const inV = lx % STEP > C - 4; // between columns
    const inH = ly % STEP > C - 4; // between rows
    if (inV && inH) return this.orient;
    if (inH) return 'h';
    if (inV) return 'v';
    return null;
  }

  private cellAt(px: number, py: number): Pos | null {
    const x = Math.floor((px - PAD) / STEP), y = Math.floor((py - PAD) / STEP);
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return null;
    return { x, y };
  }

  private canInteract() {
    return this.activeSeat !== null && !this.busy && (this.projected ?? this.state)?.winner === null
      && (this.projected ?? this.state)?.turn === this.activeSeat;
  }

  private onPointerMove(e: FederatedPointerEvent) {
    if (this.ping) return;
    if (!this.canInteract() || this.pending) return;
    if (e.pointerType === 'touch' && !this.wallMode) return;
    const p = this.boardPoint(e);
    const groove = this.wallMode ? this.orient : this.grooveAt(p.x, p.y);
    const s = this.projected ?? this.state!;
    if (this.allowWalls && groove && s.wallsLeft[this.activeSeat!] > 0) {
      if (!this.wallMode) this.orient = groove;
      const w = this.anchorAt(p.x, p.y, groove);
      if (!this.hoverWall || w.x !== this.hoverWall.x || w.y !== this.hoverWall.y || w.o !== this.hoverWall.o) {
        this.hoverWall = w;
        this.showGhost(w);
      }
      this.hoverCell = null;
      this.ghostPawn.visible = false;
      this.app.canvas.style.cursor = 'pointer';
      return;
    }
    this.hoverWall = null;
    this.ghost.visible = false;
    const c = this.cellAt(p.x, p.y);
    const legal = c && this.legal.some((m) => m.x === c.x && m.y === c.y);
    if (legal && (!this.hoverCell || this.hoverCell.x !== c.x || this.hoverCell.y !== c.y)) {
      this.hoverCell = c;
      this.ghostPawn.clear();
      this.ghostPawn.roundRect(-30, -30, 60, 60, 26).fill({ color: SEAT_COLORS[this.activeSeat!], alpha: 0.35 });
      this.ghostPawn.position.set(cellCenter(c.x), cellCenter(c.y));
      this.ghostPawn.visible = true;
      sfx.hover();
    } else if (!legal) {
      this.hoverCell = null;
      this.ghostPawn.visible = false;
    }
    this.app.canvas.style.cursor = legal ? 'pointer' : 'default';
  }

  private onPointerDown(e: FederatedPointerEvent) {
    if (this.ping) {
      if (e.button === 2 || !this.state || this.busy) return;
      const { x, y } = this.boardPoint(e), cell = this.cellAt(x, y);
      if (!cell) return;
      const o = this.grooveAt(x, y);
      const seat = this.state.pawns.findIndex((p, i) => !this.state!.out[i] && p.x === cell.x && p.y === cell.y);
      this.ping(o ? { type: 'wall', ...this.anchorAt(x, y, o) } : seat >= 0 ? { type: 'pawn', seat } : { type: 'move', ...cell });
      return;
    }
    if (!this.canInteract()) return;
    if (e.button === 2) return;
    const perfStart = this.perfStart();
    const p = this.boardPoint(e);
    const s = this.projected ?? this.state!;
    const seat = this.activeSeat!;
    const touch = e.pointerType !== 'mouse';

    const groove = this.wallMode ? this.orient : (touch ? null : this.grooveAt(p.x, p.y));
    if (groove) {
      if (!this.allowWalls) return;
      if (s.wallsLeft[seat] <= 0) { this.cb.onInvalid('wall'); return; }
      if (!this.wallMode) this.orient = groove;
      const w = this.anchorAt(p.x, p.y, groove);
      if (this.cb.onPlanTarget?.({ type: 'wall', ...w })) return;
      if (touch) {
        // First tap previews, tapping the same spot again places it.
        if (this.pending && this.pending.x === w.x && this.pending.y === w.y && this.pending.o === w.o) {
          this.confirmPending(perfStart);
        } else {
          this.markPerfInput(perfStart, 'wall_preview');
          this.pending = w;
          this.onPendingChange(w);
          this.showGhost(w);
          sfx.select();
        }
        return;
      }
      if (canPlaceWall(s, seat, w)) {
        this.markPerfInput(perfStart, 'wall');
        this.clearHover();
        this.cb.onAction({ type: 'wall', ...w });
      } else {
        this.cb.onInvalid('wall');
        this.flashGhost();
      }
      return;
    }
    const c = this.cellAt(p.x, p.y);
    if (!c) return;
    if (this.cb.onPlanTarget?.({ type: 'move', x: c.x, y: c.y })) return;
    if (this.legal.some((m) => m.x === c.x && m.y === c.y)) {
      this.markPerfInput(perfStart, 'move');
      this.clearHover();
      this.cb.onAction({ type: 'move', x: c.x, y: c.y });
    } else if (!(s.pawns[seat].x === c.x && s.pawns[seat].y === c.y)) {
      this.cb.onInvalid('move');
      const pw = this.pawns[seat];
      gsap.fromTo(pw.body, { x: -6 }, { x: 0, duration: 0.3, ease: 'elastic.out(1, 0.2)' });
    }
  }

  private showGhost(w: Wall) {
    const s = this.projected ?? this.state!;
    const ok = this.activeSeat !== null && canPlaceWall(s, this.activeSeat, w);
    const g = this.ghost;
    gsap.killTweensOf(g, 'alpha');
    g.alpha = 1;
    g.clear();
    const len = C * 2 + G, th = G - 2;
    const col = ok ? 0x4be37a : 0xff4d4d;
    if (w.o === 'h') {
      g.roundRect(-len / 2, -th / 2, len, th, th / 2).fill({ color: col, alpha: 0.75 });
      g.position.set(cellX(w.x) + len / 2, cellX(w.y + 1) - G / 2);
    } else {
      g.roundRect(-th / 2, -len / 2, th, len, th / 2).fill({ color: col, alpha: 0.75 });
      g.position.set(cellX(w.x + 1) - G / 2, cellX(w.y) + len / 2);
    }
    g.visible = true;
    g.scale.set(0.85);
    gsap.to(g.scale, { x: 1, y: 1, duration: 0.18, ease: 'back.out(3)' });
  }

  private flashGhost() {
    if (!this.ghost.visible) return;
    gsap.killTweensOf(this.ghost, 'alpha');
    gsap.fromTo(this.ghost, { alpha: 1 }, { alpha: 0.2, duration: 0.08, repeat: 3, yoyo: true });
  }

  private clearHover() {
    this.hoverWall = null;
    this.hoverCell = null;
    if (!this.pending) this.ghost.visible = false;
    this.ghostPawn.visible = false;
    if (this.app.canvas) this.app.canvas.style.cursor = 'default';
  }

  private tick(dms: number) {
    const dt = dms / 1000;
    const t = performance.now() / 1000;
    for (const wall of this.wallSprites.values()) {
      const light = wall.children[2];
      if (light?.label === 'magma') light.alpha = this.reducedMotion.matches ? 0.7 : 0.65 + 0.35 * Math.sin(t * 4);
    }
    for (const p of this.pawns) {
      const active = this.state?.turn === p.seat && this.state?.winner === null;
      if (p.hatId === 'adaptation') {
        const lost = this.state && (this.state.out[p.seat] || (this.state.winner !== null && !won(this.state, p.seat)));
        p.hat.alpha = lost ? 0.42 : 1;
        const still = lost || this.reducedMotion.matches || p.hopping;
        p.hat.y = wheelY * 0.9 + (still ? 0 : 1.7 * Math.sin(t * 3 + p.bobPhase));
      } else if (evolution(p.hatId)?.forms) {
        const wave = this.reducedMotion.matches || p.hopping ? 0 : Math.sin(t * 3 + p.bobPhase);
        p.hat.scale.x = 0.9 - (p.hatId === 'butterfly' && p.form >= 2 ? Math.abs(wave) * 0.18 : 0);
        p.hat.rotation = wave * (p.hatId === 'genesis' ? 0.12 : 0.035);
        p.hat.y = p.hatId === 'worldtree' ? 0 : -2 * Math.abs(wave);
      } else if (p.hatId === 'dragon') {
        const phase = t * 3 + p.bobPhase;
        const still = this.reducedMotion.matches || p.hopping;
        p.hat.rotation = still ? 0 : Math.sin(phase) * (p.form ? 0.035 : 0.09);
        p.hat.y = still ? 0 : -Math.abs(Math.sin(phase)) * (p.form === 2 ? 5 : 1);
      }
      if (p.moon.visible) {
        const a = this.reducedMotion.matches ? 0 : t * 2 + p.bobPhase;
        p.moon.position.set(29 * Math.cos(a), -45 + 8 * Math.sin(a));
        p.moon.scale.set(0.84 + 0.16 * Math.sin(a));
      }
      if (p.reactionUntil && t * 1000 >= p.reactionUntil) p.setHat(p.hatId, p.form);
      const animate = !this.reducedMotion.matches;
      const look = this.looks[p.seat];
      const signature = look?.dance === 'levitate' || look?.dance === 'crosscut';
      p.animateWear(t, animate, this.effects.aura && !p.aura.visible && (!p.hopping || (signature && !p.moving)));
      p.updateJelly(t * 1000, animate);
      const showAura = !look?.aura && this.effects.aura && !p.aura.visible && !p.hopping;
      p.glow.visible = showAura && !p.theme;
      p.sigil.visible = showAura && !!p.theme;
      if (p.sigil.visible) p.sigil.rotation = animate ? t * 0.85 : 0;
      if (p.glow.visible) p.glow.alpha = animate ? 0.75 + 0.2 * Math.sin(t * 3) : 0.8;
      if (animate && this.effects.trails && p.moving && t >= p.nextTrail) {
        p.nextTrail = t + 0.045;
        const trail = look?.trail;
        if (trail === 'paws' || trail === 'cotton') {
          const paw = trail === 'paws';
          this.trails.spawn({ x: p.root.x, y: p.root.y, vx: 0, vy: paw ? 0 : -18, gravity: 0,
            shape: paw ? 'paw' : 'cloud', size: paw ? 18 : 24, life: 0.45,
            color: paw ? 0xff81a8 : [0xff81a8, 0xc9a2ff, 0x70e3bc, 0xfff5df][p.trailIndex++ % 4] });
        } else if (trail) {
          const echo = trail === 'echo';
          this.trails.spawn({ x: p.root.x, y: p.root.y, vx: 0, vy: echo ? 0 : -18, gravity: 0,
            shape: echo ? 'circle' : 'star', size: echo ? 48 : 14, opacity: echo ? 0.26 : 1, spin: 3, life: 0.36,
            color: echo ? SEAT_COLORS[p.seat] : trail === 'dust' ? 0xffdc50 : hex(rainbow[p.trailIndex++ % rainbow.length]) });
        } else this.trails.spawn({ x: p.root.x, y: p.root.y, vx: 0, vy: -18, gravity: 0,
          shape: p.theme?.shape ?? 'star', size: 13, spin: 3, life: 0.36,
          color: p.theme?.colors[p.trailIndex++ % 2] ?? SEAT_COLORS[p.seat] });
      }
      const bob = p.hopping ? 0 : Math.sin(t * (active ? 6 : 2.5) + p.bobPhase) * (active ? 5 : 2.5);
      // Lift and bob are along the screen's up direction, so undo the board rotation.
      const up = -(p.lift + Math.max(0, bob));
      const r = this.viewRotation;
      p.body.x = Math.sin(r) * up + Math.cos(r) * p.sway;
      p.body.y = Math.cos(r) * up - Math.sin(r) * p.sway;
      p.updateShadow(animate ? -up : 0);
      if (p.aura.visible) {
        p.aura.scale.set(1 + Math.sin(t * 8) * 0.12);
        if (Math.random() < 0.25) {
          this.fx.spawn({
            x: p.root.x + (Math.random() - 0.5) * 50, y: p.root.y + 10,
            vx: 0, vy: -60 - Math.random() * 60, size: 5 + Math.random() * 5,
            color: Math.random() < 0.5 ? 0xff7b29 : 0xffd23f, life: 0.6, gravity: -40, shape: 'circle',
          });
        }
      }
    }
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0 && this.pawns.length) {
      this.pawns[Math.floor(Math.random() * this.pawns.length)].blink();
      this.blinkTimer = 0.8 + Math.random() * 2;
    }
    this.magic.update(dt);
    this.trails.update(dt);
    this.fx.update(dt);
    this.screenFx.update(dt);
  }
}
