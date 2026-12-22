---
name: daily-journey
description: Implement, review or rebalance Quoridor Party local daily quests, visit streaks, XP rewards, reveal UI and collection milestone entitlements.
---

# Daily Journey

Read [Daily Journey guide](../../../docs/daily-journey.md) before changes. It is the product, economy, storage, trust, analytics and test contract.

1. Inspect the active engine, progression storage and tests; assign file ownership before parallel work. Preserve previous XP, First Win Today, cosmetics, saved outfits and protocol.
2. Keep day rotation/eligibility/rewards in the pure engine and persisted XP/reward state in one local progression update. Treat check-in, match receipt, daily bonus, streak milestone and collection entitlement as idempotent. Exercise refresh, reconnect, undo/rematch, clock transition/rollback, corrupt state, caps and multi-tab behavior.
3. No new Cloudflare request, D1/KV write, Durable Object or alarm for the local-first MVP. A stable online round ID rides the existing snapshot; older snapshots can lack it. Do not claim local storage proves genuine play or put a signing secret in the client. Verified competitive prestige is separate.
4. Keep the UI compact, accessible and in the existing Party style. Reward reveal only acknowledges already-earned grants. Read [$wardrobe](../wardrobe/SKILL.md) before changing collection art; respect reduced motion and existing unlock/replay contracts.
5. Emit bounded transition analytics through the existing PostHog wrapper, never per-frame/per-move. Run focused tests, lint, typecheck, unit tests, build, applicable wardrobe visuals and isolated local E2E. Report actual preview/device coverage; do not modify production, deploy or merge without authorization.
