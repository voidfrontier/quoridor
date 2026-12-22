---
name: wardrobe
description: Create, modify or review Quoridor Party jelly cosmetics, hats, walls, accessories, skins, auras, trails, spawn or victory effects, and victory dances. Use for wardrobe rendering, outfit persistence, multiplayer compatibility or visual regression work.
---

# Quoridor wardrobe

Work from the repository root. Read [the authoring guide](../../../docs/wardrobe/README.md) and the relevant recipe below. Use the active catalog as the source of truth.

1. Check git status and inspect the existing item closest to the request. Preserve unrelated user edits. List affected slots, IDs, unlock levels and the proposed visual change. Avoid renaming a shipped ID or silently changing XP.
2. Keep the jelly limbless and retain visible player color. Choose shared vector paths and attach them to the correct layer. Read [design rules](../../../docs/wardrobe/design-guidelines.md) for anchors and overlap checks.
3. Follow the recipe. Copy the relevant declarations from assets/templates and adjust imports at the destination. Never import a template into the production bundle.
   - [Skin](references/skin.md) including custom faces.
   - [Hat and wall](references/hat.md) including evolving forms.
   - [Outfit, wings, face, pet](references/accessories.md).
   - [Aura](references/aura.md) and [event effects](references/effects.md).
   - [Dance](references/dance.md) including motion samples.
4. Preserve the [wire contract](../../../docs/wardrobe/multiplayer.md), saved outfits and replay behavior. Keep animation on the client and respect reduced motion. Test the default appearance after removing a new item.
5. Run `npm run wardrobe:validate`, `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`. For visible changes run `npm run wardrobe:visual`. Follow [testing](../../../docs/wardrobe/testing.md) for Chromium setup, intentional baseline updates and multiplayer tests. Investigate differences before updating an image.
6. Report changed IDs, how to preview them, checks actually run and any unverified behavior. For documentation-only work, verify links, paths and examples relevant to the edit. Keep publication and deployment separate unless requested.
