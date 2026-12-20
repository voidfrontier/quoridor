import { ALL_ITEMS, cleanCosmetics, type CosmeticItem, type Cosmetics, isUnlocked } from '../shared/cosmetics';

export const collections = [
  { name: 'Baby Dragon', ids: ['dragon', 'magma', 'awakening'] },
  { name: 'Cosmic Dream', ids: ['universe', 'galaxy', 'supernova'] },
  { name: 'Sakura Spirit', ids: ['kitsune', 'sakura', 'blossoms'] },
  { name: 'Living Hats', ids: ['cloud', 'sleepy'] },
];

export function rarity(item: CosmeticItem) {
  if (item.id === 'dragon' || item.id === 'awakening') return 'Mythic';
  if (item.level >= 29) return 'Legendary';
  if (item.level >= 18) return 'Epic';
  return item.level >= 8 ? 'Rare' : 'Common';
}

export function milestones(lv: number) {
  return collections.map(({ name, ids }) => ({
    name, total: ids.length,
    count: ids.filter(id => ALL_ITEMS.some(i => i.id === id && isUnlocked(i, lv))).length,
  }));
}

export interface Locker {
  slots: (Cosmetics | null)[];
  trails: boolean;
  aura: boolean;
}

export function parseLocker(value: unknown): Locker {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Locker>;
  return {
    slots: Array.from({ length: 3 }, (_, i) => {
      const slot = Array.isArray(raw.slots) && raw.slots[i];
      return slot && typeof slot === 'object' ? cleanCosmetics(slot) : null;
    }),
    trails: raw.trails === true,
    aura: raw.aura === true,
  };
}

const key = 'qp.wardrobe.v1';
export function readLocker() {
  try { return parseLocker(JSON.parse(localStorage.getItem(key) ?? '{}')); }
  catch { return parseLocker(null); }
}
export function writeLocker(value: Locker) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { return false; }
}
