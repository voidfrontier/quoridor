# Analytics and session replay (PostHog)

The client sends product events and session recordings to PostHog Cloud (US).
Everything is set up to fit PostHog's and Cloudflare's free plans.

## Configuration

Build-time variables (Vite), set in `.env.production`:

| Variable | Default | Meaning |
| --- | --- | --- |
| `VITE_POSTHOG_KEY` | project key | Public project key. Analytics is off when empty. |
| `VITE_POSTHOG_HOST` | `https://us.i.posthog.com` | Where events go. Production uses the managed proxy below. |
| `VITE_POSTHOG_UI_HOST` | `https://us.posthog.com` | PostHog app URL (toolbar links). |
| `VITE_POSTHOG_REPLAY_SAMPLE` | `1` | Share of sessions recorded, 0 to 1. |
| `VITE_POSTHOG_DEV` | unset | `1` sends events from `npm run dev` too. |

Analytics never runs in `vite dev` unless `VITE_POSTHOG_DEV=1`, and the SDK loads lazily
after first paint. If the SDK is blocked or offline the game plays on as normal.

The project key is not a secret: it can only send events. It is shared with other apps in
the same PostHog project, so every event carries `app = "quoridor"` and `app_version`.
Filter on `app` in insights and replay lists.

## Identity

The guest id from `src/client/guest.ts` (`localStorage qp.id`) is the PostHog distinct id,
the same id the server uses for profiles and the leaderboard. The nickname is stored as the
person property `name`.

## Events

| Event | When | Key properties |
| --- | --- | --- |
| `mode_selected` | A menu mode button is pressed | `mode`: quick, friends, bot, hotseat; `from`: live_list when Quick Match is started from the empty Live Games list |
| `matchmaking_started` | Quick Match search begins | `players` |
| `matchmaking_matched` | A match is found | `players`, `wait_s`, `humans_waiting` |
| `matchmaking_cancelled` | The player leaves the queue | `players`, `wait_s` |
| `matchmaking_failed` | The queue connection drops | `players`, `wait_s` |
| `matchmaking_bot_fallback` | "Play a bot instead" | `players`, `wait_s` |
| `room_created` | A private room is created | `players` |
| `room_joined` | Joining by code or by link | `via`: code, link |
| `room_join_failed` | Join refused | `reason` (not_found, watch_full, …), `via` (code, link, room, matchmaking, watch) |
| `match_started` | A game (or rematch) begins | match properties, `rejoined`, `start_reason`, `starting_ply`, `match_attempt_id` |
| `match_first_action` | This device's first non-automatic accepted human move or wall | match properties, `match_attempt_id`, `action_type`, `first_action_ms`, `ply` |
| `match_progress` | An observed accepted action crosses a five-round checkpoint, at most 24 per attempt | match properties, `checkpoint_round`, `completed_rounds`, `ply`, `elapsed_ms`, friction counters |
| `rematch_requested` | A player asks to play again from results or replay, once per observed terminal attempt | match properties, previous `match_attempt_id`, `previous_outcome`, `source`, `ms_since_result` |
| `match_ended` | Someone wins | match properties + `result` (win, loss, n/a for pass & play), `outcome`, `outcome_reason`, `winner_kind`, `winner_bot_level`, `knocked_out`, `rounds`, `duration_s`, `walls_used`, `emotes`, `undos` (accepted undos), `my_timeouts`, `bot_took_over` |
| `match_abandoned` | Player leaves before a winner | same as `match_ended`, `result = abandoned`; use `outcome` to distinguish confirmed surrender |
| `emote_sent` | Player or watcher sends an emote | match properties + `emote`, `finished`, `spectator` (sent by a watcher without a seat), `knocked_out` (sent by a player who is out) |
| `spectate_started` | The room makes this device a watcher | `via`: code, link, list (asked to watch, list = tapped in 👀 Live Games), auto (asked to play but the game had started or the room was full); `phase`, `players`, `matchmade`, `watchers` |
| `spectate_ended` | A watcher leaves the room | `duration_s`, `saw_result` (a winner was shown), `emotes`, `watchers_max` |
| `live_list_opened` | 👀 Watch Live Games menu button, once the list loads | `games` (public games shown), `quick` (of which Quick Match) |
| `room_listed_changed` | Host flips "Show in Live Games" in a room-code lobby | `listed` |
| `player_knocked_out` | A player is out of a 4-player game that goes on, and keeps watching | match properties + `reason` (timeouts, resigned), `players_left`, `rounds` |
| `undo_requested` | Player taps ↶ Undo (or Ctrl+Z) | match properties + `undos_left`, `voters` (local games: humans who must agree, 0 = bots agree at once), `rounds` |
| `undo_answered` | Player answers someone's undo request | match properties + `accepted`, `response_ms` |
| `undo_resolved` | The asking player's request ends | match properties + `result` (accepted, declined, timeout, cancelled), `undos_left` |
| `turn_timed_out` | Player's own turn ran out (auto move) | match properties + `count` |
| `connection_lost` / `connection_restored` | Room socket drops / comes back | match properties, `offline_s`, `bot_took_over` (offline 30 s or more) |
| `whats_new_viewed` / `whats_new_closed` | What's New popup (`source`: `auto` after an update, `menu` from the ✨ menu button, `version` from tapping the version label) | `source`, `latest`, `releases`, `items`, `seconds_open` |
| `leaderboard_opened`, `how_to_play_opened` | Menu buttons | |
| `background_picker_opened` | 🎨 menu button | `background` (current choice) |
| `background_changed` | A pattern tile is tapped in the picker | `background` (solid, polka, confetti, board, halftone, shuffle), `background_shown` (pattern on screen, differs for shuffle), `previous` |
| `background_picker_closed` | Picker closed after the choice changed | `background`, `previous` |
| `xp_gained` | Results card of a finished game that gave XP | match properties + `xp`, `level` (after), `leveled_up` |
| `cosmetic_unlocked` | A level up unlocks an item (one event per item) | `kind` (hat, wall, emote), `item`, `level` |
| `wardrobe_opened` | 👕 Wardrobe from the menu (XP chip or own pawn) | `level`, `new_items` (unlocked but not looked at) |
| `cosmetic_equipped` | An equipped cosmetic changes (not a preview or tap on the already-equipped item) | `kind`, `item`, `level`, `from` (`one_tap` for wardrobe selection, `undo` for restoration, `unlock` for "Wear it" on the reveal) |

