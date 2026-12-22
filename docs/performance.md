# Client performance: instrumentation and optimization plan

## Goal and rollout

Investigate reports of lag and sustained heat on physical iPhones, including Safari and Home Screen installs. The baseline from v1.11.7 is a source audit plus a desktop V8 microbenchmark of the Hard bot, **not an iPhone profile**. The strongest candidates are continuous Pixi rendering, simultaneous hidden/visible board work, canvas session recording, main-thread bot computation, and audio/particle/DOM work. There is no reliable web API here for on-device temperature, total GPU time, or battery drain. Do not label a slow frame as thermal throttling.

Separate measurement from optimization:

1. **PR1 — RUM baseline (this PR).** Add bounded, sampled performance events to the existing PostHog integration, keeping renderer settings, session replay, game rules, matchmaking, and protocol behavior unchanged.
2. **PR2 — Rendering and recording.** Use the baseline to choose independent A/B treatments: disable canvas recording *and* buffer preservation; then compare DPR 2 versus 1.5; then compare normal FPS with adaptive 30 FPS idle/60 FPS active. Fix hidden board and GSAP lifecycle independent of visual changes, and verify transitions/resume. Keep assignment stable per session/match and keep server-side timers authoritative.
3. **PR3 — CPU and resource lifetime.** Move synchronous local bot calculation off the main thread, optimize timer DOM work and the audio scheduler, and reduce particle/graphics churn. Preserve algorithm difficulty, cancellation, rendering, replay compatibility and user progress.
4. Add repeatable browser performance smoke coverage and regression budgets once a baseline exists. PR1 does not change production dashboards, flags, recording settings, or deploy anything.

## PR1 telemetry

The event collection path is `src/client/performance/telemetry.ts` → `src/client/analytics.ts` → existing PostHog reverse proxy. It does not depend on canvas session recording or add a separate analytics SDK. Read the implementation for the exact schema, caps, and histogram discretization.

Sampling is independent of the existing session replay sampling. Start with iOS 100% and other platforms 10%, subject to volume checks. Set `VITE_PERF_SAMPLE_IOS` and `VITE_PERF_SAMPLE_OTHER` to decimal probabilities in [0,1] before build; setting both to `0` is the performance-only kill switch for that build. The draw is held stable within a browser tab session when storage is available. The existing analytics enablement guard still applies. Never commit a test project key, replace the production project's settings, or send local tests to production.

Use actual event properties to slice metrics by scene, mode, players, difficulty, coarse platform and browser/OS major version, app version and browser versus standalone display mode. The custom fields include `perf_schema`, `sample_rate`, `elapsed_ms`, `segment_elapsed_ms`, `scene_elapsed_ms`, `segment_index` and `recording_active`; the latter can be unknown while the SDK loads; `recording_active_start` captures the start of the window. `profile` is `baseline` in this release and `phase` distinguishes playing, finished and initializing boards. DPR and render buffer settings are recorded rather than inferred from the phone model. No new raw input, chat text, player names, room codes, full user agent, device identifiers, or canvas content belong in these properties. The ordinary SDK identity/session properties are unchanged.

| Event | Measurement and interpretation |
| --- | --- |
| `perf_window` | Approximately 60-second or partial foreground window, flushed at screen/lifecycle boundaries. `frame_count` counts measured primary-board render intervals; `render_count` and `hidden_render_count` count board render callbacks. `fps`, `frame_gap_p50_ms`, `frame_gap_p95_ms`, `frame_gap_max_ms` and `slow_frame_count` (>50 ms) describe frame cadence, not GPU/compositor completion. `boards_live`, `boards_visible`, `boards_peak`, `boards_visible_peak`, `resolution`, `antialias`, `preserve_drawing_buffer`, `target_fps`, and `renderer` explain the workload. No board means no board FPS; don't treat absent frame samples as zero FPS. |
| `perf_interaction` | Aggregated operation timing (`operation`, `operation_count`, `duration_p50_ms`, `duration_p95_ms`, `duration_max_ms`, `duration_avg_ms`), separating input-to-render proxy, authoritative online action acknowledgment, and animation duration. A render callback is not actual touch-to-photon latency; acknowledgment includes network/server/client dispatch time, not pure RTT. |
| `perf_bot` | Aggregated bot operation timings, split by execution path (main/worker/fallback), difficulty and player count. Exclude intentional thinking delay. Worker round-trip includes message scheduling, not just search CPU time. |
| `perf_lifecycle` | Board initialization/destruction, context loss/restoration and visibility transitions. Hidden board renders diagnose work that continues even when the board is covered. |
| `perf_session` | Foreground segment summary at visibility/page lifecycle boundaries, best effort. Missing final events (including force-close) are expected; do not treat them as clean exits. |

