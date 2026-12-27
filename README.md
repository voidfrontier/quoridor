# Quoridor Party

A loud, bouncy, multiplayer Quoridor for phones and desktops. Hop your pawn to the other side, slam walls in
front of your friends, send emotes, and celebrate with confetti.

- **Modes:** Quick Match (random matchmaking), Play with Friends (room code / share link), Vs Bot, Pass & Play
  (one device). Every mode supports 2 or 4 players.
- **Online rules:** 30 second turns. Time out and an automatic move is made for you; 3 timeouts and you forfeit.
  Disconnect and you have 30 seconds to come back before a bot takes over your seat (you get it back when you
  reconnect). Four-player Free For All fills empty seats with bots after 45 seconds.
- **Undo with approval:** tap ↶ Undo to ask to take back your last move. It only happens if every other human
  player says OK (10 seconds to answer online, the turn clock pauses meanwhile); bots always agree. 3 per player
  per game, one request per move, and only before another human has moved.
- **Bots:** easy, medium and hard, running in the browser for local games and on the server for bot seats.
- **Guests only:** a nickname and a random id stored in the browser. Rated online matches feed a shared Elo leaderboard.

## Hall of Fame

The home menu shows the Elo leader, highest online level (ordered by XP), and longest active online streak.
After migration 0008, completed online matches reaching round four earn base game and win XP.
The day boundary is midnight UTC. Playing yesterday keeps a streak active through today.
Bot-controlled finishes earn no online XP or streak credit for that seat.
Local Daily Journey XP, first-win bonuses and past games do not seed these two rankings.
A verified GM room connection permanently excludes that guest ID from public rankings.
Migration 0010 excludes historical GM opponents proven by Kingslayer awards in 1v1 Quick Matches.
Other past GM guests cannot be identified until they reconnect in GM mode.
Allow GET /api/hall-of-fame through the WAF. Public snapshots are cached for 15 minutes.
Apply migrations 0008 through 0010 together. One indexed day key per eligible guest per UTC day
lets delayed results reconnect a streak. The public rating index also serves the Elo leaderboard.
Opening a card checks only that category outside the shared cache and updates the displayed leader.
The original badge session associated with the guest's first verified match can download or share the
1080 × 1920 PNG. Other browsers can preview it. The original browser retains a card-only proof
in local storage for cookie loss. Clearing both removes export access. This proof cannot claim badges.
Cards use the last recorded online outfit and the current UTC date. Rendering stays in the browser.

## Daily Journey

Open the Daily Journey card on the menu to check in, track your login streak, and complete rotating daily quests. Any two quests earn a daily XP bonus; all three earn an extra bonus. Complete the daily goal on 7, 14 and 30 days to collect Starlight Pal, Starlight Wings and Starlight Crown. Earned collection days never reset when a streak ends. Progress and rewards stay in this browser and work offline; they are not verified competitive entitlements. See [the Daily Journey guide](docs/daily-journey.md) for reward rules and development guidance.

## 2v2 Team Battle

Choose **Quick Match** or **Play with Friends**, then **4 Players → 2v2 Team Battle**.
Four people are required to start or rematch. Quick Match uses Opposite and has its own queue.
In a room, join an open slot or request a swap. The host can shuffle teams and choose Opposite,
Parallel, Adjacent or Random. Random reveals the formation when play starts.

Each player has five walls. Turns go clockwise, so teammates may play back to back.
Reach your opposite edge to win for your team. A player who forfeits still takes a loss.
Results count toward games and wins without changing Elo. Rematches keep teams and formation.

Tap **Ping**, then a square, pawn or legal wall gap. Repeat to remove a ping.
Each player’s three active pings are numbered in order and pulse briefly on arrival. Wall hints
use a dashed slot, not a placed wall. A fourth replaces the oldest. Your pings clear
when your teammate acts. Opponents, spectators and replay viewers cannot see them.

## Match replays

Choose **Watch replay** after a win or open **Replays** on the main menu. This browser keeps the last 20
completed recordings across game modes in local storage. Clearing site data removes these copies. Anyone
using the same browser profile can watch them.

The full-screen viewer starts after one second. Tap the board or press Space to pause. Swipe or use
the arrow keys to step between moves, skipping reactions. Hold Shift to jump five steps. Home and End
seek to the first and last positions. Use R to rotate, M to toggle effects, and Escape to go back.
Select a timeline marker to revisit an individual reaction or choose from a group of nearby events.

