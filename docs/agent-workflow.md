# Agent workflow

Read [AGENTS.md](../AGENTS.md) first. The aim is to give any coding agent a reproducible feedback loop, not to make every task use multiple agents.

## Clean checkout / worktree

1. Create a Git worktree or feature branch from current main. Inspect existing changes and open PRs before selecting file ownership.
2. Use Node 22, then `npm ci`. Dependencies are locked; avoid dependency changes unless the task requires them.
3. For frontend-only changes run `npm run dev`. For a live local Worker run `npm run db:migrate:local`, `npm run build`, then `npm run dev:worker -- --local --ip 127.0.0.1 --port 8787`. Use a distinct port if running multiple worktrees and do not share `.wrangler` state between them.
4. For a fully isolated integration run, use `npm run test:e2e:local`. It builds assets, creates disposable local D1/DO state, migrates, starts Wrangler on a free loopback port, waits for /api/health, runs the existing suite and stops the Worker. It never deploys. Add `-- --skip-build` only when current assets have already been built; `-- --slow`, `-- --wardrobe` and `-- --badges` select existing test scenarios.

## One feature, one owner

Start with one coordinating agent. If exploration is complex, delegate read-only code mapping and risk/test research in parallel, then decide contracts before edits. A single writer is best for coupled features.

For independent changes, use separate worktrees and explicitly assign paths:
- Rules/bot: shared algorithms and relevant unit tests.
- Multiplayer: server room/matchmaker/presence, DB, protocol and session integration.
- UI/wardrobe: client screens/renderer and visual baselines.
- Release/automation: scripts, workflows and documentation.

These are coordination boundaries, not exclusive access rules. Shared contracts (`protocol.ts`, cosmetics IDs, migrations, `main.ts`, `wrangler.jsonc`, changelog) require an integration owner. Before combining branches, check for collisions, rebase against current main as appropriate, and rerun cross-domain tests. Do not have simultaneous writers change the same file in a single worktree. Avoid parallelism for small tasks; compare cost per passing task, not raw agent count.

## Definition of done

- Acceptance criteria have direct evidence (a regression test or a reproducible preview); include edge cases where applicable.
- Relevant focused tests plus repository checks pass. Multiplayer CI runs the normal smoke suite; use slow/wardrobe/badges variants when affected.
- Public routes/methods, schema changes, compatibility and runtime prerequisites are documented.
- PR title uses Conventional Commits. Player-facing notes contain one intended summary; PR and post-merge previews are checked, with no unexpected old behavior.
- Files changed, commands and results, and anything not verified are in the handoff. Commit only task files. Deployment and merge remain explicit maintainer decisions.

## Where to find tasks

[Known gaps](known-gaps.md) records follow-up engineering work. [Wardrobe authoring](wardrobe/README.md), [release procedure](releasing.md) and [WAF constraints](cloudflare-waf.md) contain specialized guidance. Keep new domain instructions close to the implementation or link them here; prefer one source of truth over copied documentation.
