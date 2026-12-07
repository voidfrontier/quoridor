# GM mode (easter egg)

A guest whose browser holds the GM key in localStorage `qp.gm` is a game master:
every cosmetic is unlocked and a 👑 GM tag shows on their player card.
The key itself is never in the repo: `src/shared/gm.ts` only has its SHA-256.

## Unlocking (Secret door)

```mermaid
sequenceDiagram
    autonumber
    actor GM as Game master
    participant UI as Menu (version label)
    participant Door as Secret door popup
    participant P as progress.ts
    participant LS as localStorage

    GM->>UI: tap version label
    Note over UI: tap 1 waits 0.5 s, then opens What's New<br/>unless another tap comes
    GM->>UI: tap x7 within 3 s (label wiggles from tap 4)
    UI->>Door: openGmDoor()
    GM->>Door: type key, press Unlock
    Door->>Door: 5 misses? locked 30 s
    Door->>P: activateGm(key)
    P->>P: SHA-256(key) == GM_HASH ?
    alt match
        P->>LS: setItem('qp.gm', key)
        P-->>Door: true
        Door-->>GM: confetti, "Welcome, Game Master"
        P-->>UI: listeners: chip shows 👑 GM, level() = max
    else no match
        P-->>Door: false
        Door-->>GM: "Nope 🙃" (nothing saved)
    end
```

## Every app start

```mermaid
sequenceDiagram
    autonumber
    participant App as main.ts (boot)
    participant P as progress.ts
    participant LS as localStorage

    App->>P: initGm()
    P->>LS: getItem('qp.gm')
    P->>P: SHA-256(value) == GM_HASH ?
    alt match
        P->>P: gmSecret = value
        Note over P: level() = max → all hats, walls,<br/>dances, emotes unlocked
    else no key / wrong
        Note over P: normal player
    end
    App->>App: deep link ?room=… waits for initGm()
```

## Online room: GM tag others can trust

```mermaid
sequenceDiagram
    autonumber
    participant C as GM's browser (net.ts)
    participant R as Room Durable Object
    participant O as Other players
    participant W as Watchers

    C->>R: WebSocket /api/rooms/CODE/ws?pid&name&cos&gm=<key>
    R->>R: isGmSecret(gm): SHA-256 == GM_HASH ?
    alt match
        R->>R: seat.gm = true
    else missing / wrong (e.g. gm=1)
        R->>R: seat.gm = undefined
    end
    R-->>C: welcome + room view (seats[i].gm)
    R-->>O: room update (seats[i].gm)
    R-->>W: room update (seats[i].gm)
    Note over C,W: every client renders 👑 GM on that player card
```

## Turning it off

```mermaid
sequenceDiagram
    actor GM as Game master
    participant Door as Secret door popup
    participant P as progress.ts
    participant LS as localStorage
    GM->>Door: 7 quick taps (already GM)
    GM->>Door: Turn off GM
    Door->>P: deactivateGm()
    P->>LS: removeItem('qp.gm')
    P-->>GM: back to real level
```

Notes
- GM is per browser, not per account (guests only). Clearing site data removes it.
- The tag is set when joining a room; turning GM on mid-game shows it after a reconnect.
- Cosmetic unlocks stay client side like normal XP; only the online tag is server checked.
