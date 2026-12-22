// Lightweight, browser-independent aggregates for gameplay performance RUM.
// Neither this module nor its callers transmit individual frame samples.
export const WINDOW_MS = 60_000;
export const MAX_OPERATION_GROUPS = 16;

export type PerfScene = 'menu' | 'lobby' | 'game' | 'replay' | 'other';
export interface PerfContext {
  mode?: string;
  players?: number;
  difficulty?: string;
}
export type PerfOperation = 'bot' | 'input_render' | 'action_ack' | 'animation';
export interface OperationMeta extends PerfContext {
  execution?: string;
  action?: string;
}
export interface BoardMeta {
  resolution: number;
  antialias: boolean;
  preserveDrawingBuffer: boolean;
  targetFps: number | null;
  renderer: string;
}
export type BoardPhase = 'playing' | 'finished' | 'initializing';
export interface BoardTelemetry {
  ready(meta: BoardMeta): void;
  frame(now: number, phase?: BoardPhase): void;
  contextLost(): void;
  contextRestored(): void;
  destroy(): void;
}
type Event = 'perf_window' | 'perf_interaction' | 'perf_bot' | 'perf_lifecycle' | 'perf_session';
type Props = Record<string, boolean | number | string | null | undefined>;
type Reason = 'interval' | 'scene' | 'phase' | 'board' | 'background' | 'pagehide';
type Lifecycle = 'board_ready' | 'board_destroyed' | 'context_lost' | 'context_restored' | 'foreground' | 'background';

const MODES = ['online', 'bot', 'hotseat', 'spectate', 'quick', 'friends', 'replay', 'local', 'unknown'];
const DIFFICULTIES = ['easy', 'medium', 'hard', 'champion', 'mixed', 'unknown'];
const ACTIONS = ['move', 'wall', 'wall_preview', 'undo', 'pass', 'other'];
const EXECUTIONS = ['main_thread', 'worker', 'main_thread_fallback', 'unknown'];
const RENDERERS = ['webgl', 'webgl2', 'webgpu', 'canvas', 'unknown'];
const oneOf = (value: string | undefined, choices: string[]): string | undefined =>
  value === undefined ? undefined : choices.includes(value) ? value : 'unknown';

export function cleanContext(meta: PerfContext): PerfContext {
  return {
    mode: oneOf(meta.mode, MODES),
    players: meta.players === 2 || meta.players === 4 ? meta.players : undefined,
    difficulty: oneOf(meta.difficulty, DIFFICULTIES),
  };
}

export function sampleRate(value: string | undefined, fallback: number): number {
  if (!value?.trim()) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
}

const DRAW_KEY = 'qp.perf.draw.v1';
export function sampleTab(rate: number, storage: Pick<Storage, 'getItem' | 'setItem'> | null, random = Math.random): boolean {
  if (rate <= 0) return false;
  try {
    const saved = storage?.getItem(DRAW_KEY);
    if (saved != null && saved !== '') {
      const n = Number(saved);
      if (Number.isFinite(n) && n >= 0 && n < 1) return n < rate;
    }
  } catch { /* restricted browser storage */ }
  const draw = random();
  try { storage?.setItem(DRAW_KEY, String(draw)); } catch { /* stable for the document instead */ }
  return draw < rate;
}

export function deviceInfo(ua: string, platform: string, touchPoints: number) {
  // iPadOS can send a desktop Mac UA. In that case we deliberately leave OS version unknown.
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Mac/i.test(platform) && touchPoints > 1);
  const android = /Android/i.test(ua);
  const os = ios ? ua.match(/(?:CPU (?:iPhone )?OS|iPhone OS) (\d+)/i)
    : android ? ua.match(/Android (\d+)/i) : null;
  const chrome = ua.match(/(?:CriOS|Chrome|Chromium|EdgiOS|EdgA|Edg|OPiOS|OPR)\/(\d+)/i);
  const firefox = ua.match(/(?:FxiOS|Firefox)\/(\d+)/i);
  const safari = /Safari\//i.test(ua) ? ua.match(/Version\/(\d+)/i) : null;
  return {
    platform: ios ? 'ios' : android ? 'android' : /Win|Mac|Linux/i.test(platform) ? 'desktop' : 'other',
    os_major: os ? Number(os[1]) : null,
    browser_family: chrome ? 'chromium' : firefox ? 'firefox' : safari ? 'safari' : 'other',
    browser_major: chrome || firefox || safari ? Number((chrome ?? firefox ?? safari)![1]) : null,
  };
}

