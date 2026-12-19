# Known gaps in Quoridor Party

Originally reviewed against v1.8.2. Updated after [#44](https://github.com/voidfrontier/quoridor/pull/44). Four of the five original findings have regression coverage. Multiplayer CI remains open.

## Open · Medium priority

### [ ] 5. Run multiplayer integration tests in CI

The [check workflow](../.github/workflows/ci.yml) runs lint, type checks, unit tests, and a build. It skips the existing [server suite](../scripts/e2e-server.mjs).

**Acceptance check** — Apply local D1 migrations, build assets, start local Wrangler, wait for readiness, and run `npm run test:e2e` on pull requests. Verify a failed assertion fails the job. Run `npm run test:e2e -- --slow` on a schedule for timeout and takeover coverage.

## Open · Low priority

### [ ] 6. Remove stale Community Replay cards after unpublishing

Observed in production on v1.10.0. Publish a Quick Match, open Community Replays in a second browser, then unpublish in the first browser. The second browser still shows the card. Selecting **Watch** correctly reports that the replay is unavailable. Reopening the Community Replays tab clears the card.

**Acceptance check** — When Watch returns 404, remove the stale card without requiring a manual refresh. Show the empty state if it was the last card. Keep other cards and the publisher's local copy intact.

## Resolved

### [x] 1. Avoid repeated idle alarms in occupied rooms

Occupied lobbies and finished games no longer schedule idle cleanup. Cleanup resumes when the last player disconnects, and matchmaking keeps its join deadline. See [#40](https://github.com/voidfrontier/quoridor/pull/40) and [room alarm tests](../test/room-alarm.test.mjs).

### [x] 2. Make match recording safe to retry

Each round has a unique result ID. The room persists pending writes and retries after eviction. Rating and history updates run in one batch, so a lost acknowledgement cannot double-count a win. See [#42](https://github.com/voidfrontier/quoridor/pull/42) and [database tests](../test/database.test.mjs).

### [x] 3. Preserve the active player's turn deadline

Another seat's takeover, reconnection or forfeit leaves the current turn deadline intact. When an undo vote expires, the clock resumes with the remaining time. See [#40](https://github.com/voidfrontier/quoridor/pull/40) and [turn timer tests](../test/room-alarm.test.mjs).

### [x] 4. Handle room creation failures in matchmaking

Quick Match keeps eligible tickets and their queue times during bounded retries. It notifies players only after room setup succeeds. Tests cover repeated conflicts, rejected requests, server errors and both queue sizes. See [#41](https://github.com/voidfrontier/quoridor/pull/41) and [matchmaker tests](../test/matchmaker.test.mjs).

## Follow-up engineering work

- [ ] Extend [alarm tests](../test/alarm.test.ts) to cover repeated scheduling across room transitions. Include undo expiry during a disconnect.
- [ ] Exercise [rules](../src/shared/rules.ts) and [bots](../src/shared/bot.ts) with seeded random two- and four-player games. Check legal bot actions, distinct active pawn positions, nonnegative wall counts, and a path to goal for each active player. Log the seed and action history on failure.
- [ ] Once regression tests are in place, extract timer decisions and result persistence from [Room](../src/server/room.ts). Keep Durable Object storage and WebSocket orchestration in the room.
- [ ] Separate matchmaking, lobby, and local setup screens from [the client entry point](../src/client/main.ts). Verify that leaving and reopening each screen cleans up its listeners and connections.