Aggregate locally at the existing callbacks and minute-scale flush, not one analytics event per frame, tap or bot action. Background gaps do not belong in frame time percentiles. Local histogram percentiles are approximate millisecond buckets, not exact raw samples. A single document's event budget is capped at 60 window, 48 interaction, 24 bot, 48 lifecycle and 12 session events. Later windows can be censored in a very long session; inspect `dropped_operations` as well. `frame_gap_sum_ms` enables a weighted cadence estimate across windows.

Use count of sampled sessions and counts of observed intervals as denominators. Do not average per-window ratios or label an average/p95 of window p95s as the global frame p95. A true population percentile needs mergeable distributions, or a clearly defined sample of individual frames; this PR deliberately does not upload raw frames. Prefer weighted slow-frame ratio = sum of slow_frame_count / sum of frame_count. When comparing target FPS settings, inspect the target as well as actual interval; a correctly paced 30 FPS idle is not a 60 FPS failure. Investigate abnormal intervals above 50 ms separately. Elapsed time is a session-age proxy, not device temperature and not uninterrupted active play across background transitions.

## PostHog: Quoridor Client Health dashboard

These are instructions for the project owner; PR1 does not create or edit a live dashboard.

1. After authorized rollout, open Activity/Events in PostHog; validate that the five event names above arrive with numeric timings, expected version, sampling and scene. Confirm `$session_id` exists (SDK supplies it) and no forbidden custom properties appear. Do not export raw player identity.
2. Create a dashboard named **Quoridor Client Health**. Start with the first 3–7 days, then adjust for traffic. Filter `perf_schema = 1`, app version, and `platform = ios` for the iPhone investigation. Duplicate for Android, and split Safari vs standalone, online vs local/replay, 2P vs 4P and by difficulty as appropriate. Filter to windows with actual frame samples for cadence charts.
3. Add the following insights. Keep sample counts visible on all comparisons; use at least 30 sessions in each arm as an exploratory minimum, not proof of statistical significance. Wait for comparable traffic/conditions if a cohort is sparse.

| Insight | Chart / data |
| --- | --- |
| Coverage | Trend of unique sessions with perf events, rows/windows, summed frame/operation counts and sampling rate by platform/version. |
| Frame cadence | Daily trend of window p95 (median and 95th percentile *of windows*, labeled as such) and sustained FPS by mode/target FPS. |
| Slow-frame ratio | SQL trend of summed slow intervals / summed frame intervals; split by version, platform and mode. |
| Long-session degradation | Compare `segment_elapsed_ms` time buckets 0–2, 2–5, 5–10, and 10+ minutes in a foreground segment, controlling for mode/profile and ideally paired within sessions. Falling FPS is a signal for lab investigation, not thermal proof. |
| Recording overhead | Split by actual recording state and preserve buffer; keep unknown separate. Observational comparisons are confounded; the PR2 same-build controlled experiment isolates the treatment. |
| Interaction & bot | Window duration percentiles by operation and execution path. Keep action ACK separate from local render and animation; show operation counts. |
| Stability & outcome | Count context losses, hidden board work, and maximum live boards. Compare abandonment/finished rate and reconnect/timeout events already captured in analytics, with comparable cohorts. |

