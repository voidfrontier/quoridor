# Skin

Use [Frost Glass](../assets/templates/skin.ts) as a pattern example. Add the item to effects and append the ID to wireEffects.skin in src/shared/cosmetics.ts. In src/client/game/effects.ts call add with the example layer, motion and spread shapes when the ID matches. A pattern follows the torso.

For a face replacement inspect portraitFor in sorcerers.ts, PawnSprite.refreshExpression, pawnSvg and jelly-svg.ts. A face must survive a skin switch without leaving the previous mouth or eyes. Inspect normal, wink, shock, laugh and a mid-Meltdown frame in both renderers. Pin the new code in test/wardrobe-validator.test.ts.
