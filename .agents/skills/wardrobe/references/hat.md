# Hat and wall

Start with [Frost Crown](../assets/templates/hat.ts). Add matching keys to HATS and HAT_ART in src/shared/cosmetics.ts. Use hatArt for reactive variants and shared/evolution.ts for progression. For glasses or fitted items, inspect attachments in jelly.ts. Verify that the hat returns to the original height after a jump and that an evolved hat fits the upper row.

For walls, register WALLS and WALL_ART instead. Draw a horizontal wall around the origin. BoardView.makeWall rotates the body for vertical placement. Apply the same rotation to glow layers. Check wallSvg, horizontal and vertical walls, undo and replay.
