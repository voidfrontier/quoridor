import type { CosmeticItem, Shape } from '../../../../../src/shared/cosmetics';

// Register in HATS and HAT_ART under the same ID. Inspect tall poses and melt.
export const item = { kind: 'hat', id: 'frost-crown', name: 'Frost Crown', level: 1 } satisfies CosmeticItem;
export const crown: Shape[] = [
  {
    k: 'path',
    d: 'M-17 -29 L-21 -45 L-9 -38 L0 -53 L9 -38 L21 -45 L17 -29 Z',
    fill: '#90e8ff',
    stroke: '#1d1240',
    sw: 2,
  },
  { k: 'poly', p: [0, -45, 4, -38, 0, -33, -4, -38], fill: '#ffffff' },
];
