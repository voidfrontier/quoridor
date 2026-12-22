// Production RUM for the existing PostHog integration. Sampling does not change
// captureCanvas, gameplay, rendering quality, or the actual session replay policy.
import { analyticsEnabled, displayMode, sessionRecordingActive, track } from '../analytics';
import {
  cleanContext, deviceInfo, PerformanceCollector, sampleRate, sampleTab, WINDOW_MS,
  type BoardTelemetry, type OperationMeta, type PerfContext, type PerfOperation, type PerfScene,
} from './collector';

export type { BoardTelemetry, PerfContext, PerfScene } from './collector';

let collector: PerformanceCollector | null = null;
let initialized = false;
let currentScene: { scene: PerfScene; context: PerfContext } = { scene: 'other', context: {} };

export function initPerformanceTelemetry(): void {
  if (initialized || !analyticsEnabled || typeof window === 'undefined' || typeof document === 'undefined') return;
  initialized = true;
  let c: PerformanceCollector;
  try {
    const device = deviceInfo(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
    const rate = device.platform === 'ios'
      ? sampleRate(import.meta.env.VITE_PERF_SAMPLE_IOS, 1)
      : sampleRate(import.meta.env.VITE_PERF_SAMPLE_OTHER, 0.1);
    let storage: Storage | null = null;
    try { storage = window.sessionStorage; } catch { /* private/restricted storage */ }
    if (!sampleTab(rate, storage)) return;
    c = new PerformanceCollector({
      now: () => performance.now(),
      emit: (event, props) => track(event, props),
      recording: sessionRecordingActive,
      device: { ...device, display_mode: displayMode(), sample_rate: rate },
      foreground: !document.hidden,
    });
  } catch { return; /* performance measurement must never stop game startup */ }
  collector = c;
  c.setScene(currentScene.scene, currentScene.context);

  // A single low-rate timer also covers menu/lobby windows without a render loop.
  // There are no extra rAF callbacks; a hidden page has no telemetry timer at all.
  let timer: number | undefined;
  const stopTimer = () => {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
  };
  const schedule = () => {
    if (timer !== undefined || document.hidden) return;
    timer = window.setTimeout(() => {
      timer = undefined;
      if (document.hidden) return;
      c.flush();
      schedule();
    }, WINDOW_MS);
  };
  const syncVisibility = () => {
    if (document.hidden) {
      stopTimer();
      c.setForeground(false);
    } else {
      c.setForeground(true);
      schedule();
    }
  };
  document.addEventListener('visibilitychange', syncVisibility);
  window.addEventListener('pagehide', () => {
    stopTimer();
    c.setForeground(false, 'pagehide');
  });
  window.addEventListener('pageshow', syncVisibility);
  schedule();
}

export function perfEnabled(): boolean {
  return collector !== null;
}

/** Timing marks can reject work that spans a scene or visibility change. */
export function perfEpoch(): number {
  return collector?.getEpoch() ?? 0;
}

export function setPerfScene(scene: PerfScene, context: PerfContext = {}): void {
  currentScene = { scene, context: cleanContext(context) };
  collector?.setScene(scene, currentScene.context);
}

export function getPerfScene(): { scene: PerfScene; context: PerfContext } {
  return { scene: currentScene.scene, context: { ...currentScene.context } };
}

const disabledBoard: BoardTelemetry = {
  ready() {},
  frame() {},
  contextLost() {},
  contextRestored() {},
  destroy() {},
};

export function createBoardTelemetry(host: HTMLElement): BoardTelemetry {
  if (!perfEnabled() || !collector) return disabledBoard;
  // The game and replay viewer explicitly set hidden on their shared screen roots.
  // Avoid layout/style reads per frame. The collector caches this DOM check for 500ms.
  return collector.board(() => host.isConnected && !host.closest('[hidden]'));
}

export function recordPerfOperation(kind: PerfOperation, durationMs: number, meta: OperationMeta = {}): void {
  collector?.operation(kind, durationMs, meta);
}
