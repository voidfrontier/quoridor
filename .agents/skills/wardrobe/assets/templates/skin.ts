import type { CosmeticItem } from '../../../../../src/shared/cosmetics';
import type { Accent } from '../../../../../src/client/game/effects';

// Register in effects, accents, wireEffects.skin and the compatibility fixture.
export const item = { kind: 'skin', id: 'frost-glass', name: 'Frost Glass', level: 1 } satisfies CosmeticItem;
export const frost: Accent = {
  layer: 'pattern',
  motion: 'pulse',
  shapes: [-1, 1].map((d) => ({
    k: 'poly',
    p: [d * 18, -6, d * 23, 1, d * 16, 9, d * 14, 1],
    fill: '#a3efff',
    stroke: '#ffffff',
    sw: 1.3,
  })),
};
