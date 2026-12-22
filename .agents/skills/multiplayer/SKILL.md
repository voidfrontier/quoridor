---
name: multiplayer
description: Implement or review online rooms, Quick Match, WebSocket protocol, reconnect/timers, undo, spectators, D1 persistence, replay publishing, or multiplayer integration tests in Quoridor Party.
---

# Multiplayer

Read [root rules](../../../AGENTS.md), [README](../../../README.md), [known gaps](../../../docs/known-gaps.md) and the relevant server/shared/client code. For route changes also read [WAF allowlist](../../../docs/cloudflare-waf.md).

1. Map the end-to-end flow (client session → message/HTTP API → Worker/DO → storage → broadcasts). Identify server-authoritative state and version/wire compatibility before editing.
2. Preserve turn deadlines across reconnect/undo, idempotent result recording, spectator privacy, legal player actions and backward compatibility. For replay publication distinguish a self-contained Share link from the server-side Publish record; unpublish does not revoke copies of shared links.
3. Keep migration changes additive and uniquely numbered; compare against current main and other open migration PRs. Never touch remote D1 during tests.
4. Add focused regression coverage in `test/` (room-alarm, matchmaker, database, presence, community, replay, team, etc., as appropriate). Run `npm run test:e2e:local`; use `-- --slow` for timer/takeover, `-- --wardrobe` or `-- --badges` when those protocols change. These use disposable local state, not live rooms.
5. For route or method changes update WAF docs/tests; record any separate human-approved production rule or migration prerequisite. Do not deploy as part of a coding task.
6. Report the exact test outcome and any unverified live behavior.
