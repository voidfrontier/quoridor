import type { CosmeticItem } from '../../../../../src/shared/cosmetics';
import type { choreograph, DanceState, DanceTrack } from '../../../../../src/client/game/dances';

// Add to DANCES and jellyDance, then call this from choreograph's switch.
// Keep the 1.20 s timing fixture in sync and verify a backward seek.
export const item = { kind: 'dance', id: 'frost-hop', name: 'Frost Hop', level: 1 } satisfies CosmeticItem;
export function frostHop(tl: Parameters<typeof choreograph>[0], p: DanceState, track: DanceTrack) {
  const j = track.jelly;
  return tl
    .to(j, { squash: 0.16, duration: 0.2 })
    .to(p, { lift: 30, duration: 0.3, ease: 'power2.out' })
    .to(j, { squash: -0.1, hatLift: 6, duration: 0.3 }, '<')
    .to(p, { lift: 0, duration: 0.3, ease: 'power2.in' })
    .to(j, { squash: 0, hatLift: 0, duration: 0.4, ease: 'back.out' });
}
