# Daily Journey — local progression and agent guide

Daily Journey makes check-ins and meaningful completed play visible, gives players a reason to return, and connects with the existing XP and wardrobe systems. It is deliberately local-first: the MVP works offline and has no new competitive leaderboard, account, currency, server-signed entitlement, or paid/random reward.

## Player experience and economy

A compact Daily Journey card on the home screen opens an accessible detail view. Show today's check-in, current and best streak, the three daily quests and their progress, earned rewards, and preview of the next collection milestone. Keep the visual language of the existing rounded cards, Jelly art and XP pills; do not introduce a new top-level screen hierarchy or an always-running animation loop.

| Rule | Reward |
| --- | ---: |
| First check-in on a new local day | +5 XP |
| First lifetime achievement of a 3-day consecutive visit streak | +25 XP |
| First lifetime achievement of a 7-day consecutive visit streak | +75 XP |
| Complete 2 of today's 3 quests | +40 XP |
| Complete all 3 of today's quests | +10 additional XP |
| First win today | Existing +40 XP, unchanged and displayed separately |
| Complete the 2-of-3 daily goal on 7, 14 or 30 distinct days | One collection unlock at each milestone |

The +40 quest bonus intentionally feels substantial (comparable to the existing first-win bonus); it is an initial balance to measure, not a promise to keep the same XP forever. For example, a Medium bot win and loss on the same day currently earn 70 + 15 XP including the first-win bonus; completing the daily goal adds 40 XP. The check-in adds only 5 XP so that playing is more valuable than repeated launches. Milestone XP is once per lifetime, not farmable by repeatedly breaking and rebuilding a streak.

The Starlight Traveler set is earned at 7 completed Journey days (Starlight Pal pet), 14 (Starlight Wings), and 30 (Starlight Crown). Reward contents and next unlock requirements are visible in advance. Collection items are exclusive, ordinary local cosmetics with no effect on legal moves, clocks, bot difficulty, Elo or leaderboard results. The collection counter uses **completed quest days** (2 of 3), not visits, matches, wins, or consecutive days. Missing a day can reset the consecutive visit streak but never removes awarded XP, the best streak, collection days, or existing rewards. Do not introduce penalties or forced multiplayer.

The third quest also rotates a daily alternative between opening a replay, copying a link via Share, opening a Community replay and publishing with consent. Credit only a loaded viewer, successful clipboard write or confirmed publication. Manual copy prompts cannot confirm success. Either path fills the same quest once, preserving partial match progress and offline completion. No link, publication ID or new receipt is stored.

## Lifecycle and storage contract

Read the active implementation in `src/shared/daily-journey.ts`, `src/client/progress.ts`, and `src/client/journey.ts`. The engine is a deterministic, pure transition function; the client persistence layer owns side effects. The following invariants matter more than field names:

- Resolve a local calendar date (YYYY-MM-DD) from the device's timezone. Use calendar-day arithmetic rather than elapsed milliseconds to detect consecutive days (daylight saving changes must not double-grant). Keep the quest rotation deterministic for the same date and quest catalog version, independent of refresh/reopen. Include an achievable offline path to at least two quests and a generic completed-play objective; wins against online opponents cannot be mandatory. Do not incentivize leaving, invalid moves or emote spam.
- Store journey state in the existing versioned local progression object in `qp.progress`, preserving XP, First Win Today, wardrobe, saved outfits, and existing unlocks. Initialize missing state for old saves without granting retroactive credit. Validate and normalize corrupt input and clamp counters.
- Check in lazily on initial entry and foreground return, or when an eligible match finishes. On a forward day transition, reset only the rotating quest progress and daily flags. Do not use a per-device or server midnight cron. On a backwards date, do not reinitialize an older date or grant it again; hold the journey on its last observed day until the calendar catches up. This is coarse protection against accidental timestamp rollback, not trusted time.
- Feed eligible match completion into the existing XP-award path once. Use the same minimum four rounds as existing XP qualification. No journey credit for abandoned or surrendered games, spectators, cancelled games, or a match whose outcome has not been observed. Keep existing base XP behavior separate from the new quest system. A match finishing across midnight belongs to the observed completion day; do not apply its result to the previous day's counters as well.
- A match has a stable, opaque round identity, not an analytics `match_attempt_id`, room code, or guest identifier. Local rounds create a fresh ID at start; online rooms retain a stable round identity across sync/reconnect, rotate it on rematch, and include it optionally in an existing socket payload. The server stays authoritative for online results. If the round ID is missing in an older or in-flight room, skip its journey credit without suppressing legacy XP. Do not introduce a separate network request just to obtain an ID.
- Store day-scoped, bounded receipt IDs to reject duplicate match results and repeated claims. Reject further journey match credit once the current day receipt capacity is exhausted rather than evicting same-day IDs and reopening duplicates. Retain only a bounded recent-day history. A bounded ledger is not a cryptographic anti-cheat guarantee.
- Apply newly earned quest rewards, milestone entitlements, XP changes and reveal state together in one persisted update. Re-read current storage within the single-writer transaction; serialize cooperating tabs with Web Locks where supported and use a guarded fallback on other browsers. A single `localStorage.setItem` alone does not provide cross-tab read/modify/write atomicity. If storage is blocked, make gameplay usable and treat progression as session-local/best effort. Do not promise cross-tab durability or fraud-proof behavior in those cases.
- Rewards are granted automatically when eligible. A "claim/reveal" affordance shows already-earned XP or cosmetics and acknowledges a bounded pending reveal; dismissing or replaying the reveal cannot award again. An unviewed reward surviving midnight is still earned. Reveal-queue eviction may remove a notification, never an entitlement.
- Daily Journey cosmetics are gated by the actual collection milestone entitlement, **not** by a conventional XP level. Preserve existing XP unlock sequences, wardrobe compatibility, outfit saves, wire IDs and replay art. See [Wardrobe](wardrobe/README.md) for native vector design, slot and rendering guidance. These are unverified local cosmetics, not server-verified achievement badges.

Separation of responsibilities: keep date/quest/reward/receipt logic in the pure engine, storage and XP mutation in progression, the card/detail/reveal in the client UI, and round identity in existing session/protocol state. Do not reproduce reward arithmetic in the UI or in analytics.

## Cloudflare and trust boundaries

| Operation | Location | Added Cloudflare work |
| --- | --- | --- |
| Check-in / day reset / quest selection | Browser, pure engine | No API request, DB operation or alarm |
| Local match progression | Browser, existing result path | None |
| Online completion identity | Existing room state and socket message | No new request, D1 query/write, or alarm |
| Reward/entitlement and XP | Browser progression object | None |
| Quest analytics | Existing configured PostHog integration / proxy | No Quoridor Worker/D1 event ingestion |

The extra round identity changes only the data in an existing authoritative room snapshot. Preserve save/retry/replay behavior and support snapshots without this addition. Do not add D1, KV, Durable Objects, alarms, polling endpoints, or migrations for this MVP. Update the UI using progress notifications, initial/foreground reads and an infrequent countdown refresh only while the relevant view is visible; clean up timers and listeners on dismiss/unmount.

The existing guest and XP model is browser-local. Users can modify their local JS, storage, date or state; a SHA hash, embedded shared secret or client-issued signature cannot establish genuine play on a device controlled by that user. Idempotency here stops normal reload/reconnect/rematch, duplicate results, and cooperating-tab errors, not a determined attacker. Do not market these rewards as verified prestige. Clearing site data can lose local progress.

A future verified title or competitive reward must be server-authoritative and separately scoped. Use a stable authoritative result, a credential-bound server receipt/claim, and idempotent uniqueness, e.g. `(player, reward, period)`, with server-only signing keys. Current [replay proof](../src/server/replay-proof.ts) and [online achievements](../src/server/achievements.ts) show the trust model; do not repurpose local Quest XP or put a signing secret in the client. Offline play cannot prove a human actually played a bot. If ever needed, piggyback on the existing result batch; D1 counts rows written even in a batch, so bound rows and do not write per move. That is a separate feature and deployment decision.