const round = (n: number) => Math.round(n * 10) / 10;
const MAX_DURATION_MS = 120_000;
// Bounded histogram: 1ms bins through 100ms, then 10ms through 1s,
// 100ms through 10s, then 1s through 120s. Percentiles are upper-bin estimates.
function bin(value: number): number {
  if (value <= 100) return Math.ceil(value);
  if (value <= 1_000) return 100 + Math.ceil((value - 100) / 10);
  if (value <= 10_000) return 190 + Math.ceil((value - 1_000) / 100);
  return 280 + Math.ceil((value - 10_000) / 1_000);
}
function upper(index: number): number {
  if (index <= 100) return index;
  if (index <= 190) return 100 + (index - 100) * 10;
  if (index <= 280) return 1_000 + (index - 190) * 100;
  return 10_000 + (index - 280) * 1_000;
}

export class Durations {
  private readonly bins = new Uint32Array(391);
  count = 0;
  sum = 0;
  max = 0;
  slow = 0;
  add(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0 || ms > MAX_DURATION_MS) return;
    this.bins[bin(ms)]++;
    this.count++;
    this.sum += ms;
    this.max = Math.max(this.max, ms);
    if (ms > 50) this.slow++;
  }
  percentile(q: number): number | null {
    if (!this.count) return null;
    const rank = Math.max(1, Math.ceil(q * this.count));
    let seen = 0;
    for (let i = 0; i < this.bins.length; i++) {
      seen += this.bins[i];
      if (seen >= rank) return upper(i);
    }
    return null;
  }
  reset(): void {
    this.bins.fill(0);
    this.count = this.sum = this.max = this.slow = 0;
  }
}

interface Board {
  visible: boolean;
  checkAt: number;
  isVisible: () => boolean;
  meta: BoardMeta | null;
}
interface Operation {
  kind: PerfOperation;
  meta: OperationMeta;
  stats: Durations;
}
interface Dependencies {
  now(): number;
  emit(event: Event, props: Props): void;
  recording(): boolean | null;
  device: Props;
  foreground: boolean;
}

// Cap individual event families, allowing session summaries even after many board changes.
// This is a per-document budget (reload starts a new bounded document).
const EVENT_LIMITS: Record<Event, number> = {
  perf_window: 60,
  perf_interaction: 48,
  perf_bot: 24,
  perf_lifecycle: 48,
  perf_session: 12,
};

export class PerformanceCollector {
  private scene: PerfScene = 'other';
  private context: PerfContext = {};
  private foreground: boolean;
  private segmentIndex = 0;
  private epoch = 0;
  private readonly start: number;
  private windowStart: number;
  private segmentStart: number;
  private sceneStart: number;
  private recordingStart: boolean | null;
  private readonly boards = new Set<Board>();
  private primary: Board | null = null;
  private primaryMeta: BoardMeta | null = null;
  private primaryPhase: BoardPhase | null = null;
  private previousFrame: number | null = null;
  private readonly frames = new Durations();
  private renders = 0;
  private hiddenRenders = 0;
  private boardsPeak = 0;
  private boardsVisiblePeak = 0;
  private readonly operations = new Map<string, Operation>();
  private droppedOperations = 0;
  private segmentWindows = 0;
  private segmentSlowWindows = 0;
  private segmentFrames = 0;
  private segmentSlow = 0;
  private segmentActiveMs = 0;
  private readonly emitted: Partial<Record<Event, number>> = {};

  constructor(private readonly deps: Dependencies) {
    this.start = this.windowStart = this.segmentStart = this.sceneStart = deps.now();
    this.foreground = deps.foreground;
    this.recordingStart = this.readRecording();
  }

  getScene(): { scene: PerfScene; context: PerfContext } {
    return { scene: this.scene, context: { ...this.context } };
  }

  getEpoch(): number { return this.epoch; }

  setScene(scene: PerfScene, meta: PerfContext = {}): void {
    const context = cleanContext(meta);
    if (scene === this.scene && context.mode === this.context.mode &&
        context.players === this.context.players && context.difficulty === this.context.difficulty) return;
    const now = this.deps.now();
    this.flush('scene', now);
    this.scene = scene;
    this.epoch++;
    this.sceneStart = now;
    this.context = context;
    this.previousFrame = null;
    this.primary = null;
    this.primaryMeta = null;
    this.primaryPhase = null;
    this.refreshVisibility(now);
  }

  setForeground(visible: boolean, reason: 'background' | 'pagehide' = 'background'): void {
    if (visible === this.foreground) return;
    this.epoch++;
    const now = this.deps.now();
    if (!visible) {
      this.flush(reason, now);
      this.lifecycle('background', now);
      this.send('perf_session', {
        ...this.common(now),
        segment_active_ms: round(this.segmentActiveMs),
        segment_windows: this.segmentWindows,
        segment_slow_windows: this.segmentSlowWindows,
        segment_frame_count: this.segmentFrames,
        segment_slow_frame_count: this.segmentSlow,
        reason,
      });
      this.foreground = false;
      this.previousFrame = null;
      this.primary = null;
      this.primaryMeta = null;
      this.primaryPhase = null;
      return;
    }
    this.foreground = true;
    this.segmentIndex++;
    this.segmentStart = now;
    this.segmentWindows = this.segmentSlowWindows = this.segmentFrames = this.segmentSlow = this.segmentActiveMs = 0;
    this.resetWindow(now);
    this.refreshVisibility(now);
    this.lifecycle('foreground', now);
  }

