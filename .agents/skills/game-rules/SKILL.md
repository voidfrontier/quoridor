---
name: game-rules
description: Implement or review Quoridor Party game legality, bot decisions, turn/win rules, 2v2 or four-player game rules, or regressions shared by client and server.
---

# Game rules

Read [root rules](../../../AGENTS.md), `src/shared/rules.ts`, `src/shared/bot.ts`, the closest existing tests, and the README sections for the applicable mode. Avoid changing server/network contracts solely to solve an algorithm problem.

1. Write or reproduce the failure with a deterministic board/action sequence. Identify player count, active seat, wall count, and expected legal actions. For stochastic tests log the seed and move history on failure.
2. Keep a path to the goal for each active player, no illegal wall crossing/overlap, correct jump/diagonal rules, legal moves, nonnegative walls and correct winner/team semantics. Do not allow client-only rule changes to bypass server validation.
3. For bot tuning include representative early, blocked and endgame positions. Check that bot actions remain legal and that a targeted improvement does not regress other modes.
4. Run `npm test -- test/rules.test.ts test/brain.test.ts test/team.test.ts` as relevant, then root checks. If multiplayer action or protocol changes, also run `npm run test:e2e:local`.
5. Report test positions, any remaining tradeoffs, and exact checks. Keep changes to the intended game mode or algorithm.