## Analytics

Use the existing typed `track()` interface in [analytics.ts](../src/client/analytics.ts). Emit from successful transitions only, not rendering, a clock tick, each move, or a repeated read. Analytics failures must not block rewards or play. Names below are the Daily Journey taxonomy (see [analytics guide](analytics.md)):

| Event | Meaning / suggested dimensions |
| --- | --- |
| `daily_journey_opened` | Detail view opened; day, streak, journey days, completed quests |
| `daily_checkin` | New observed local day accepted; streak and active days |
| `daily_quest_completed` | Quest threshold crossed for the first time that day; quest ID/target, day, completed count |
| `daily_reward_claimed` | Newly granted automatic daily/full bonus; reward ID/type, XP, day. Never count reveal as an additional claim |
| `streak_milestone_reached` | First lifetime streak milestone; milestone and XP |
| `journey_milestone_reached` | Collection entitlement unlocked; milestone and journey days |

Reuse existing app/version, platform/session identity, and guest properties. Reward/event IDs can be coarse categories, not raw receipts, stable online round IDs, room codes, replay proof, player names or raw actions. These are client-observed signals, not verified entitlements.

Measure distinct guests checking in, daily check-in → quest completion → earned reward, 2-of-3 completion vs full completion, streak/collection-day distributions, and 7-day returns. Join or compare with existing match lifecycle `match_started`, `match_first_action`, terminal outcome and rematch events for completed matches per guest, mode/difficulty, surrender and abandonment. Compare cohorts before/after release with coverage and version filters; do not infer causality from an uncontrolled difference. Watch bonus XP share and match completion time/quality before increasing payouts. Retention should not be judged from opening the app alone. No dashboard changes or test events against production are required to land the feature.

## Acceptance and test matrix

Run Node 22 and `npm ci` in a clean worktree, then `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, and `npm run test:e2e:local -- --skip-build` after build. Use the applicable [wardrobe validation and visual checks](wardrobe/testing.md), including `npm run wardrobe:visual`. Never update a visual baseline merely to get green CI.

| Scenario | Expected evidence |
| --- | --- |
| Existing progress without journey / old malformed saves | Previous XP, first-win day, outfits and regular unlocks preserved; safe normalized initial journey |
| Multiple opens, refresh, reveal and foreground on the same day | Check-in and every granted reward only once; reveal never changes balance |
| Midnight, DST and multi-day gap | New deterministic quests, one check-in, correct streak semantics; durable XP/rewards/collection days |
| Clock moves backwards or changes timezone | Earlier day cannot re-create credit or revert progress; catches up safely |
| 2P/4P, bot/online/Pass & Play valid results | Progress counted on eligible completion, including qualifying losses; 2/3 and all 3 rewarded separately |
| Surrender, abandon, too-short match, watcher, failure to receive result | No quest/milestone credit; existing game/result semantics unaffected |
| Same local/online round replayed, reconnect, rematch, missing legacy ID | Same round yields one credit; new round distinct; missing ID does not break base XP or play |
| Same browser in two tabs / rapid claim/reveal | Latest persisted state wins under supported single-writer lock, no duplicated XP or claim flags |
| Receipt and reveal caps / long streak | Bounded storage; no cap-induced duplicate claim; already-earned entitlement lost only if browser data is cleared |
| Collection days 7/14/30, streak interruption, high XP | Collection requires completed days rather than consecutive streak/high XP; only unlocked items equip; art intact after reload/replay |
| Offline PWA, unavailable storage/analytics | No network needed for quest UI or local play; graceful in-memory behavior; no production data or secret exposure |
| Mobile narrow viewport, iOS browser/PWA, desktop keyboard, reduced motion | Card and detail fit safely, scroll/close/focus controls work, readable reward preview/progress, no new high-frequency timer or frame loop |

Actual device tests and visual inspection must be reported as performed or unverified. Automated passing tests do not establish physical iPhone energy usage. No deployment, merge, remote migration, or production dashboard mutation is part of this work.
