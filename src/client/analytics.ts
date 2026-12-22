// Product analytics and session replay (PostHog).
//
// - Off unless VITE_POSTHOG_KEY is set (see .env.production), and off in `vite dev`
//   unless VITE_POSTHOG_DEV=1, so local play never pollutes the data.
// - The SDK is loaded lazily after the first paint; events tracked before it is ready
//   are queued and flushed once it loads.
// - The guest id (src/client/guest.ts) is the distinct id, so a player's games line up
//   with their profile, leaderboard row and server logs.
// - Events go through PostHog's managed reverse proxy on our own subdomain
//   (VITE_POSTHOG_HOST), so ad blockers don't drop them and no Worker requests are spent.

import type { PostHogInterface as PostHog } from 'posthog-js';
import { guest } from './guest';

type Props = Record<string, string | number | boolean | null | undefined | string[]>;

const env = import.meta.env;
const KEY: string = env.VITE_POSTHOG_KEY ?? '';
const UI_HOST: string = env.VITE_POSTHOG_UI_HOST || 'https://us.posthog.com';
/** Share of sessions to record (0..1). Recordings are the scarcest free-tier quota. */
const REPLAY_SAMPLE = clamp01(Number(env.VITE_POSTHOG_REPLAY_SAMPLE ?? 1));

export const analyticsEnabled = Boolean(KEY) && (env.PROD || env.VITE_POSTHOG_DEV === '1');

let ph: PostHog | null = null;
let queue: Array<(p: PostHog) => void> = [];
let started = false;

function clamp01(n: number) {
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1;
}

function run(fn: (p: PostHog) => void) {
  if (!analyticsEnabled) return;
  if (ph) {
    try {
      fn(ph);
    } catch {
      /* analytics must never break the game */
    }
  } else if (queue.length < 200) queue.push(fn);
}

/** Loads PostHog when the browser is idle. Safe to call more than once. */
export function initAnalytics() {
  if (!analyticsEnabled || started) return;
  started = true;
  const load = () => {
    import('posthog-js')
      .then(({ default: posthog }) => {
        const g = guest();
        posthog.init(KEY, {
          api_host: env.VITE_POSTHOG_HOST || 'https://us.i.posthog.com',
          ui_host: UI_HOST,
          defaults: '2026-08-30',
          person_profiles: 'identified_only',
          bootstrap: { distinctID: g.id, isIdentifiedID: true },
          // The menus are DOM, the board is a PixiJS canvas.
          session_recording: {
            sampleRate: REPLAY_SAMPLE,
            maskAllInputs: false,
            maskInputOptions: { password: true },
            // The board has no personal data; record it, but small and slow to keep
            // recordings light: 4 fps, low JPEG/WebP quality, half resolution.
            captureCanvas: { recordCanvas: true, canvasFps: 4, canvasQuality: '0.4' },
            canvasCapture: { resolutionScale: 0.5 },
          },
          loaded: (p) => {
            p.register({ app: 'quoridor', app_version: __APP_VERSION__, display_mode: displayMode() });
            p.identify(g.id, { name: g.name });
            ph = p;
            const pending = queue;
            queue = [];
            for (const fn of pending) run(fn);
          },
        });
      })
      .catch(() => {
        queue = []; /* blocked or offline: play on without analytics */
      });
  };
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void })
    .requestIdleCallback;
  if (ric) ric(load, { timeout: 3000 });
  else window.setTimeout(load, 1000);
}

/** True when canvas frames may be captured, so the board must keep its drawing buffer. */
export function canvasReplayWanted(): boolean {
  return analyticsEnabled && REPLAY_SAMPLE > 0;
}

/** Actual SDK recording status, not the configured sampling rate. Unknown before SDK load. */
export function sessionRecordingActive(): boolean | null {
  try { return ph ? ph.sessionRecordingStarted() : null; }
  catch { return null; }
}

export function track(event: AnalyticsEvent, props: Props = {}) {
  run((p) => p.capture(event, props));
}

/** Adds properties sent with every later event (for example the chosen background). */
export function registerProps(props: Props) {
  run((p) => p.register(props));
}

/** Keeps the person's display name in sync after they rename themselves. */
export function setPlayerName(name: string) {
  run((p) => p.setPersonProperties({ name }));
}

/** All custom events in one place, so dashboards and code agree on names. */
export type AnalyticsEvent =
  | 'daily_journey_opened'
  | 'daily_checkin'
  | 'daily_quest_completed'
  | 'daily_reward_claimed'
  | 'streak_milestone_reached'
  | 'journey_milestone_reached'
  | 'perf_window'
  | 'perf_interaction'
  | 'perf_bot'
  | 'perf_lifecycle'
  | 'perf_session'
  | 'replay_published'
  | 'public_replay_play_clicked'
  | 'public_replay_opened'
  | 'public_replay_completed'
  | 'mode_selected'
  | 'matchmaking_started'
  | 'matchmaking_matched'
  | 'matchmaking_cancelled'
  | 'matchmaking_failed'
  | 'matchmaking_bot_fallback'
  | 'room_created'
  | 'room_joined'
  | 'room_join_failed'
  | 'match_started'
  | 'match_first_action'
  | 'match_progress'
  | 'rematch_requested'
  | 'match_ended'
  | 'match_abandoned'
  | 'emote_sent'
  | 'taunt_sent'
  | 'phrase_sent'
  | 'taunt_offered'
  | 'sticker_thrown'
  | 'spectate_started'
  | 'spectate_ended'
  | 'live_list_opened'
  | 'room_listed_changed'
  | 'player_knocked_out'
  | 'turn_timed_out'
  | 'undo_requested'
  | 'undo_answered'
  | 'undo_resolved'
  | 'connection_lost'
  | 'connection_restored'
  | 'whats_new_viewed'
  | 'whats_new_closed'
  | 'leaderboard_opened'
  | 'app_install_prompted'
  | 'app_installed'
  | 'app_updated'
  | 'how_to_play_opened'
  | 'background_picker_opened'
  | 'background_changed'
  | 'background_picker_closed'
  | 'xp_gained'
  | 'cosmetic_unlocked'
  | 'wardrobe_opened'
  | 'cosmetic_equipped';

/** "standalone" when launched from the home screen, otherwise "browser". */
export function displayMode(): 'standalone' | 'browser' {
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia?.('(display-mode: standalone)').matches ? 'standalone' : 'browser';
}
