# Cloudflare WAF allowlist

Production (`sekat.gsphomelab.org`) sits behind two WAF custom rules that block every
request whose path or method the game never uses. Blocked requests stop at the edge, so
they never reach the Worker and cost no Workers or Durable Object quota.

**Keep this file and the rules in sync.** When you add a Worker route in
`src/server/index.ts`, a file in `public/`, or a build output outside `/assets/`, add it
here and in the Cloudflare dashboard (Security → WAF → Custom rules) before you deploy,
or that path will answer 403 in production.

## Allowed paths

| Path                                                                                                                                                          | Methods                 | Notes                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------- |
| `/`                                                                                                                                                           | GET                     | App shell. Room links are `/?room=CODE` (`&watch=1`): query, not path.    |
| `/index.html`                                                                                                                                                 | GET                     | Service worker precache / offline fallback                                |
| `/sw.js`                                                                                                                                                      | GET                     | Service worker, fetched by the browser on every update check              |
| `/manifest.webmanifest`                                                                                                                                       | GET                     | PWA manifest                                                              |
| `/whatsnew.json`                                                                                                                                              | GET                     | What's New popup                                                          |
| `/robots.txt`, `/sitemap.xml`                                                                                                                                 | GET                     | Emitted by the SEO build plugin                                           |
| `/favicon.ico`, `/favicon-32.png`, `/icon.svg`, `/icon-192.png`, `/icon-512.png`, `/icon-maskable-192.png`, `/icon-maskable-512.png`, `/apple-touch-icon.png` | GET                     | Icons (`public/`)                                                         |
| `/og-image.jpg`                                                                                                                                               | GET                     | Share preview image, fetched by chat apps and social crawlers             |
| `/assets/*`                                                                                                                                                   | GET                     | Vite output with hashed names (JS, CSS, PixiJS chunks, bot web worker)    |
| `/api/health`                                                                                                                                                 | GET                     | Health check                                                              |
| `/api/rooms`                                                                                                                                                  | POST                    | Create a room                                                             |
| `/api/rooms/{CODE}`                                                                                                                                           | GET                     | Room info                                                                 |
| `/api/rooms/{CODE}/ws`                                                                                                                                        | GET (WebSocket upgrade) | Room socket (players and spectators)                                      |
| `/api/match`                                                                                                                                                  | GET (WebSocket upgrade) | Quick Match queue                                                         |
| `/api/presence`                                                                                                                                               | GET, POST               | GET for the Live Games badge; POST heartbeats (paused, `PRESENCE_PAUSED`) |
| `/api/achievements`                                                                                                                                           | GET, POST               | Read private badge progress and initialize the browser cookie             |
| `/api/cups` | GET, POST | List public tournaments or create a tournament |
| `/api/cups/{id}` | GET, POST | Subscribe via WebSocket or perform a tournament action |
| `/api/live`                                                                                                                                                   | GET                     | Live Games list                                                           |
| `/api/leaderboard`                                                                                                                                            | GET                     | Leaderboard                                                               |
| `/api/profile/{id}`                                                                                                                                           | GET                     | Player profile                                                            |
| `/api/replays/{code}`                                                                                                                                         | GET                     | Unlisted replay from a Share link                                         |
| `/api/community`                                                                                                                                              | GET                     | Latest public matches. Pagination uses query parameters.                  |
| `/api/community/{id}`                                                                                                                                         | GET, PUT, DELETE        | GET by public ID. PUT publishes and DELETE unpublishes by replay code.    |
| `/cdn-cgi/*`, `/.well-known/*`                                                                                                                                | any                     | Cloudflare's own endpoints and certificate validation                     |

The table lists app requests. The edge permits GET and HEAD on listed paths.
Only the four POST paths, the tournament item prefix for POST and the community item prefix for PUT and DELETE accept writes.
The Worker checks IDs and requires a participant key to publish. Only the publisher can unpublish. The same-origin client
does not need OPTIONS or PATCH. Fonts come from Google Fonts and analytics from
`sinyal.gsphomelab.org` (DNS only), so neither passes through this rule.

## Rule 1: block unknown paths (action: Block)

```
(http.host eq "sekat.gsphomelab.org" and not (
  http.request.uri.path in {"/" "/index.html" "/sw.js" "/manifest.webmanifest" "/whatsnew.json" "/robots.txt" "/sitemap.xml" "/favicon.ico" "/favicon-32.png" "/icon.svg" "/icon-192.png" "/icon-512.png" "/icon-maskable-192.png" "/icon-maskable-512.png" "/apple-touch-icon.png" "/og-image.jpg" "/api/health" "/api/rooms" "/api/match" "/api/presence" "/api/achievements" "/api/cups" "/api/live" "/api/leaderboard" "/api/community"}
  or starts_with(http.request.uri.path, "/assets/")
  or starts_with(http.request.uri.path, "/api/rooms/")
  or starts_with(http.request.uri.path, "/api/cups/")
  or starts_with(http.request.uri.path, "/api/profile/")
  or starts_with(http.request.uri.path, "/api/replays/")
  or starts_with(http.request.uri.path, "/api/community/")
  or starts_with(http.request.uri.path, "/cdn-cgi/")
  or starts_with(http.request.uri.path, "/.well-known/")
))
```

## Rule 2: block unexpected methods (action: Block)

```
(http.host eq "sekat.gsphomelab.org" and (
  not http.request.method in {"GET" "HEAD" "POST" "PUT" "DELETE"}
  or (http.request.method eq "POST" and not http.request.uri.path in {"/api/rooms" "/api/presence" "/api/achievements" "/api/cups"} and not starts_with(http.request.uri.path, "/api/cups/"))
  or (http.request.method in {"PUT" "DELETE"} and not starts_with(http.request.uri.path, "/api/community/"))
))
```

## Verification

Run `npm test -- test/waf.test.mjs` before release. CI runs this as part of the full suite.
It checks literal API routes and the current Worker regex patterns against the table,
checks public files and compares the documented rule paths and write restrictions.
Review computed paths and changes to method handling manually. The test cannot inspect
the live Cloudflare configuration. See the [release checklist](releasing.md#pre-release-checklist).

## Gotchas

- **Always keep the `http.host` condition.** Custom rules apply to the whole
  `gsphomelab.org` zone; without it the rule also blocks every other subdomain.
- **Deep links are fine**: rooms use `/?room=CODE` and replay links use `/?replay=CODE`, and the WAF checks only the path. If a
  route ever moves into the path (say `/r/CODE`), add it here first. The Worker's
  single-page-app fallback would serve it, but the WAF would block it.
- **Service worker**: if `/sw.js` is blocked, installed players stay on their cached
  version and never get updates; if `/index.html` or an `/assets/*` file is blocked, the
  new worker fails to install. Test an update after changing the rules.
- **workers.dev**: the WAF does not cover `quoridor-party.<account>.workers.dev`. Set
  `"workers_dev": false` in `wrangler.jsonc` (and turn off preview URLs) if that hostname
  should be closed too.
- Free plan: 5 custom rules, no regex (`matches`); `in {}` and `starts_with()` are fine.
  These two rules are far below the 4,096-character expression limit.
