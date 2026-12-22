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
| `match_started` | A game (or rematch) begins | see match properties |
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
| `cosmetic_equipped` | A hat or wall style is picked | `kind`, `item`, `level`, `from` (`unlock` when chosen with "Wear it" on the reveal) |

Every event also carries `background` and `background_shown` (registered at startup and on change),
so match length or retention can be broken down by background, plus `level` (XP level, see
`src/shared/cosmetics.ts`), so retention can be broken down by progression.

Match properties: `mode`, `online`, `players`, `humans`, `bots`, `bot_levels`.
Watchers send no `match_started` / `match_ended`; their time in a room is `spectate_started` and
`spectate_ended`.
PostHog also captures `$pageview`, autocapture clicks and web vitals.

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