Settings remember playback speed (0.5× to 4×), reaction visibility, spectator reactions, timeline
markers and the two-second cap on waits. Disable the cap for original intervals. Move animations
finish before advancing. The library supports online and local filters and deleting device copies.
The viewer returns to the library, results screen or main menu depending on how it was opened.

Version 2 saves starting cosmetics, match mode and bot control changes. The viewer seat stays on
the device. Shared links and older recordings default to Player 1. Older recordings without mode
metadata or a share code appear under All with an unknown mode.

- **Share** copies a self-contained link for new online and Vs Bot Champion games. The compressed URL
  fragment contains names, recorded outfits, moves and reactions. It omits publishing credentials. The link
  never uploads the replay to D1 and cannot be revoked. Some messaging apps may truncate long links.
  Older Quick Match links still use their original 30-day server lifetime.
- Online players receive the replay at game end. Spectators cannot publish. Pass & Play and
  other Vs Bot difficulties stay on the device.
- Recording stops at the winning move or forfeit. The first 120 reactions include bot chatter and anonymous
  spectator reactions. A round with over 600 recorded events or no winner is skipped. Reactions since the
  last room save may be lost if a room hibernates before its next checkpoint.

**Community Replays** lists 20 published matches per page. Choose **Publish replay** on the results
screen or in **My Replays**. Ask the other players first. Nicknames, moves and reactions become public. With confirmation, the listing shows pawn portraits and playback includes recorded outfits and effects. Older entries without appearance data keep plain avatars.
Quick Match, public and private rooms, and Team Battle use server-signed recordings. Vs Bot Champion
is labeled local. The server checks legal play and a finished game but cannot verify the bot's identity.

Anyone can use **Share link** on a Community card or in the viewer. The `/#community=<public-id>`
link opens that match directly and stops working on unpublish or expiry. Private copies remain playable.

Only Publish uploads a new replay to D1. The first publisher can unpublish from the same browser, even
after the local game rotates out of the last 20. Clearing site data loses this control. Unpublish deletes
the new server copy. Previously shared private links are independent. Online publication expires 30 days after
the game ends, Champion 30 days after it starts. A daily cron removes expired rows.

Apply migrations through `0007_replay_signing.sql` before deployment. Keep the signing table private
and stable across deployments. Uploads are capped at 256 KiB and the Worker rate limit is 10 PUT
requests per minute per IP at each location. Match statistics continue to be recorded separately.

## Showcase

<p align="center">
  <img src="docs/media/gameplay.gif" alt="A full 4-player game: pawns hop, walls slam down, danger auras flare and confetti bursts for the winner" width="640">
</p>

<p align="center">
  <img src="docs/media/desktop-game.png" alt="Desktop: playing a hard bot, with glowing move targets and a green wall preview" width="720">
</p>

<table align="center">
  <tr>
    <td align="center"><img src="docs/media/phone-online.png" alt="Online match on a phone with an emote bubble and turn timer" width="220"><br><sub>Online match + emotes</sub></td>
    <td align="center"><img src="docs/media/phone-danger.png" alt="4 players, a pawn one step from winning triggers a warning banner and fire aura" width="220"><br><sub>"One step away!" drama</sub></td>
    <td align="center"><img src="docs/media/phone-confetti.png" alt="Confetti over a wall-filled 4-player board" width="220"><br><sub>Victory confetti</sub></td>
    <td align="center"><img src="docs/media/phone-lobby.png" alt="Private room lobby with a shareable room code" width="220"><br><sub>Room code lobby</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/media/desktop-menu.png" alt="Main menu with Quick Match, Play with Friends, Vs Bot and Pass and Play" width="560">
</p>