Every event also carries `background` and `background_shown` (registered at startup and on change),
so match length or retention can be broken down by background, plus `level` (XP level, see
`src/shared/cosmetics.ts`), so retention can be broken down by progression.

Match properties: `mode`, `online`, `players`, `humans`, `bots`, `bot_levels`.
Watchers send no `match_started` / `match_ended`; their time in a room is `spectate_started` and
`spectate_ended`.
PostHog also captures `$pageview`, autocapture clicks and web vitals.

## Daily Journey

Daily Journey uses local progress and the existing analytics transport, with no
new analytics endpoint or Cloudflare request. See [daily journey](daily-journey.md)
for reward rules and the validation matrix.

| Event | When |
| --- | --- |
| `daily_journey_opened` | Player opens the Daily Journey detail card |
| `daily_checkin` | One local calendar-day check-in was granted |
| `daily_quest_completed` | Each quest crosses its target once for that day |
| `daily_reward_claimed` | Daily two-quest reward or all-three bonus granted automatically, not on visual reveal |
| `streak_milestone_reached` | Consecutive check-in bonus milestone granted |
| `journey_milestone_reached` | Earned collection entitlement on 7/14/30 completed quest days |

Grant events include local day, streak, active days, journey days and relevant
quest/reward ID and XP. These events are **local reports, not authoritative
proof of competitive achievements**. Don't derive XP grants from telemetry.
Use completed matches per guest, D1/D7 retention, quest completion, reward
conversion and XP per active day to evaluate the feature.

## Vs Bot results

Keep legacy dashboards on `result` if needed. The existing terminal events
(`match_ended`, `match_abandoned`) now include exactly one `outcome` per observed
match: `win`, `loss`, `surrender`, `abandoned`, or `n/a` when no individual
viewer is playing a shared-device match. `outcome_reason` describes the evidence:
`explicit_leave` (confirmed in-game Leave while a human seat is still in play),
`confirmed_resign` (Give up & watch requested and the authoritative seat is out),
`winner` (known winner), or `unfinished` (no confirmed surrender or known winner).
A decided match retains its win/loss outcome even if screen teardown happens before
the results overlay. No separate terminal event is emitted; `result` and the original
event names keep their historical meanings. Unobserved force-closes or offline loss
of analytics may produce no terminal event; do not infer surrender from a missing event.

