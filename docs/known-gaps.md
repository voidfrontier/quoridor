# Known gaps in Quoridor Party

Reviewed against v1.8.2. These are static review findings. The runtime scenarios below still need reproduction. Priorities reflect potential impact, not observed frequency. Check off an item once its acceptance checks pass and link the fix or test.

## High priority

### [ ] 1. Avoid repeated idle alarms in occupied rooms

[Room.alarm](../src/server/room.ts#L614-L627) requires zero player sockets before destroying an idle room. [nextAlarmAt](../src/shared/alarm.ts) still schedules idle cleanup for every lobby or ended game. Once the deadline passes, the one-second minimum gap can become a repeating wake-up with a broadcast and storage write each time.

**Acceptance check** — Advance a fake clock past ten minutes with a player connected in a private lobby and repeat after a game ends. No idle-only alarm should keep firing. Disconnect the last player and verify cleanup still runs even with spectators present. Preserve independent matchmaking join deadlines.

### [ ] 2. Make match recording safe to retry

[Room.endGame](../src/server/room.ts#L758-L782) sets `recorded` before the background write succeeds and only logs failures. [recordMatch](../src/server/db.ts) inserts the match separately from the batch that updates ratings and player history. A failure between those operations can leave incomplete results. Retrying the entire operation without deduplication could count a game twice.

Persist a pending result with a stable, unique game ID that distinguishes rematches. Make the match and player updates atomic and idempotent. Retry transient failures and mark completion after success.

**Acceptance check** — Simulate failure before the insert, failure before player updates, and a lost acknowledgement after success. Restart the room and retry. Verify one match, one history entry per human, and exactly one application of each rating and game-count change.

### [ ] 3. Preserve the active player's turn deadline

[Room.alarm](../src/server/room.ts#L564-L615) can call [scheduleTurn](../src/server/room.ts#L784-L793) when another seat's reconnect window expires. That creates a fresh deadline. Reclaiming a [bot-controlled seat](../src/server/room.ts#L231-L245) can also reschedule an unrelated turn.

**Acceptance check** — In a four-player game, let another seat switch to bot control when the active human has five seconds left. Verify the original deadline survives both takeover and reconnection. Separately verify that a change of control on the active seat schedules the appropriate human or bot action.

## Medium priority

### [ ] 4. Handle room creation failures in matchmaking

[Matchmaker.tryMatch and makeRoom](../src/server/matchmaker.ts) can immediately retry an unchanged full queue after five room-code conflicts. An unsuccessful response other than 409 can also reach the matched notification.

**Acceptance check** — Stub five consecutive conflicts, a 500 response, and a rejected fetch. Each case should preserve eligible tickets, send no match notification, and schedule a bounded retry for either queue size. A subsequent success should notify each player once.

### [ ] 5. Run multiplayer integration tests in CI

The [check workflow](../.github/workflows/ci.yml) runs lint, type checks, unit tests, and a build. It skips the existing [server suite](../scripts/e2e-server.mjs).

**Acceptance check** — Apply local D1 migrations, build assets, start local Wrangler, wait for readiness, and run `npm run test:e2e` on pull requests. Verify a failed assertion fails the job. Run `npm run test:e2e -- --slow` on a schedule for timeout and takeover coverage.

## Follow-up engineering work

- [ ] Extend [alarm tests](../test/alarm.test.ts) to cover repeated scheduling across room transitions. Include undo expiry during a disconnect.
- [ ] Exercise [rules](../src/shared/rules.ts) and [bots](../src/shared/bot.ts) with seeded random two- and four-player games. Check legal bot actions, distinct active pawn positions, nonnegative wall counts, and a path to goal for each active player. Log the seed and action history on failure.
- [ ] Once regression tests are in place, extract timer decisions and result persistence from [Room](../src/server/room.ts). Keep Durable Object storage and WebSocket orchestration in the room.
- [ ] Separate matchmaking, lobby, and local setup screens from [the client entry point](../src/client/main.ts). Verify that leaving and reopening each screen cleans up its listeners and connections.
