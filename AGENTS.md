# Quoridor Party — agent operating rules

This file applies from the repository root. Start here, then read only the relevant domain references.
Keep this short; detailed instructions belong in the linked docs and skills.

## Start a task
- Inspect `git status --short` and the current branch; preserve unrelated changes. Use a separate branch/worktree for an independent task.
- Read the relevant implementation and existing tests before editing. State the acceptance criteria and touched contracts; make the smallest coherent change. Do not invent requirements or refactor unrelated code.
- Use Node 22 and `npm ci` on a clean checkout. For local development use the commands in [README](README.md#develop).
- For parallel work, see [agent workflow](docs/agent-workflow.md). Independent read-only exploration can run concurrently; one writer integrates a feature unless file ownership and interfaces are agreed first.

## Repo map and routing
| Area | Source of truth | Guidance |
| --- | --- | --- |
| Game rules and bot | `src/shared/rules.ts`, `src/shared/bot.ts` | [$game-rules](.agents/skills/game-rules/SKILL.md) |
| Online, lobby, storage, replay | `src/server/`, `src/shared/protocol.ts`, `src/client/session.ts`, `migrations/` | [$multiplayer](.agents/skills/multiplayer/SKILL.md) |
| UI, animation, wardrobe | `src/client/`, `src/shared/cosmetics.ts`, `review/` | [$wardrobe](.agents/skills/wardrobe/SKILL.md) for cosmetics; use [wardrobe docs](docs/wardrobe/README.md) |
| Daily Journey, XP, quests and streaks | `src/shared/daily-journey.ts`, `src/client/progress.ts`, `src/client/journey.ts` | [$daily-journey](.agents/skills/daily-journey/SKILL.md), [guide](docs/daily-journey.md) |
| Client performance telemetry | `src/client/performance/`, `src/client/analytics.ts` | [Performance telemetry and verification](docs/performance.md) |
| Release and player-facing notes | `scripts/release/`, `CHANGELOG.md`, `public/whatsnew.json`, `.github/workflows/` | [$release-check](.agents/skills/release-check/SKILL.md), [releasing](docs/releasing.md) |

When skills are not available in your client, read the linked SKILL.md directly. Do not load all skills for every task.

## Non-negotiable boundaries
- Server is authoritative for multiplayer moves, timers, rewards and persistence. Keep shared client/server rules consistent. Preserve shipped wire IDs, replay compatibility, user progress and saved outfits.
- Never modify an applied migration; add a new, uniquely numbered migration after checking main **and active branches**. Test on a clean local database and, for schema changes, an upgrade from the previous schema.
- No production requests that mutate data, production credentials, remote D1 migrations, Cloudflare dashboard changes, release dispatch, tag edits or deployment without explicit authorization. Tests use loopback and local state. Keep secrets out of git and logs.
- Route or public asset changes must update the relevant WAF documentation and tests; list any required live rule changes separately. Local tests do not verify production.
- Do not weaken assertions, skip failing checks, or refresh visual baselines merely to get green CI.

## Verify and hand off
- Default checks before handing off code: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`. Use focused tests during iteration.
- Multiplayer/protocol/storage changes: `npm run test:e2e:local`. For timeout/takeover changes add `-- --slow`. For wardrobe/badges select the additional scenarios described in the domain skill.
- Visual changes: inspect the actual screen in mobile/desktop sizes; for wardrobe run `npm run wardrobe:visual` after installing Chromium. Review diffs before updating baselines.
- Follow Conventional Commit/PR title conventions. For player-facing changes add one curated Unreleased bullet and check the release preview. Never regenerate a published release unless specifically asked.
- Report changed behavior, tests actually run (including failures), unverified checks and manual rollout prerequisites. Open a PR against main; do not merge or release unless asked.