In PostHog, filter `app = quoridor` and `mode = bot` for dedicated Vs Bot matches.
Count `match_started` (exclude `rejoined = true`) for starts and unique users; use
both terminal events together for outcome counts. Break down by `bot_levels`,
`players`, or person. A nickname is not a unique identifier: group by the existing
guest `distinct_id`. For local Pass & Play with bots, filter `mode = hotseat` and
`bots > 0` separately; shared-device matches may have `outcome = n/a`.

Example [PostHog SQL insight](https://posthog.com/docs/sql) for each guest's
last 30 days of dedicated Vs Bot play (verify properties after deployment):

```sql
SELECT
  distinct_id,
  argMax(person.properties.name, timestamp) AS nickname,
  countIf(event = 'match_started' AND properties.rejoined = false) AS starts,
  countIf(event IN ('match_ended', 'match_abandoned') AND properties.outcome = 'win') AS wins,
  countIf(event IN ('match_ended', 'match_abandoned') AND properties.outcome = 'loss') AS losses,
  countIf(event IN ('match_ended', 'match_abandoned') AND properties.outcome = 'surrender') AS surrenders,
  countIf(event IN ('match_ended', 'match_abandoned') AND properties.outcome = 'abandoned') AS abandoned,
  countIf(event IN ('match_ended', 'match_abandoned') AND properties.outcome IS NULL) AS legacy_results
FROM events
WHERE properties.app = 'quoridor'
  AND properties.mode = 'bot'
  AND event IN ('match_started', 'match_ended', 'match_abandoned')
  AND timestamp >= now() - interval 30 day
GROUP BY distinct_id
ORDER BY starts DESC
```

The historical terminal events before this change lack `outcome`; use legacy
`result` to inspect old wins/losses, but never reclassify legacy abandons as
surrender. The query's nickname is the latest name observed in that time range,
not a verified real-world identity. No new identifying properties are collected.

## Match lifecycle and gameplay friction

`match_attempt_id` is a random ID scoped to one observed client match attempt and
is never a room code, server match ID, persistent device ID or player identifier.
Each rematch and a new/rejoined screen get new IDs. An online game may produce one
attempt per player and more on reconnect/rejoin; do not treat attempt counts as
globally unique multiplayer rounds. Watchers do not emit gameplay attempt events.
Match-scoped events reuse the attempt ID. `start_reason` is `initial`, `rematch`,
or `rejoin` (a newly opened screen observing a match after ply zero).
Rematch starts include `previous_match_attempt_id`, `previous_outcome` and
`previous_rematch_requested` when the prior result was observed on that screen.

- `match_first_action` is emitted once after the first accepted manual action from the
  device's human-controlled seat(s), excluding bots, auto moves, wall previews and
  spectators. `first_action_ms` measures elapsed time from this observed attempt's
  start to the accepted event, **not** pure thinking time or touch-to-photon latency;
  it includes any initial waiting, network time and background time. For a fresh
  first-action funnel, filter `start_reason = initial`. Rejoined attempts measure
  only actions seen after rejoin.
- A `match_progress` is emitted when an observed accepted action crosses rounds
  5, 10, 15, ... up to 120, using `floor(ply / players)`. Undo does not duplicate
  checkpoints; a state jump does not backfill missed checkpoints. It is a sparse
  observation, not a surrender event or a heartbeat.
- `rematch_requested` is a user's request, not successful start. Count it once per
  completed observed attempt, then correlate the next `match_started` using its
  `previous_match_attempt_id`. A new match can start without a locally observed vote.
- The current `match_ended` /`match_abandoned` event and progress checkpoints
  include cumulative `accepted_local_moves`, `accepted_local_walls`,
  `auto_local_turns`, `invalid_moves`, `invalid_walls`, `action_rejections`,
  `rejected_illegal_move`, `rejected_illegal_wall`, `rejected_no_walls_left`,
  `rejected_stale`, `rejected_not_your_turn` and `first_action_ms` (null if no manual
  action observed). Invalid input counts come from rejected board taps/confirmations,
  not hover/preview; action rejections come from the existing session error codes.
  Both local and online validations may reject actions. Undoing an accepted action
  does not subtract it; these counters measure work/interaction, not net board state.
  Counts on checkpoints are cumulative; don't sum them across progress rows.

No per-move analytics event is sent. One first action, up to 24 checkpoints and
one rematch request are added per client attempt; friction data rides on events
that already exist. Only low-cardinality action types/error counts and an ephemeral
attempt correlation ID are added, not coordinates, raw input, player names, room
codes or new identity properties.

### PostHog insights

Filter `app = quoridor` and app version(s) containing the feature. Build a funnel
`match_started → match_first_action → match_progress` (checkpoint 5) or terminal
event, using `match_attempt_id` as a holding-constant property. For rematch conversion
compare request attempt IDs against subsequent starts' previous attempt IDs.
Use the latest checkpoint as evidence of observed progress, not proof of abandon.
A long session, unobserved browser close, or blocked/failed analytics can still have
no terminal event. Only explicit outcomes should count as surrender or abandonment.

Example [HogQL](https://posthog.com/docs/sql) insight for attempts started in the last
seven days (the latest cohorts may still be playing):

```sql
SELECT
  mode,
  count() AS attempts,
  countIf(first_actions > 0) AS activated,
  countIf(checkpoint_five > 0) AS reached_round_five,
  countIf(terminals > 0) AS observed_terminal,
  countIf(rematch_requests > 0) AS requested_rematch
FROM (
  SELECT
    properties.match_attempt_id AS attempt_id,
    any(properties.mode) AS mode,
    countIf(event = 'match_started') AS starts,
    countIf(event = 'match_first_action') AS first_actions,
    countIf(event = 'match_progress' AND toInt(properties.checkpoint_round) = 5) AS checkpoint_five,
    countIf(event IN ('match_ended', 'match_abandoned')) AS terminals,
    countIf(event = 'rematch_requested') AS rematch_requests
  FROM events
  WHERE properties.app = 'quoridor'
    AND properties.match_attempt_id IS NOT NULL
    AND event IN ('match_started', 'match_first_action', 'match_progress', 'match_ended', 'match_abandoned', 'rematch_requested')
    AND timestamp >= now() - interval 7 day
  GROUP BY attempt_id
  HAVING starts > 0
)
GROUP BY mode
ORDER BY attempts DESC
```

Also chart first-action latency p50/p95 by mode/players, confirmed surrender rate
by terminal rounds and difficulty, invalid-input rate by terminal outcome, and
rematch conversion by previous outcome. For friction denominators restrict to
terminal attempts with an attempt ID, or compare the highest observed checkpoint
per attempt separately. Compare performance telemetry through session ID and
the time of the attempt, never by assuming the performance window is a match ID.

## Performance telemetry

The lightweight RUM baseline is independent of session replay. It samples iOS tab sessions by default and 10% of other tabs, aggregates frame and operation timings locally, and sends bounded summaries rather than individual frames. See [performance telemetry and iOS verification](performance.md) for configuration, schema, dashboard queries, sampling and the staged optimization plan. Existing analytics identity and session properties are reused; no extra identifiers or player input are added.

## Session replay

Menus and overlays are DOM and replay normally. The board is a PixiJS WebGL canvas, which
DOM replay cannot see, so canvas capture is on with light settings:

- 4 frames per second, image quality 0.4, half resolution (`canvasCapture.resolutionScale`).
- The board keeps its WebGL drawing buffer (`preserveDrawingBuffer`) only when replay can
  run; without it the recorded board would be blank.
- Inputs are not masked except passwords (the game only has nickname and room code inputs).

## Free plan budget

- PostHog free tier: 1M events and 5,000 web recordings per month, 1 project, 1 month
  replay retention. The PostHog project is shared with other apps, so the quota is too.
  Lower `VITE_POSTHOG_REPLAY_SAMPLE` (for example `0.3`) if recordings run out.
  Without a card on file PostHog stops ingesting at the limit rather than billing.
- Cloudflare: analytics costs no Workers requests. Until Dec 2026 events went through a
  Worker proxy at `/qpx`, and session replay alone was about 1,000 requests per player-hour,
  the largest share of the Workers free plan (100,000 requests/day). It was replaced by the
  managed proxy below.

## Proxy

Production sends events to `https://sinyal.gsphomelab.org`, a PostHog **managed reverse
proxy** (free on PostHog Cloud). It is set up in PostHog under Organization settings > Proxy,
with a `CNAME sinyal -> <id>.proxy-us.posthog.com` record in Cloudflare DNS for
gsphomelab.org. The record must stay **DNS only (grey cloud)**: proxied (orange) breaks
PostHog's certificate. Traffic goes from the browser straight to PostHog's proxy, so it never
touches our Worker. The subdomain is deliberately neutral; ad blockers match names like
`analytics`, `tracking` or `posthog`.
