---
name: release-check
description: Prepare or review Quoridor Party PR titles, curated changelog bullets, What's New, Conventional Commit history, release previews or release prerequisites without deploying.
---

# Release check

Read [root rules](../../../AGENTS.md) and [release procedure](../../../docs/releasing.md). Use current main and the actual latest tag; distinguish merged code from the deployed version.

1. Check PR title and commit history. For player-facing work use the existing curated Unreleased bullet convention; include PR and full commit links per releasing.md. Prefer a squash merge with the final intent to avoid obsolete intermediate summaries. Do not do the merge yourself unless asked.
2. Run `npm test -- test/release.test.mjs test/whatsnew.test.ts test/version.test.ts` for changes to release behavior. Run `node scripts/release/release.mjs minor --dry-run` (or the intended bump); no actual version/tag changes. If HEAD is already the latest tag with no new commits, note nothing to preview.
3. Review both changelog and What's New output, not just CI status. Check one intended player-facing summary per feature, factual values against code, and no stale intermediate numbers. Repeat preview on main after merge when requested.
4. List migration, WAF, and other rollout prerequisites separately. Only the explicitly approved Release & Deploy workflow may deploy, migrate remote D1, or create tags. A preview is not permission to release.
5. For a published notes correction, change only the wrong entries when requested. Editing GitHub release text alone does not change in-game JSON; normal deployment is separate.