  board(isVisible: () => boolean): BoardTelemetry {
    const b: Board = { visible: false, checkAt: 0, isVisible, meta: null };
    let destroyed = false;
    return {
      ready: (meta) => {
        if (destroyed || b.meta) return;
        b.meta = { ...meta, renderer: oneOf(meta.renderer.toLowerCase(), RENDERERS) ?? 'unknown' };
        const now = this.deps.now();
        this.boards.add(b);
        this.boardsPeak = Math.max(this.boardsPeak, this.boards.size);
        this.refreshVisibility(now);
        this.lifecycle('board_ready', now, b);
      },
      frame: (now, phase) => this.onFrame(b, now, phase),
      contextLost: () => {
        if (destroyed || !b.meta) return;
        const now = this.deps.now();
        if (this.primary === b) {
          this.flush('board', now);
          this.primary = null;
          this.previousFrame = null;
          this.primaryMeta = null;
          this.primaryPhase = null;
        }
        this.lifecycle('context_lost', now, b);
      },
      contextRestored: () => {
        if (destroyed || !b.meta) return;
        if (this.primary === b) this.previousFrame = null;
        this.lifecycle('context_restored', this.deps.now(), b);
      },
      destroy: () => {
        if (destroyed) return;
        destroyed = true;
        if (!this.boards.has(b)) return;
        const now = this.deps.now();
        const wasPrimary = this.primary === b;
        if (wasPrimary) {
          this.flush('board', now);
          this.primary = null;
          this.previousFrame = null;
          this.primaryMeta = null;
          this.primaryPhase = null;
        }
        this.boards.delete(b);
        if (wasPrimary) {
          this.boardsPeak = this.boards.size;
          this.boardsVisiblePeak = this.visibleBoardCount();
        }
        this.lifecycle('board_destroyed', now, b);
      },
    };
  }

  operation(kind: PerfOperation, ms: number, meta: OperationMeta = {}): void {
    if (!this.foreground || !Number.isFinite(ms) || ms < 0 || ms > MAX_DURATION_MS) return;
    // Discard work that started in a previous foreground segment or scene.
    if (ms > this.deps.now() - Math.max(this.segmentStart, this.sceneStart)) return;
    const safe: OperationMeta = {
      ...cleanContext(meta),
      execution: oneOf(meta.execution, EXECUTIONS),
      action: oneOf(meta.action, ACTIONS),
    };
    const key = JSON.stringify([kind, safe.mode, safe.players, safe.difficulty, safe.execution, safe.action]);
    let op = this.operations.get(key);
    if (!op) {
      if (this.operations.size >= MAX_OPERATION_GROUPS) {
        this.droppedOperations++;
        return;
      }
      op = { kind, meta: safe, stats: new Durations() };
      this.operations.set(key, op);
    }
    op.stats.add(ms);
  }

  flush(reason: Reason = 'interval', now = this.deps.now()): void {
    if (!this.foreground) return;
    const duration = Math.max(0, now - this.windowStart);
    const hasData = duration >= 1_000 || this.renders > 0 || this.operations.size > 0;
    if (hasData) {
      const common = this.common(now);
      const s = this.frames;
      this.segmentWindows++;
      if (s.slow > 0) this.segmentSlowWindows++;
      this.segmentFrames += s.count;
      this.segmentSlow += s.slow;
      this.send('perf_window', {
        ...common,
        ...this.metaProps(this.primaryMeta),
        reason,
        window_ms: round(duration),
        recording_active_start: this.recordingStart,
        frame_count: s.count,
        frame_gap_sum_ms: round(s.sum),
        frame_gap_p50_ms: s.percentile(0.5),
        frame_gap_p95_ms: s.percentile(0.95),
        frame_gap_max_ms: s.count ? round(s.max) : null,
        slow_frame_count: s.slow,
        fps: s.sum > 0 ? round(s.count * 1_000 / s.sum) : null,
        render_count: this.renders,
        hidden_render_count: this.hiddenRenders,
        boards_live: this.boards.size,
        boards_visible: this.visibleBoardCount(),
        boards_peak: this.boardsPeak,
        boards_visible_peak: this.boardsVisiblePeak,
        dropped_operations: this.droppedOperations,
      });
      for (const op of this.operations.values()) {
        const stats = op.stats;
        this.send(op.kind === 'bot' ? 'perf_bot' : 'perf_interaction', {
          ...common,
          mode: op.meta.mode ?? common.mode,
          players: op.meta.players ?? common.players,
          difficulty: op.meta.difficulty ?? common.difficulty,
          execution: op.meta.execution,
          action: op.meta.action,
          operation: op.kind,
          window_ms: round(duration),
          operation_count: stats.count,
          duration_p50_ms: stats.percentile(0.5),
          duration_p95_ms: stats.percentile(0.95),
          duration_avg_ms: round(stats.sum / stats.count),
          duration_max_ms: round(stats.max),
        });
      }
    }
    this.segmentActiveMs += duration;
    this.resetWindow(now);
  }

