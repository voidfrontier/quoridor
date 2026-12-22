import { describe, expect, it } from 'vitest';
import {
  deviceInfo, Durations, MAX_OPERATION_GROUPS, PerformanceCollector, sampleRate, sampleTab,
} from '../src/client/performance/collector';

const meta = { resolution: 2, antialias: true, preserveDrawingBuffer: true, targetFps: null, renderer: 'webgl' };
type Captured = { event: string; props: Record<string, unknown> };

function fixture() {
  let now = 0;
  let recording: boolean | null = null;
  const events: Captured[] = [];
  const collector = new PerformanceCollector({
    now: () => now,
    emit: (event, props) => { events.push({ event, props }); },
    recording: () => recording,
    device: { platform: 'ios', display_mode: 'standalone', sample_rate: 1 },
    foreground: true,
  });
  return {
    collector, events,
    time: (value: number) => { now = value; },
    recording: (value: boolean | null) => { recording = value; },
    by: (event: string) => events.filter((e) => e.event === event).map((e) => e.props),
  };
}

describe('performance telemetry aggregates', () => {
  it('estimates percentiles with bounded bins and ignores invalid durations', () => {
    const histogram = new Durations();
    expect(histogram.percentile(0.95)).toBeNull();
    for (const n of [16, 20, 50, 51, 501, 1501, NaN, Infinity, -1, 120_001]) histogram.add(n);
    expect(histogram.count).toBe(6);
    expect(histogram.slow).toBe(3);
    expect(histogram.percentile(0.5)).toBe(50);
    expect(histogram.percentile(0.95)).toBe(1600);
    expect(histogram.max).toBe(1501);
    histogram.reset();
    expect(histogram.count).toBe(0);
    expect(histogram.percentile(0.95)).toBeNull();
  });

  it('keeps sampling stable per tab and handles blocked storage or malformed config', () => {
    const bag = new Map<string, string>();
    const storage = {
      getItem: (k: string) => bag.get(k) ?? null,
      setItem: (k: string, v: string) => { bag.set(k, v); },
    };
    expect(sampleRate(undefined, 0.1)).toBe(0.1);
    expect(sampleRate('bad', 1)).toBe(1);
    expect(sampleRate('2', 0.1)).toBe(1);
    expect(sampleRate('-1', 1)).toBe(0);
    expect(sampleTab(0.1, storage, () => 0.2)).toBe(false);
    expect(sampleTab(0.1, storage, () => 0)).toBe(false);
    expect(sampleTab(0.3, storage, () => 0.9)).toBe(true);
    expect(sampleTab(0, null, () => 0)).toBe(false);
    const blocked = { getItem: () => { throw Error('blocked'); }, setItem: () => { throw Error('blocked'); } };
    expect(sampleTab(1, blocked, () => 0.3)).toBe(true);
  });

  it('uses coarse platform and browser fields, without transmitting a user-agent or inferring an unknown OS version', () => {
    expect(deviceInfo('Mozilla/5.0 (iPhone; CPU iPhone OS 18_6) Version/18.6 Mobile/15E148 Safari/604.1', 'iPhone', 5))
      .toEqual({ platform: 'ios', os_major: 18, browser_family: 'safari', browser_major: 18 });
    expect(deviceInfo('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.6 Safari/605.1.15', 'MacIntel', 5))
      .toEqual({ platform: 'ios', os_major: null, browser_family: 'safari', browser_major: 18 });
    expect(deviceInfo('Mozilla/5.0 (Linux; Android 15) Chrome/130.0', 'Linux', 5))
      .toEqual({ platform: 'android', os_major: 15, browser_family: 'chromium', browser_major: 130 });
  });

  it('reports primary-board gaps and counts hidden-board ticks separately', () => {
    const f = fixture();
    f.collector.setScene('game', { mode: 'online', players: 4 });
    const a = f.collector.board(() => true);
    const hidden = f.collector.board(() => false);
    a.ready(meta);
    hidden.ready(meta);
    a.frame(100, 'playing');
    a.frame(116, 'playing');
    a.frame(150, 'playing');
    a.frame(220, 'playing');
    hidden.frame(230, 'playing');
    f.recording(true);
    f.time(1_000);
    f.collector.flush();
    expect(f.by('perf_window')).toEqual([expect.objectContaining({
      scene: 'game', phase: 'playing', mode: 'online', players: 4,
      window_ms: 1000, frame_count: 3, frame_gap_sum_ms: 120, frame_gap_p50_ms: 34, frame_gap_p95_ms: 70,
      fps: 25, slow_frame_count: 1, render_count: 5, hidden_render_count: 1,
      boards_live: 2, boards_peak: 2, boards_visible: 1,
      recording_active: true, recording_active_start: null, resolution: 2, preserve_drawing_buffer: true,
    })]);
  });

  it('keeps zero-frame menu windows and does not split identical scene/context', () => {
    const f = fixture();
    f.collector.setScene('menu');
    const epoch = f.collector.getEpoch();
    f.time(2_000);
    f.collector.setScene('menu');
    expect(f.by('perf_window')).toHaveLength(0);
    expect(f.collector.getEpoch()).toBe(epoch);
    f.time(60_000);
    f.collector.flush();
    expect(f.by('perf_window')[0]).toMatchObject({
      scene: 'menu', window_ms: 60_000, fps: null, frame_count: 0, frame_gap_p95_ms: null, boards_live: 0,
    });
  });

  it('invalidates visibility at scene changes and does not count background time as a frame gap', () => {
    const f = fixture();
    f.collector.setScene('game');
    let visible = true;
    const a = f.collector.board(() => visible);
    a.ready(meta);
    a.frame(100, 'playing');
    a.frame(116, 'playing');
    f.time(2_000);
    visible = false;
    f.collector.setScene('replay');
    a.frame(2_010, 'playing');
    const b = f.collector.board(() => true);
    b.ready(meta);
    b.frame(2_020, 'playing');
    b.frame(2_036, 'playing');
    f.time(3_000);
    const epoch = f.collector.getEpoch();
    f.collector.setForeground(false);
    f.collector.setForeground(false, 'pagehide');
    b.frame(50_000, 'playing');
    expect(f.collector.getEpoch()).toBe(epoch + 1);
    f.time(60_000);
    f.collector.setForeground(true);
    b.frame(60_010, 'playing');
    b.frame(60_027, 'playing');
    f.time(61_000);
    f.collector.flush();
    expect(f.by('perf_window')).toHaveLength(3);
    expect(f.by('perf_window')[1]).toMatchObject({ scene: 'replay', render_count: 3, hidden_render_count: 1, frame_count: 1, slow_frame_count: 0 });
    expect(f.by('perf_window')[2]).toMatchObject({ segment_index: 1, frame_count: 1, frame_gap_max_ms: 17, window_ms: 1_000 });
    expect(f.by('perf_session')).toHaveLength(1);
    expect(f.by('perf_session')[0]).toMatchObject({ segment_active_ms: 3000, segment_frame_count: 2 });
  });

  it('separates game and result phases and makes destroy idempotent', () => {
    const f = fixture();
    const a = f.collector.board(() => true);
    a.ready(meta);
    a.frame(100, 'playing');
    a.frame(116, 'playing');
    f.time(2000);
    a.frame(2000, 'finished');
    a.frame(2017, 'finished');
    f.time(3000);
    a.destroy();
    a.destroy();
    a.frame(3100, 'finished');
    const windows = f.by('perf_window');
    expect(windows).toHaveLength(2);
    expect(windows[0]).toMatchObject({ phase: 'playing', reason: 'phase', frame_count: 1 });
    expect(windows[1]).toMatchObject({ phase: 'finished', reason: 'board', frame_count: 1, frame_gap_max_ms: 17 });
    expect(f.by('perf_lifecycle').filter((e) => e.kind === 'board_destroyed')).toHaveLength(1);
    expect(f.by('perf_lifecycle').at(-1)?.boards_live).toBe(0);
  });

  it('separates lost/restored contexts and does not include the recovery gap in cadence', () => {
    const f = fixture();
    const a = f.collector.board(() => true);
    a.ready(meta);
    a.frame(100, 'playing');
    a.frame(116, 'playing');
    f.time(200);
    a.contextLost();
    f.time(5000);
    a.contextRestored();
    a.frame(5001, 'playing');
    a.frame(5017, 'playing');
    f.time(6000);
    a.destroy();
    f.time(8000);
    f.collector.flush();
    expect(f.by('perf_window').map(w => w.frame_count)).toEqual([1, 1, 0]);
    expect(f.by('perf_window')[1]).toMatchObject({ slow_frame_count: 0, frame_gap_max_ms: 16, segment_elapsed_ms: 6000 });
    expect(f.by('perf_window')[2]).toMatchObject({ boards_live: 0, boards_peak: 0, fps: null });
    expect(f.by('perf_lifecycle').map(e => e.kind)).toEqual(['board_ready', 'context_lost', 'context_restored', 'board_destroyed']);
  });

  it('aggregates operations with a bounded group budget and low-cardinality properties', () => {
    const f = fixture();
    f.collector.setScene('game', { mode: 'bot', players: 4 });
    f.time(1_000);
    for (const ms of [10, 70]) f.collector.operation('bot', ms, { difficulty: 'hard', execution: 'main_thread', players: 4 });
    f.collector.operation('action_ack', 20, { mode: 'an arbitrary private room name', action: 'private message' });
    f.collector.operation('animation', 2_000); // starts before scene, ignored
    f.time(2_000);
    f.collector.flush();
    expect(f.by('perf_bot')).toEqual([expect.objectContaining({
      mode: 'bot', difficulty: 'hard', execution: 'main_thread', players: 4, operation_count: 2,
      duration_avg_ms: 40, duration_p95_ms: 70,
    })]);
    expect(f.by('perf_interaction')).toEqual([expect.objectContaining({
      operation: 'action_ack', mode: 'unknown', action: 'unknown', operation_count: 1,
    })]);
    f.time(3_000);
    for (const difficulty of ['easy', 'medium', 'hard', 'champion']) {
      for (const execution of ['worker', 'main_thread', 'main_thread_fallback']) {
        for (const players of [2, 4]) f.collector.operation('bot', 5, { difficulty, execution, players });
      }
    }
    f.time(4_000);
    f.collector.flush();
    expect(f.by('perf_window').at(-1)?.dropped_operations).toBe(24 - MAX_OPERATION_GROUPS);
    expect(f.by('perf_bot')).toHaveLength(1 + MAX_OPERATION_GROUPS);
    f.collector.setForeground(false);
    f.time(5_000);
    f.collector.operation('bot', 10);
    f.collector.setForeground(true);
    f.time(6_000);
    f.collector.flush();
    expect(f.by('perf_bot')).toHaveLength(1 + MAX_OPERATION_GROUPS);
  });

  it('bounds total windows per document but keeps a separate session summary budget', () => {
    const f = fixture();
    for (let i = 1; i <= 70; i++) {
      f.time(i * 60_000);
      f.collector.flush();
    }
    f.collector.setForeground(false);
    expect(f.by('perf_window')).toHaveLength(60);
    expect(f.by('perf_session')[0]).toMatchObject({ segment_windows: 70 });
  });
});