Example SQL Insight (last seven days, selected platform, observed board intervals only). Dialect reference: [PostHog SQL](https://posthog.com/docs/sql), [expressions](https://posthog.com/docs/sql/expressions), [aggregations](https://posthog.com/docs/sql/aggregations) and [sessions](https://posthog.com/docs/data/sessions). Verify the actual ingested properties before saving the chart; this query has not been run against a live project.

```sql
SELECT
  properties.app_version AS version,
  properties.mode AS mode,
  count() AS windows,
  uniqExact(properties.$session_id) AS sessions,
  sum(toFloat(properties.frame_count)) AS intervals,
  100 * sum(toFloat(properties.slow_frame_count))
    / sum(toFloat(properties.frame_count)) AS slow_frame_percent,
  quantile(0.5)(toFloat(properties.frame_gap_p95_ms)) AS median_window_p95_ms
FROM events
WHERE event = 'perf_window'
  AND timestamp >= now() - interval 7 day
  AND properties.platform = 'ios'
  AND toFloat(properties.perf_schema) = 1
  AND toFloat(properties.frame_count) > 0
GROUP BY version, mode
ORDER BY version DESC, mode
```

Budget example: 1,000 ten-minute iOS sessions and 1,000 equivalent non-iOS sessions with 10% sampled give about 11,000 full-minute window events before partial windows and extra operation/lifecycle events. Estimate the extras from actual rows per sampled session, multiply by daily volume, and check project limits before leaving 100% iOS sampling on. A hard per-document cap protects long sessions but is not a global account limit.

## Verification before shipping

On Node 22 in a clean checkout:

- `npm ci`; `npm run lint`; `npm run typecheck`; `npm test`; `npm run build`. Run the local multiplayer smoke suite with `npm run test:e2e:local -- --skip-build` after build.
- Unit tests: synthetic 16.7/33.3/50+ ms cadence, bounded histogram/percentile and empty-window handling, config parsing, stable sampling and caps. Verify background/resume resets the frame interval baseline. Cover scene-change flush and multiple board lifecycle where possible; missing unsupported values must remain missing.
- Exercise menu, local vs Hard 2P/4P, online match, replay open/back/restart, leave/rematch, and background/foreground. Validate no new behavior or protocol differences, WebGL context remains usable, no repeated board listeners or extra high-frequency loops, and no events from unsampled/disabled builds.
- For browser validation use controlled loopback/staging and a separate development PostHog project or mocked SDK (dev analytics is off by default unless explicitly enabled with `VITE_POSTHOG_DEV=1`). Inspect event properties/volume in the mock or test project, compare telemetry on/off on the same build and verify no streaming or mutation of production data. Do not store keys in version control.
- Record which checks actually ran. Unit/E2E/CI passing proves functional coverage, not iOS FPS or energy savings.

## Physical iPhone profiling protocol (PR2/PR3)

Use a real device that exhibits the issue. [Apple's iOS inspection setup](https://developer.apple.com/documentation/safari-developer-tools/inspecting-ios) works with Safari and Home Screen web apps from a connected Mac. Enable the Web Inspector setting on iPhone, enable developer features in Safari on Mac, and select the app/tab from Develop. Capture [CPU/energy estimates](https://webkit.org/blog/8993/cpu-timeline-in-web-inspector/) and [frame/layout/paint/memory timelines](https://webkit.org/web-inspector/timelines-tab/); inspector overhead itself can perturb performance. Do not claim that the CPU energy estimate is a measured device temperature.

Use the same iPhone, iOS version, brightness, orientation, network, cosmetics/effects, audio setting and test match/replay sequence. Avoid charging while comparing heat; let the device cool between runs. Change one variable at a time and alternate A/B order (at least 3 runs per arm, 10–15 minutes each where appropriate).

| Scenario | What to watch |
| --- | --- |
| Menu idle, then open/close wardrobe | CPU, animations, audio baseline before a board exists |
| Local hotseat idle/move, 2P/4P | Board FPS, rendering/interaction cost without network |
| Local Hard 2P/4P; Champion | Compute-time distribution and frame stalls; compare main vs Worker only after the Worker patch |
| Online 4P | Input/render vs ACK, near-goal effects, reconnect, turn deadline correctness |
| Result screen, replay, pause/seek, back, rematch ×10 | Hidden-board work, context count/loss, remaining loops/timers, heap after cycles |
| Background/resume during a game | No artificial long frame gap, correct lifecycle/clock/state, no duplicate input |
| Same build with canvas recording on/off | Compare actual recording and buffer state; verify replay captures correct board when enabled |
| Same build with each new render profile | Compare active/idle pacing and visual fidelity; verify wall selection and orientation |

For each run capture FPS/interval distribution (60 FPS nominal interval 16.7 ms, 30 FPS 33.3 ms), slow-frame ratio, CPU time/energy estimate, layout/paint, heap trend, context losses and interaction/acknowledgment timings. Note whether lag appears progressively or immediately. Collect subjective heat/case warmth separately with consent if useful; not as an automated metric.

PR2 target: at least 30% relative reduction in the slow-frame ratio for the matching iOS control cohort with comparable sample sizes and no meaningful increase in abandonment/timeout/context loss. Report absolute values and confidence/sample counts alongside relative change. Reject a change that merely reduces FPS below its stated profile or hides correctness problems. Verify actual frame pacing, appearance and responsive gameplay; only ship the winning tested treatment, with a reversible flag or configuration.
