# Trail, spawn and victory

Add metadata in effects and append a code in the corresponding wireEffects array. Provide a preview in accents with the preview key. Then implement the actual event in src/client/game/board.ts. Preview art alone does not implement a board event.

- Trail runs during movement in tick. Use nextTrail and the bounded trails pool. Verify expiry at rest.
- Spawn runs on initial sync. Avoid replaying it on intermediate seeks. Dispose any temporary graphics when the pawn is replaced.
- Victory runs in celebrate. Test both solo and team winners. Stop tweens on rematch.

Verify reduced motion, event preview, wire round-trip and one older client payload. Do not transmit individual particles.
