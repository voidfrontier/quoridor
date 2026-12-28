# Changelog

All notable changes to this project are documented here. This file is generated from [Conventional Commits](https://www.conventionalcommits.org) by `scripts/release/release.mjs`.

## [1.11.25](https://github.com/voidfrontier/quoridor/compare/v1.11.24...v1.11.25) (2026-12-28)

### Features

- Unlock Deku at level 15, Bakugo at level 23 and All Might at level 35 in Wardrobe. ([#95](https://github.com/voidfrontier/quoridor/pull/95), [bad952b](https://github.com/voidfrontier/quoridor/commit/bad952bd92fd91dad628f24a2280cbc64db0d5d5))

## [1.11.24](https://github.com/voidfrontier/quoridor/compare/v1.11.23...v1.11.24) (2026-12-28)

### Bug Fixes

- Keep the mobile game board steady during turn changes, wall selection, and premove planning instead of jumping or resizing as the controls change. ([#94](https://github.com/voidfrontier/quoridor/pull/94), [161a29c](https://github.com/voidfrontier/quoridor/commit/161a29ce7d731f9f0eca80a2f4a4a11ed1254c4f))

## [1.11.23](https://github.com/voidfrontier/quoridor/compare/v1.11.22...v1.11.23) (2026-12-27)

### Features

- During another player's turn, tap Plan Next Moves to queue moves or walls. Tap Done Planning to save them for your turn. ([#93](https://github.com/voidfrontier/quoridor/pull/93), [e79e392](https://github.com/voidfrontier/quoridor/commit/e79e3928dbcaf463f080d45c61c598c0ddd66740))

## [1.11.22](https://github.com/voidfrontier/quoridor/compare/v1.11.21...v1.11.22) (2026-12-27)

### Features

- See GM messages and official announcements on the main menu. Look for GM Hunt on Quick Match for a chance to earn Kingslayer in a 1v1 duel. ([#92](https://github.com/voidfrontier/quoridor/pull/92), [6c9f5fd](https://github.com/voidfrontier/quoridor/commit/6c9f5fd1c6f6cf6e96c2f955b0b00deee797705e))

## [1.11.21](https://github.com/voidfrontier/quoridor/compare/v1.11.20...v1.11.21) (2026-12-27)

### Features

- Team pings glow briefly and show numbered hints in the sender’s color, with dashed wall suggestions that remain distinct from placed walls. ([#88](https://github.com/voidfrontier/quoridor/pull/88), [621d83f](https://github.com/voidfrontier/quoridor/commit/621d83f1e0510917e0d0a64b889e4bb359e7ec0c))
- Tap any unlocked wardrobe item to equip it immediately, with a clear Equipped badge and Undo; locked items remain preview-only. ([#89](https://github.com/voidfrontier/quoridor/pull/89), [385d096](https://github.com/voidfrontier/quoridor/commit/385d096587b4d2afb8e7832a1e540a1cb17ad5fe))
- Share a Community Replay link to open the match directly. New private links and newly published matches keep recorded outfits and effects. ([#90](https://github.com/voidfrontier/quoridor/pull/90), [90a693d](https://github.com/voidfrontier/quoridor/commit/90a693d7acf95af20d75ac67e92afbc3902b69ce))
- Replay chat bubbles follow pawns and stay readable longer. Throws arc toward their targets, with up to eight extra seconds per match at 1× for closely spaced reactions. ([#91](https://github.com/voidfrontier/quoridor/pull/91), [fbc76c0](https://github.com/voidfrontier/quoridor/commit/fbc76c0c85527cf2427385e43b721596e7052134))

## [1.11.20](https://github.com/voidfrontier/quoridor/compare/v1.11.19...v1.11.20) (2026-12-27)

### Features

- Unlock 22 kawaii cosmetics and watch your equipped Mochi Bunny grow through five forms from level 5 to 50. ([#87](https://github.com/voidfrontier/quoridor/pull/87), [7a83f91](https://github.com/voidfrontier/quoridor/commit/7a83f911a2b17f6f50cfcfef3f32cb01e20d0f9d))

## [1.11.19](https://github.com/voidfrontier/quoridor/compare/v1.11.18...v1.11.19) (2026-12-27)

### Bug Fixes

- Queued moves and walls stay visible during turn animations. Pass & Play now hides premove controls on shared devices. ([#86](https://github.com/voidfrontier/quoridor/pull/86), [76aa451](https://github.com/voidfrontier/quoridor/commit/76aa451e9b3d63797ad03ed768ab5cc3dd3f3771))

## [1.11.18](https://github.com/voidfrontier/quoridor/compare/v1.11.17...v1.11.18) (2026-12-27)

### Features

- Queue pawn moves and walls in every play mode, preview your route and adjust premoves or sound effects from the Game Menu. ([#85](https://github.com/voidfrontier/quoridor/pull/85), [9cba76c](https://github.com/voidfrontier/quoridor/commit/9cba76cff5568ade36181697138d18be5ab06e37))

### Refactoring

- **game:** match premove controls to the board palette and buttons ([526d407](https://github.com/voidfrontier/quoridor/commit/526d4072dc084391f1acf9586c1537b37217a9ea))
- **game:** group sound, premoves and exit in the game menu ([2594025](https://github.com/voidfrontier/quoridor/commit/25940253af37fc23657aaae783dcc085cf88d792))

## [1.11.17](https://github.com/voidfrontier/quoridor/compare/v1.11.16...v1.11.17) (2026-12-23)

### Features

- Show off your winning outfit with a 1.5× larger avatar and more room for spins, jumps and effects on the results screen. ([#83](https://github.com/voidfrontier/quoridor/pull/83), [d21945f](https://github.com/voidfrontier/quoridor/commit/d21945f9f70ee837c5f5ec9046838909497fcb45))
- Meet the Elo, online level and active streak leaders in the Hall of Fame below the play menu. ([#84](https://github.com/voidfrontier/quoridor/pull/84), [aacb31c](https://github.com/voidfrontier/quoridor/commit/aacb31c1c5a496e8465b3bbce7441f9400c32833))

## [1.11.16](https://github.com/voidfrontier/quoridor/compare/v1.11.15...v1.11.16) (2026-12-23)

### Features

- Unlock the Wheel of Adaptation at level 47. Its crystals light up as you approach the goal, and the wheel spins when you move or an opponent places a wall. ([#80](https://github.com/voidfrontier/quoridor/pull/80), [f25f25c](https://github.com/voidfrontier/quoridor/commit/f25f25c8c573c30317f879429a4e56543c371c79))
- Unlock Geto Suguru at level 30, complete with a gold sash and three orbiting purple orbs. ([#81](https://github.com/voidfrontier/quoridor/pull/81), [cec6c0d](https://github.com/voidfrontier/quoridor/commit/cec6c0d0aca44ce74cd81a621f5c486e095a298f))
- Mix and match Yuta Okkotsu’s hair, eyes, uniform and katana from level 1 in the Wardrobe. ([#82](https://github.com/voidfrontier/quoridor/pull/82), [b876e2d](https://github.com/voidfrontier/quoridor/commit/b876e2dff8fe7c5ea993ae65f9bf6253089d7876))

## [1.11.15](https://github.com/voidfrontier/quoridor/compare/v1.11.14...v1.11.15) (2026-12-23)

### Bug Fixes

- Watch Community replays with the published player skins on the board and player cards, even without a hat. ([#79](https://github.com/voidfrontier/quoridor/pull/79), [2979209](https://github.com/voidfrontier/quoridor/commit/2979209dc604b19b8f6d2f0d62b9900a3fa90b71))
- **replay:** show skins and auras without hats in player cards ([1cd4a01](https://github.com/voidfrontier/quoridor/commit/1cd4a0188b71d2ea2c4ed0b837821a3f5281d66e))

## [1.11.14](https://github.com/voidfrontier/quoridor/compare/v1.11.13...v1.11.14) (2026-12-22)

### Features

- Complete a daily quest by opening a replay, copying its link, watching a Community game or publishing with consent. The replay activity rotates daily and the match goal stays available. ([#77](https://github.com/voidfrontier/quoridor/pull/77), [56ec2ba](https://github.com/voidfrontier/quoridor/commit/56ec2bab0d1954b271eaf043506903bb755d20d2))
- Beat a GM in a 1v1 Quick Match to earn the Kingslayer badge, GM Slayer title, Royal Tyrant pet and 500 bonus XP once. Rematches do not count. ([#78](https://github.com/voidfrontier/quoridor/pull/78), [c27b52a](https://github.com/voidfrontier/quoridor/commit/c27b52a13f55673e36a9e3aae6eb6e1a70ee9464))

## [1.11.13](https://github.com/voidfrontier/quoridor/compare/v1.11.12...v1.11.13) (2026-12-22)

### Bug Fixes

- **Startup** now retries once if the game fails to load after an update and offers a Retry button if loading still fails. ([#75](https://github.com/voidfrontier/quoridor/pull/75), [f7e0222](https://github.com/voidfrontier/quoridor/commit/f7e0222c5b46019774eda2602f954a38ded35f69))

## [1.11.12](https://github.com/voidfrontier/quoridor/compare/v1.11.11...v1.11.12) (2026-12-22)

### Features

- **telegram:** copy the room code from matched alerts ([d94d2df](https://github.com/voidfrontier/quoridor/commit/d94d2dfff48f7eff6c429ee622b81f04d16d318a))

## [1.11.11](https://github.com/voidfrontier/quoridor/compare/v1.11.10...v1.11.11) (2026-12-22)

### Features

- **matchmaking:** notify the GM about open Quick Match slots via Telegram ([59a99d7](https://github.com/voidfrontier/quoridor/commit/59a99d7c0d829eb814b6d55df3b3ca1f4410c723))
- **Nicknames** — Pick your own name or keep your random one before playing online. Your browser remembers your choice. ([#72](https://github.com/voidfrontier/quoridor/pull/72), [3bd7ded](https://github.com/voidfrontier/quoridor/commit/3bd7dedeb9738cfbf77d5339027d727d0b698899))
- **Live Games** now shows new room-code games once play starts. Hosts can turn off “Show in Live Games” in the lobby to keep a game private. ([#73](https://github.com/voidfrontier/quoridor/pull/73), [4dbcc55](https://github.com/voidfrontier/quoridor/commit/4dbcc555c697b4bf20734181b60cf06b425a8ec0))

## [1.11.10](https://github.com/voidfrontier/quoridor/compare/v1.11.9...v1.11.10) (2026-12-22)

### Bug Fixes

- **Match results** now show evenly aligned replay and sharing buttons that stack on narrow screens. ([#70](https://github.com/voidfrontier/quoridor/pull/70), [14c9854](https://github.com/voidfrontier/quoridor/commit/14c9854db2c702cb132fbb6afdd925ffb4342b5f))
- **replays:** keep delete aligned with replay actions on narrow cards ([89261aa](https://github.com/voidfrontier/quoridor/commit/89261aa841698c3c4fdfefda45c288d2e7a76185))

## [1.11.9](https://github.com/voidfrontier/quoridor/compare/v1.11.8...v1.11.9) (2026-12-22)

### Features

- **Room lobby** displays equipped skins, hats, accessories and static auras on player avatars using the existing room snapshot. No extra Cloudflare requests or animated portraits. ([#69](https://github.com/voidfrontier/quoridor/pull/69), [f881385](https://github.com/voidfrontier/quoridor/commit/f88138560d4f79c280dd811bce5b108c56f1e795))
- **Community Replays** shows static pawn appearances in newly opted-in publications. Existing replay cards without appearance metadata remain plain. ([#69](https://github.com/voidfrontier/quoridor/pull/69), [50ae2d7](https://github.com/voidfrontier/quoridor/commit/50ae2d7320f8aa8348b814eaf6a71df8bfc12659))

### Documentation

- curate lobby wardrobe release notes ([fbacfd7](https://github.com/voidfrontier/quoridor/commit/fbacfd760ff882398aaebc331b281476fef310e8))
- describe new community replay portraits ([b49df44](https://github.com/voidfrontier/quoridor/commit/b49df44cb5f77d4e3d70654a9fc669ddc530e836))

## [1.11.8](https://github.com/voidfrontier/quoridor/compare/v1.11.7...v1.11.8) (2026-12-22)

### Features

- **Daily Journey** adds login streaks, rotating daily quests, bonus XP and the Starlight Traveler collection. Complete daily goals on 7, 14 and 30 days to unlock a companion, wings and crown; progress works offline and completed Journey days never reset. ([#68](https://github.com/voidfrontier/quoridor/pull/68), [7567a9a](https://github.com/voidfrontier/quoridor/commit/7567a9a08cf0aaba31e4ae46382381226101ec1c))

### Documentation

- curate Daily Journey release notes ([82e6be4](https://github.com/voidfrontier/quoridor/commit/82e6be4c72e2abc018de4bf25db970d7f8cb9bc0))

## [1.11.7](https://github.com/voidfrontier/quoridor/compare/v1.11.6...v1.11.7) (2026-12-22)

### Bug Fixes

- **replays:** preserve Champion wardrobes when sharing and publishing ([e6faf5a](https://github.com/voidfrontier/quoridor/commit/e6faf5ac8118476f4f0f5210a40cc8c8ddb2a0dd))

## [1.11.6](https://github.com/voidfrontier/quoridor/compare/v1.11.5...v1.11.6) (2026-12-22)

### Bug Fixes

- **Replays** now lets you share and publish matches that include the Champion bot’s special chat lines. ([#62](https://github.com/voidfrontier/quoridor/pull/62), [904a697](https://github.com/voidfrontier/quoridor/commit/904a69704621d56fdc3a8a29e64afee40c17d805))

## [1.11.5](https://github.com/voidfrontier/quoridor/compare/v1.11.4...v1.11.5) (2026-12-22)

### Features

- **Wardrobe** now unlocks Gojo Satoru at level 20 and Ryomen Sukuna at level 25 alongside the existing rewards. Both skins remain available to preview from level 1. ([#58](https://github.com/voidfrontier/quoridor/pull/58), [38c8940](https://github.com/voidfrontier/quoridor/commit/38c8940e3460e79ccb79ef0225b7d762cc1d556e))
- **Replays** lets you share and publish all online matches and Vs Bot Champion games. Share links contain a copy that cannot be revoked. Only Publish saves a new replay to the server. ([#59](https://github.com/voidfrontier/quoridor/pull/59), [bf2694f](https://github.com/voidfrontier/quoridor/commit/bf2694f1923f2ae0add698cf314d4fcb0d31ec28))

## [1.11.4](https://github.com/voidfrontier/quoridor/compare/v1.11.3...v1.11.4) (2026-12-22)

### Features

- **Champion** now wears the Gojo skin in solo and hotseat matches and celebrates wins with a signature “Yowaimoo~” bubble. ([#56](https://github.com/voidfrontier/quoridor/pull/56), [df7276e](https://github.com/voidfrontier/quoridor/commit/df7276ee02d88907325fecd716bf378969c72464))

### Bug Fixes

- **Wall previews** now return to normal brightness after an invalid placement attempt. ([#57](https://github.com/voidfrontier/quoridor/pull/57), [fe31cf1](https://github.com/voidfrontier/quoridor/commit/fe31cf1cb41afc61715ff4729943da6db0b621ee))

## [1.11.3](https://github.com/voidfrontier/quoridor/compare/v1.11.2...v1.11.3) (2026-12-22)

### Bug Fixes

- **Champion** now defends its route in 1v1 matches and checks which path can secure a win when both players run out of walls. ([#54](https://github.com/voidfrontier/quoridor/pull/54), [8b29922](https://github.com/voidfrontier/quoridor/commit/8b29922dbd96bbff8729382a7e08e41bb7c87e2a))

## [1.11.2](https://github.com/voidfrontier/quoridor/compare/v1.11.1...v1.11.2) (2026-12-22)

### Other Changes

- Preserve v1.11.1 wardrobe contracts and share layered jelly rendering across PixiJS and SVG ([bda514e](https://github.com/voidfrontier/quoridor/commit/bda514efa594117b029ab1e3d07c5eefc1413a86))
- Animate jelly movement, reactions and fitted accessories with a local Phase C preview ([53adcef](https://github.com/voidfrontier/quoridor/commit/53adcef8c0e4a32ecc988de878eddfb25e38eb1a))
- Share victory choreography across board, wardrobe and results and add Meltdown ([1739249](https://github.com/voidfrontier/quoridor/commit/173924944c802f986bb4258edd7a5320f7883388))
- Add Phase E wardrobe items, local board effects and sprite previews ([c07f099](https://github.com/voidfrontier/quoridor/commit/c07f099fe53cbdd52b43d21a654851eccd5d0487))
- Add Gojo and Sukuna jelly skins from supplied references and update wardrobe backlog ([9041267](https://github.com/voidfrontier/quoridor/commit/90412672afcc1dcaa2f22690d9e43b395812ce8d))
- **Wardrobe** lets you dress your jelly as Gojo or Sukuna, share animated effects in online matches, and celebrate with Meltdown, Gravity Bloom or Crimson Cross. ([#53](https://github.com/voidfrontier/quoridor/pull/53), [406fbe6](https://github.com/voidfrontier/quoridor/commit/406fbe638e52b7dec907a165284cf06c6f0d41b8))

## [1.11.1](https://github.com/voidfrontier/quoridor/compare/v1.11.0...v1.11.1) (2026-12-21)

### Bug Fixes

- **Bots** now favor the shortest safe route when they run out of walls and avoid giving opponents easy jumps when an equally short route is available. ([#52](https://github.com/voidfrontier/quoridor/pull/52), [8c81b04](https://github.com/voidfrontier/quoridor/commit/8c81b04ab3bc3cfcdf5203a7b53d8817bd21f149))

## [1.11.0](https://github.com/voidfrontier/quoridor/compare/v1.10.0...v1.11.0) (2026-12-21)

### Features

- **Wardrobe** lets you try fantasy collections before unlocking them, save three outfits, and earn badges in online matches. ([#47](https://github.com/voidfrontier/quoridor/pull/47), [2cb7029](https://github.com/voidfrontier/quoridor/commit/2cb7029929800824224273bc9ae405edf699de0e))
- **2v2 Team Battle** lets four players team up online, share private tactical pings, and win when either teammate reaches the opposite edge. Results count toward wins and games without changing Elo. ([#49](https://github.com/voidfrontier/quoridor/pull/49), [dc8d7a3](https://github.com/voidfrontier/quoridor/commit/dc8d7a32185a2891b01993c365b9e328fbec2a48))
- **Wardrobe expansion** adds 12 accessories, three evolving hats and three Mythic dances. Earn titles and exclusive companions through online badge tiers. ([#50](https://github.com/voidfrontier/quoridor/pull/50), [4c0c445](https://github.com/voidfrontier/quoridor/commit/4c0c44544f7650dffa21074eb24745aac1dd6245))

## [1.10.0](https://github.com/voidfrontier/quoridor/compare/v1.9.1...v1.10.0) (2026-12-19)

### Features

- **Community Replays** lets you publish Quick Matches with player nicknames, watch the latest matches, and unpublish from the same browser. ([#44](https://github.com/voidfrontier/quoridor/pull/44), [49440ea](https://github.com/voidfrontier/quoridor/commit/49440eadeb4d3aaca8c621454c3b6b9fd3e2619d))

### Bug Fixes

- **Room alarms and turn timers** now preserve the active player's remaining time across other players' disconnects, returns and forfeits, and resume the paused clock after an undo vote expires. Empty rooms get a cleanup deadline, occupied rooms avoid repeated idle alarms, and active matches refresh their Live Games listing. ([#40](https://github.com/voidfrontier/quoridor/pull/40), [4f947c9](https://github.com/voidfrontier/quoridor/commit/4f947c981a6c72429268320fd31d88f33b7f7136))
- **Quick Match** retries temporary room setup failures while preserving queue time, avoids duplicate matches and waits for a confirmed room before sending players to it. ([#41](https://github.com/voidfrontier/quoridor/pull/41), [7e2f43f](https://github.com/voidfrontier/quoridor/commit/7e2f43f1a4188fd7e980348a960de63dbe66f342))
- **Match results** now retry temporary database failures without duplicating history, wins or rating changes. Quick Match replay links recover independently and keep their original expiry. ([#42](https://github.com/voidfrontier/quoridor/pull/42), [8081630](https://github.com/voidfrontier/quoridor/commit/8081630e479ea3d46f5f2499ff5f3f67178491fc))

### Performance

- **Online rooms and leaderboard** now use automatic WebSocket keepalive replies and a 30-second edge cache for public rankings to reduce Cloudflare Durable Object work and D1 queries. ([#43](https://github.com/voidfrontier/quoridor/pull/43), [487c8bb](https://github.com/voidfrontier/quoridor/commit/487c8bbb666989bbfd64e247c3142ee5641dee72))

## [1.9.1](https://github.com/voidfrontier/quoridor/compare/v1.9.0...v1.9.1) (2026-12-19)

### Features

- **Full-screen replays** use the gameplay board with player cards, rotation, move shortcuts and a timeline for emotes and throws. Filter the replay library by online or local matches and revisit older recordings. Quick Match sharing uses links only. Replay downloads have been removed. ([#39](https://github.com/voidfrontier/quoridor/pull/39), [7fc0fca](https://github.com/voidfrontier/quoridor/commit/7fc0fca15a7ac612ddf891e6386cdf3ceb4a25eb))

## [1.9.0](https://github.com/voidfrontier/quoridor/compare/v1.8.2...v1.9.0) (2026-12-19)

### Features

- **Match Replay** lets you revisit your last 20 matches on this device, step through moves, emotes and throws, and share Quick Match replays for 30 days. ([#37](https://github.com/voidfrontier/quoridor/pull/37), [612b70a](https://github.com/voidfrontier/quoridor/commit/612b70ad74bd476039c1291337633f1c54763245))

### Refactoring

- use Quoridor Party cards and controls for replays and refresh screenshots ([e089f7e](https://github.com/voidfrontier/quoridor/commit/e089f7e330ecfd958fc359aa4b55a1227ac8aa0e))

### Documentation

- Cloudflare WAF path allowlist ([2cb5acd](https://github.com/voidfrontier/quoridor/commit/2cb5acd84c36b024170ec62615cad030885d2d51))
- format WAF doc ([11a1ede](https://github.com/voidfrontier/quoridor/commit/11a1ede2d6443b2d6f7d7746f5dd8d1312d2f01c))
- track reliability gaps and regression checks from v1.8.2 review ([c7e9419](https://github.com/voidfrontier/quoridor/commit/c7e9419ec975667218cc15addf7e92ad5f92823c))
- show the replay library, mobile emotes and desktop throws ([f0cd798](https://github.com/voidfrontier/quoridor/commit/f0cd79871d424298aeab04e349924c89e715064e))

## [1.8.2](https://github.com/voidfrontier/quoridor/compare/v1.8.1...v1.8.2) (2026-12-07)

### Features

- always-open emote and quick chat panel on desktop ([26c051c](https://github.com/voidfrontier/quoridor/commit/26c051c1c3a953ac0a5bac812014e294d37322b0))

## [1.8.1](https://github.com/voidfrontier/quoridor/compare/v1.8.0...v1.8.1) (2026-12-07)

_Maintenance release._

## [1.8.0](https://github.com/voidfrontier/quoridor/compare/v1.7.2...v1.8.0) (2026-12-07)

### Features

- ready-made speech bubbles in many tones, said by players and bots ([0296f8e](https://github.com/voidfrontier/quoridor/commit/0296f8e4df1027f456dc4b57280b30ed60fca695))
- game master mode from a secret localStorage key ([50b87a5](https://github.com/voidfrontier/quoridor/commit/50b87a5b7d9608aaf111e4818914c5a02f279dff))
- Champion bot level above Hard, with a cocky number-one voice ([c5e6b2f](https://github.com/voidfrontier/quoridor/commit/c5e6b2f962e8ec68c06df8bf887bea83cfbeedc7))
- open the GM door with 7 quick taps on the version label ([23c6ba8](https://github.com/voidfrontier/quoridor/commit/23c6ba8e1300c0620471ebbee9eea4951c847754))

### Documentation

- sequence diagrams for GM mode ([f3c3a03](https://github.com/voidfrontier/quoridor/commit/f3c3a033d9f80dc0d6ca8f2fb7600ca02770b1a4))

## [1.7.2](https://github.com/voidfrontier/quoridor/compare/v1.7.1...v1.7.2) (2026-12-06)

### Performance

- pause the online players heartbeat to save free-plan quota ([00677f8](https://github.com/voidfrontier/quoridor/commit/00677f870b0ba567456064b848117c95a888e372))
- send analytics through the PostHog managed proxy instead of the Worker ([205a3a6](https://github.com/voidfrontier/quoridor/commit/205a3a625696bb4f027ca70bd23e390b3076170c))

## [1.7.1](https://github.com/voidfrontier/quoridor/compare/v1.7.0...v1.7.1) (2026-12-06)

### Bug Fixes

- stop a finished room from re-firing its alarm in a tight loop ([15dc550](https://github.com/voidfrontier/quoridor/commit/15dc5504b593550e225e31676f3910644d399887))

## [1.7.0](https://github.com/voidfrontier/quoridor/compare/v1.6.0...v1.7.0) (2026-12-06)

### Features

- throw stickers across the board from pawn to pawn ([af013e9](https://github.com/voidfrontier/quoridor/commit/af013e9a3037bdd415356e028aa710ced366c0f7))

### Bug Fixes

- grow the iOS home-screen app to the full screen height ([49b6ed3](https://github.com/voidfrontier/quoridor/commit/49b6ed3b410d0d004616fd81483ac73fb160c1e5))
- stop leaking board tweens, timers and old menus after leaving a game ([b172b8f](https://github.com/voidfrontier/quoridor/commit/b172b8ffdd1bae54093cfb9eb6521a7892fe9ff2))

## [1.6.0](https://github.com/voidfrontier/quoridor/compare/v1.5.2...v1.6.0) (2026-12-06)

### Features

- taunts, throwable stickers, emote combos and victory dances ([6085b24](https://github.com/voidfrontier/quoridor/commit/6085b24f38cea3c90910e02e436527632afe5792))

### Bug Fixes

- fill the iOS home-indicator strip and use an emoji undo icon ([2d31ce4](https://github.com/voidfrontier/quoridor/commit/2d31ce44ebc90f5612d891e28126d555382f0337))
- centre emotes in the picker on iOS and open it under its button ([d6354cb](https://github.com/voidfrontier/quoridor/commit/d6354cbdcfd9e4d70e3f16bf2a84ffcd11082b7d))

## [1.5.2](https://github.com/voidfrontier/quoridor/compare/v1.5.1...v1.5.2) (2026-12-06)

### Bug Fixes

- extend the background under the iOS home indicator ([365517e](https://github.com/voidfrontier/quoridor/commit/365517e0547c6b38a8502763a8205d2c32adcb49))

## [1.5.1](https://github.com/voidfrontier/quoridor/compare/v1.5.0...v1.5.1) (2026-12-06)

### Bug Fixes

- keep UI clear of the iOS notch and status bar in the installed app ([bd71046](https://github.com/voidfrontier/quoridor/commit/bd71046b031605437d286a00e3bbad668cdbf3a6))

## [1.5.0](https://github.com/voidfrontier/quoridor/compare/v1.4.0...v1.5.0) (2026-12-05)

### Features

- unlock hats, wall styles and emotes with XP ([70b22ee](https://github.com/voidfrontier/quoridor/commit/70b22ee10f6d36f2bb90a7197bb49ad3fdb5d1d6))

### Bug Fixes

- **game:** start every turn in Move mode on touch screens ([5cc7f0e](https://github.com/voidfrontier/quoridor/commit/5cc7f0e92cce849fc638dd571ae3296f54760867))

## [1.4.0](https://github.com/voidfrontier/quoridor/compare/v1.3.0...v1.4.0) (2026-12-04)

### Features

- Live Games list to watch public games ([0595606](https://github.com/voidfrontier/quoridor/commit/059560677af80cb719ed86072e8975e7176f1d82))

### Bug Fixes

- calmer background patterns and a plain Solid option ([1cb5766](https://github.com/voidfrontier/quoridor/commit/1cb576658c62a8adab9bca21c2b384f5a56f7a2b))
- plain Solid background by default ([9329e02](https://github.com/voidfrontier/quoridor/commit/9329e024b712e776c65c82cc1cb2af2f2579e585))

## [1.3.0](https://github.com/voidfrontier/quoridor/compare/v1.2.0...v1.3.0) (2026-12-04)

### Features

- patterned backgrounds with a picker (polka, confetti, board, halftone, shuffle) ([88cfbe7](https://github.com/voidfrontier/quoridor/commit/88cfbe7835cec8590754da8b46c7906c8f1a9703))

## [1.2.0](https://github.com/voidfrontier/quoridor/compare/v1.1.0...v1.2.0) (2026-12-04)

### Features

- undo a move when the opponents agree ([cb28f79](https://github.com/voidfrontier/quoridor/commit/cb28f791cb3ea4d6291403ab37c319866ae295cc))

## [1.1.0](https://github.com/voidfrontier/quoridor/compare/v1.0.0...v1.1.0) (2026-12-04)

### Features

- show the app version in the corner of the screen ([87b6957](https://github.com/voidfrontier/quoridor/commit/87b6957203c5379ff253097e8482efd896a06df8))
- **seo:** add meta tags, share image, robots.txt and sitemap ([d21f2b2](https://github.com/voidfrontier/quoridor/commit/d21f2b22f43840cc080f3b873cc8ab6b6ab64ae5))
- **pwa:** make the installed app comfortable to play on phones ([09f9fe3](https://github.com/voidfrontier/quoridor/commit/09f9fe35dc382a9a3e60d6d2fdb95d46bbf5f0ca))
- show how many players are online on the main menu ([dbd12df](https://github.com/voidfrontier/quoridor/commit/dbd12dfcd37918f7c7c131789b0c908e68bce5fc))
- watch online games as a spectator ([2c32d44](https://github.com/voidfrontier/quoridor/commit/2c32d44442b75f11a9c1080233b4dbd5d3c732e0))

### Bug Fixes

- **ui:** stop the action bar squashing the board on phones ([357162a](https://github.com/voidfrontier/quoridor/commit/357162a9b3ce3fe2b27dc6988928aa9b33801ee5))

### Refactoring

- move the online pill hookup away from the What's New lines ([c509e70](https://github.com/voidfrontier/quoridor/commit/c509e70bf3fe6cd9ecedb853936d130ab78f3e9d))

### Other Changes

- Add What's New button to the main menu ([25a5059](https://github.com/voidfrontier/quoridor/commit/25a5059464b689508a09e0f5eab8df408cfa7370))

## 1.0.0 (2026-12-03)

### Features

- add game client with PixiJS board, synthesized SFX and all play modes ([93bd40c](https://github.com/voidfrontier/quoridor/commit/93bd40ca239906cea6dc6e15151aaf4ed7fd4676))
- polish lobby, PWA assets and docs ([0c2861d](https://github.com/voidfrontier/quoridor/commit/0c2861d3012b4fe162ba4f7831ab0b80f05fdedb))
- add PostHog analytics and session replay ([dc42c21](https://github.com/voidfrontier/quoridor/commit/dc42c211e8e283c9aa1c2687992fe8091a5fc17c))

### Documentation

- add gameplay GIF and screenshots to README ([4a684d9](https://github.com/voidfrontier/quoridor/commit/4a684d914dda7b586211020f5274cc1cd45f0a36))

### Other Changes

- Initial commit ([d5a9836](https://github.com/voidfrontier/quoridor/commit/d5a9836142ec0cdc980121856d417c418093a5c0))
- Add rules engine, bots, and Cloudflare server (rooms, matchmaking, D1) ([6762e36](https://github.com/voidfrontier/quoridor/commit/6762e364322ffc2a92013ac4d3989cdfa98ae58a))
