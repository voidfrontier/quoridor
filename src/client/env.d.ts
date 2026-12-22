/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** PostHog project key (public). Analytics is off when empty. */
  readonly VITE_POSTHOG_KEY?: string;
  /** Where events are sent: the PostHog managed proxy. Defaults to PostHog US directly. */
  readonly VITE_POSTHOG_HOST?: string;
  /** PostHog app URL for links from the toolbar. Defaults to https://us.posthog.com. */
  readonly VITE_POSTHOG_UI_HOST?: string;
  /** Share of sessions to record, 0..1. Defaults to 1. */
  readonly VITE_POSTHOG_REPLAY_SAMPLE?: string;
  /** Set to 1 to send analytics from `vite dev`. */
  readonly VITE_POSTHOG_DEV?: string;
  /** Share of iOS tab sessions sampled for lightweight RUM, 0..1. Defaults to 1. */
  readonly VITE_PERF_SAMPLE_IOS?: string;
  /** Share of other tab sessions sampled for lightweight RUM, 0..1. Defaults to 0.1. */
  readonly VITE_PERF_SAMPLE_OTHER?: string;
}