  private resetWindow(now: number): void {
    this.windowStart = now;
    this.recordingStart = this.readRecording();
    this.frames.reset();
    this.renders = this.hiddenRenders = this.droppedOperations = 0;
    this.boardsPeak = this.boards.size;
    this.boardsVisiblePeak = this.visibleBoardCount();
    this.operations.clear();
    this.primaryMeta = this.primary?.meta ?? null;
    if (!this.primary) this.primaryPhase = null;
  }

  private onFrame(b: Board, now: number, phase?: BoardPhase): void {
    if (!this.foreground || !this.boards.has(b) || !Number.isFinite(now)) return;
    // A resize, replay overlay or detached board can be detected without expensive
    // geometry/style reads on every tick. Scene changes invalidate this cache immediately.
    if (now >= b.checkAt) this.refreshVisibility(now);
    if (!b.visible) {
      this.renders++;
      this.hiddenRenders++;
      if (this.primary === b) {
        this.primary = null;
        this.previousFrame = null;
      }
      return;
    }
    if (!this.primary || !this.primary.visible) {
      // A replacement board must not mix its renderer/profile with old primary data.
      if (this.primaryMeta && this.frames.count > 0) this.flush('board', now);
      this.primary = b;
      this.primaryMeta = b.meta;
      this.primaryPhase = phase ?? null;
      this.previousFrame = null;
    } else if (b === this.primary && this.primaryPhase !== (phase ?? null)) {
      this.flush('phase', now);
      this.primaryPhase = phase ?? null;
      this.previousFrame = null;
    }
    this.renders++;
    if (b !== this.primary) return;
    if (this.previousFrame !== null && now > this.previousFrame) this.frames.add(now - this.previousFrame);
    this.previousFrame = now;
  }

  private refreshVisibility(now: number): void {
    for (const b of this.boards) {
      try { b.visible = b.isVisible(); } catch { b.visible = false; }
      b.checkAt = now + 500;
    }
    this.boardsVisiblePeak = Math.max(this.boardsVisiblePeak, this.visibleBoardCount());
    if (this.primary && !this.primary.visible) {
      this.primary = null;
      this.previousFrame = null;
    }
  }

  private visibleBoardCount(): number {
    let count = 0;
    for (const b of this.boards) if (b.visible) count++;
    return count;
  }

  private common(now: number): Props {
    return {
      ...this.deps.device,
      perf_schema: 1,
      profile: 'baseline',
      scene: this.scene,
      phase: this.primaryPhase,
      mode: this.context.mode,
      players: this.context.players,
      difficulty: this.context.difficulty,
      elapsed_ms: round(Math.max(0, now - this.start)),
      segment_elapsed_ms: round(Math.max(0, now - this.segmentStart)),
      scene_elapsed_ms: round(Math.max(0, now - this.sceneStart)),
      segment_index: this.segmentIndex,
      recording_active: this.readRecording(),
    };
  }

  private readRecording(): boolean | null {
    try { return this.deps.recording(); } catch { return null; }
  }

  private metaProps(meta: BoardMeta | null): Props {
    return {
      resolution: meta?.resolution ?? null,
      antialias: meta?.antialias ?? null,
      preserve_drawing_buffer: meta?.preserveDrawingBuffer ?? null,
      target_fps: meta?.targetFps ?? null,
      renderer: meta?.renderer ?? null,
    };
  }

  private lifecycle(kind: Lifecycle, now: number, board?: Board): void {
    this.send('perf_lifecycle', {
      ...this.common(now),
      ...this.metaProps(board?.meta ?? null),
      kind,
      boards_live: this.boards.size,
      boards_visible: this.visibleBoardCount(),
    });
  }

  private send(event: Event, props: Props): void {
    const count = this.emitted[event] ?? 0;
    if (count >= EVENT_LIMITS[event]) return;
    this.emitted[event] = count + 1;
    try { this.deps.emit(event, props); } catch { /* telemetry cannot break play */ }
  }
}