Screenshots and the GIF are produced by `scripts/showcase/` (see [Refreshing the showcase](#refreshing-the-showcase)).

## Stack (everything fits the Cloudflare free plan)

| Part | Tech |
| --- | --- |
| Frontend | Vite + TypeScript, PixiJS 8 (board), GSAP (animation), Web Audio synth for all SFX and music (no audio files) |
| Server | One Cloudflare Worker: static assets + JSON API + WebSockets |
| Game rooms | Durable Object `Room`, one per room, SQLite-backed, WebSocket Hibernation, alarms for the turn timer, reconnect window and bot turns |
| Matchmaking | Durable Object `Matchmaker` (single global instance) |
| Database | D1: guest profiles, ratings, match history |
| PWA | `manifest.webmanifest` + a small service worker so local modes work offline |
| Analytics | PostHog (free tier) events and session replay, sent through PostHog's free managed reverse proxy at `sinyal.gsphomelab.org`. See [docs/analytics.md](docs/analytics.md) |

The rules engine in `src/shared/rules.ts` is shared by the client and the server. The server is authoritative:
every move and wall is validated there (wall overlap/crossing, path-to-goal check for every player, straight and
diagonal jumps).

```
src/shared/   rules engine, bots, wire protocol
src/server/   Worker entry, Room + Matchmaker Durable Objects, D1 queries
src/client/   UI screens, PixiJS board, audio, networking
migrations/   D1 schema
test/         Vitest unit tests (rules + bots)
scripts/      e2e-server.mjs: end-to-end test against a running server
```

## Develop

For AI-assisted work, start with [AGENTS.md](AGENTS.md) and the [agent workflow](docs/agent-workflow.md). Use Node 22 as in CI.

See the [wardrobe authoring guide](docs/wardrobe/README.md) for sprite templates, multiplayer compatibility and visual regression checks. For client bottlenecks and iOS testing, see the [performance telemetry guide](docs/performance.md).

```bash
npm ci
npm run db:migrate:local      # create the local D1 tables
npm run build                 # build the frontend into ./dist
npx wrangler dev              # Worker + Durable Objects + D1 + assets on http://localhost:8787
```

For hot reload of the frontend, keep `wrangler dev` running and also run `npm run dev` (Vite on :5173 proxies
`/api` and WebSockets to :8787).

Tests:

```bash
npm test                      # rules and bot unit tests
npm run test:e2e:local        # builds, migrates and starts a disposable local Worker
npm run test:e2e              # needs `wrangler dev` running; add -- --slow to also test timeouts and bot takeover (~65s)
npm run typecheck
```

## Deploy to Cloudflare (free plan)

Normally you release from GitHub Actions: add the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets and
run **Release & Deploy**. It creates the D1 database on the first run. See [docs/releasing.md](docs/releasing.md).

Optional GM notifications: [Telegram Quick Match setup](docs/telegram.md).

Manual deploy from your machine:

1. `npx wrangler login`
2. `npx wrangler d1 create quoridor` and paste the printed `database_id` into `wrangler.jsonc`.
3. `npm run db:migrate:remote`
4. `npm run deploy`

Wrangler prints the `*.workers.dev` URL. Free plan notes: Durable Objects must be SQLite-backed (already
configured), and daily limits apply (100k Worker/DO requests, D1 5M rows read and 100k written).

## Controls

- **Desktop:** click a glowing cell to move. Hover a groove between cells to preview a wall, click to place it,
  right-click or `R` to rotate. `W` toggles wall mode, `Esc` cancels.
- **Phone:** tap a glowing cell to move. Tap **Wall**, tap where you want it, then tap again (or ✓ Place) to drop it.
  **Rotate** flips it.

## Refreshing the showcase

The images in `docs/media/` come from headless Chromium (Playwright, install it with `npm i -D playwright` if you
don't have it) driving a local build. With `wrangler dev` running on
:8787 (build with `VITE_POSTHOG_KEY= npm run build` so the captures don't send analytics), run:

```bash
node scripts/showcase/stills.mjs        # PNG screenshots -> docs/media/
node scripts/showcase/gameplay.mjs      # frame-exact 15 fps capture of a 4-bot game -> docs/media/gameplay.gif (needs ffmpeg)
```

The GIF capture uses Playwright's fake clock, so every animation frame is recorded at exactly 15 fps however slow
the machine is.

### SEO and share image

`index.html` carries the title, description, canonical link, Open Graph/Twitter tags and JSON-LD. Absolute URLs use
`%SITE_URL%`, which the build fills from `VITE_SITE_URL` in `.env.production` (currently `https://sekat.gsphomelab.org`);
the build also writes `robots.txt` and `sitemap.xml` for that origin. Change the variable if the domain moves.
The share image and favicons are rendered from `scripts/og/share-card.html` and `public/icon.svg`:

```bash
node scripts/og/render.mjs              # -> public/og-image.jpg, apple-touch-icon.png, favicon-32.png, favicon.ico
```
