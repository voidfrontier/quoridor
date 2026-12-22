# CI, releases and What's New

## CI

`.github/workflows/ci.yml` runs on every pull request and every push to `main`:

1. **PR title check**: the title must be a [Conventional Commit](https://www.conventionalcommits.org) (`feat: ...`, `fix(board): ...`), because squash merges use it as the commit message and the changelog is built from it. It runs in its own workflow (`pr-title.yml`) and re-runs when the title is edited.
2. `npm run lint` (ESLint + typescript-eslint, Prettier-compatible)
3. `npm run typecheck`
4. `npm test` (Vitest)
5. `vite build`
6. Run the multiplayer smoke suite against a disposable local Worker (`npm run test:e2e:local -- --skip-build`).
7. On PRs and pushes to main, the job summary shows a preview of the next release notes (skipped for an already-tagged HEAD). A generator error fails the check; inspect the preview for correctness before releasing.

Locally: `npm run lint`, `npm run lint:fix`, `npm run format` (Prettier, not enforced in CI yet).

## Static asset checks after deployment

Before the first release with selective purge, add two secrets to the GitHub `prod` environment.

- `CLOUDFLARE_ZONE_ID` is the zone ID for the domain hosting `VITE_SITE_URL`. The Cloudflare account ID is a different value.
- `CLOUDFLARE_PURGE_TOKEN` is a separate API token with **Zone → Cache Purge → Purge** scoped to that zone only. Keep the deploy token unchanged. See [Cloudflare single-file purge](https://developers.cloudflare.com/cache/how-to/purge-cache/purge-by-single-file/).

After Wrangler deploys, one request purges only `/`, `/index.html`, `/sw.js`, `/manifest.webmanifest` and `/whatsnew.json` on the configured game origin. Missing secrets or a rejected purge produce a warning. Verification still runs. There is no purge on CI or dry runs.

The job compares the live root HTML with the build's startup filenames, checks the service worker version, and checks HTTP status and MIME types of the JS and CSS using HEAD. It retries failed checks after 5 and 15 seconds. Persistent failure stops publication of the Git tag and GitHub release. **Wrangler has already deployed at this point.** Check the failing URL, Cloudflare rules, and deploy version before retrying. The check does not roll back production.

For local recovery testing run `npm run build`, install Playwright Chromium, then run `node scripts/check-boot-recovery.mjs`. The browser uses intercepted localhost requests. A failing entry module triggers one automatic reload per tab until a successful load. If session storage is blocked, the manual Retry button remains available. The recovery code cannot run in an older HTML document that predates this change.

In **Actions → Release & Deploy → Summary**, check **Deployment checks**. The **Cache purge** row reports **Accepted (5 URLs)** only when Cloudflare confirms the request. This does not measure propagation at every edge. **Skipped** means missing credentials and **Failed** means the purge could not be confirmed. The four asset checks show the last verification attempt, including any failed or unattempted checks. The **Purge game shell and verify deployment** step also logs the acceptance and URL count.

An HTTP 403 with [Cloudflare's challenge marker](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/challenge-pages/detect-response/) (`cf-mitigated: challenge`) stops automated checks with a warning. The report marks the challenged resource **Unverified** and untouched checks **Not run**. Check the release in a browser. A plain 403, missing asset, wrong MIME type or mismatched build still fails after retries. A challenge cannot override another failure in the same batch or an earlier unresolved failure.

### Finish run 34 without deploying again

After merging the recovery PR, run **Release & Deploy** from **main** with **sync-v1.11.13**. Use **Preview only** to check notes without publishing. For the actual sync leave preview unchecked. This path verifies the release files for the already deployed build `1.11.13-833cce2196`, tags the version commit and publishes GitHub notes. It skips Wrangler, migrations, cache purge and version bumps. It refuses to move an existing tag. If a tag exists but GitHub Release creation failed, retry the same option. Confirm the tag and release exist before the next patch.

## Unreleased changelog

For a player-facing PR to `main`, add a single-line bullet under `## Unreleased` at the top of
`CHANGELOG.md`. Use the appropriate category, such as `### Features`. Link to the feature commit
using its full SHA in the URL. See the Match Replay entry for PR #37.

When that commit is in the release range, the generator uses the bullet instead of its generated
summary in both the changelog and GitHub release notes. Unmatched drafts stay above the new version.
Include a PR link as well. For squash merges, the generator can match that link to the `(#123)` suffix in the commit subject.
For a GitHub merge commit with only non-conventional subjects, the generator can group the
PR into one entry. The Unreleased bullet must link to the PR and to a non-merge commit
introduced by that PR. The merge body must start with a `feat`, `fix` or `perf` title.
That title supplies What's New. An explicit `Whats-New` trailer on a member commit prevents
grouping so the original preference is preserved.

Run `node scripts/release/release.mjs minor --dry-run` to check the preview.

## Commit messages

| Prefix                                     | Changelog section  | Shown to players in What's New |
| ------------------------------------------ | ------------------ | ------------------------------ |
| `feat:`                                    | Features           | yes, as **New**                |
| `fix:`                                     | Bug Fixes          | yes, as **Fixed**              |
| `perf:`                                    | Performance        | yes, as **Better**             |
| `refactor:`, `style:`                      | Refactoring        | no                             |
| `docs:`                                    | Documentation      | no                             |
| `chore:`, `ci:`, `build:`, `test:`         | hidden             | no                             |
| `feat!:` or `BREAKING CHANGE:` in the body | ⚠ Breaking Changes | (by type)                      |

Player-facing text defaults to the commit subject. To write something friendlier, or to hide a change from players, add a trailer to the commit (or squash-merge) body:

```
fix(net): retry websocket handshake with backoff

Whats-New: Reconnecting after a network drop is much faster
```

```
feat: add admin debug overlay

Whats-New: skip
```

## Pre-release checklist

- [ ] Compare new Worker routes, HTTP methods, WebSocket paths and public assets with the [WAF allowlist](cloudflare-waf.md). Check build outputs outside `/assets/` and any paths assembled at runtime.
- [ ] Update the path table and both Block expressions as needed. Run `npm test -- test/waf.test.mjs` and confirm CI passes on the release commit candidate.
- [ ] Before deploying, compare both live Cloudflare custom rules with the documented expressions. Apply required changes only for `sekat.gsphomelab.org`. Keep the host guard on both rules and restrict writes to their intended paths.
- [ ] Preview the release notes and verify the version, migrations and deployment target.

## Releasing

Actions tab → **Release & Deploy** → **Run workflow** (on `main`) → choose `patch`, `minor` or `major`.
Tick **Preview only** to see the notes without releasing.

The workflow:

1. Runs the full CI.
2. `scripts/release/release.mjs <bump>` computes the next version from the latest `vX.Y.Z` tag, updates `package.json`, prepends `CHANGELOG.md`, and updates `public/whatsnew.json`.
3. Builds, finds the `quoridor` D1 database or creates it on the first run (`scripts/release/ensure-d1.mjs`, which fills its id into `wrangler.jsonc` for the deploy only), applies D1 migrations (`npm run db:migrate:remote`) and runs `wrangler deploy` (the Worker version is tagged with the release).
4. Only after a successful deploy: pushes the `chore(release): vX.Y.Z` commit and tag to `main` and creates the GitHub Release with the same notes.

### After deployment

- [ ] Check the production app and `GET /api/community` for successful responses. Test Quick Match, a Share link and playback. Use a designated test match with consenting participants to publish and unpublish.
- [ ] For unexpected 403 responses, compare the request path and method with Cloudflare Security Events and the two Block rules. Check Worker authorization separately.

### One-time setup

1. **Cloudflare API token**: Cloudflare dashboard → My Profile → API Tokens → Create Token → template **Edit Cloudflare Workers**. Also add the permission **Account → D1 → Edit** (needed to create the database and run migrations). Restrict it to your account.
2. **Account ID**: Cloudflare dashboard → Workers & Pages → right sidebar, "Account ID".
3. GitHub repo → Settings → Environments → `prod` → add the environment secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (repository secrets work too). The release job runs in the `prod` environment.
4. If `main` gets branch protection that blocks direct pushes, allow GitHub Actions to bypass it, since the release commit is pushed by the workflow.

## What's New in the game

`src/client/whatsnew.ts` fetches `/whatsnew.json` at boot. If the player's last seen version (localStorage `qp.whatsnew.seen`) is older than `latest`, it shows a popup with the releases they missed. First-time players see nothing. `openWhatsNew()` can open it on demand, for example from a menu button.
