import { mochiHats } from '../shared/kawaii';
import { evolution } from '../shared/evolution';
import { ALL_ITEMS, JOURNEY_COSMETICS, mythicDance, cleanCosmetics, type CosmeticItem, type Cosmetics, isUnlocked } from '../shared/cosmetics';

export const collections = [
  { name: 'Baby Dragon', ids: ['dragon', 'magma', 'awakening'] },
  { name: 'Cosmic Dream', ids: ['universe', 'galaxy', 'supernova'] },
  { name: 'Sakura Spirit', ids: ['kitsune', 'sakura', 'blossoms'] },
  { name: 'Living Hats', ids: ['cloud', 'sleepy'] },
  { name: 'Cloud Picnic', ids: ['scarf', 'blush', 'feather', 'jellypal'] },
  { name: 'Sun Guard', ids: ['knight', 'ember', 'sunmark', 'chick'] },
  { name: 'Moon Parade', ids: ['cloak', 'luna', 'stars', 'wisp'] },
  { name: 'Mythic Dances', ids: ['prism', 'grove', 'eclipse'] },
  { name: 'Magical Evolution', ids: ['adaptation', 'butterfly', 'worldtree', 'genesis'] },
  { name: 'Yuta Okkotsu', ids: ['yuta-hair', 'yuta-eyes', 'yuta-uniform', 'yuta-katana'] },
  { name: 'Strawberry Baby', ids: ['strawberry', 'blush', 'scarf', 'pudding', 'dango'] },
  { name: 'Sleepy Bunny', ids: ['moon-bunny', 'feather', 'stars', 'cloak', 'cotton'] },
  { name: 'Magical Princess', ids: ['shortcake', 'princess', 'cherub', 'ribbon', 'bubblegum', 'dream-dragon', 'hearts'] },
  { name: 'Mochi Bunny', ids: mochiHats.map(h => h.id) },
  { name: 'Starlight Traveler', ids: JOURNEY_COSMETICS.map(i => i.id) },
];

export function rarity(item: CosmeticItem) {
  if (item.journeyDays !== undefined) return item.journeyDays === 30 ? 'Legendary' : item.journeyDays === 14 ? 'Epic' : 'Rare';
  if (mythicDance(item.id) || evolution(item.id) || item.id === 'awakening') return 'Mythic';
  if (item.level >= 29) return 'Legendary';
  if (item.level >= 18) return 'Epic';
  return item.level >= 8 ? 'Rare' : 'Common';
}

export function milestones(lv: number, journeyDays = 0) {
  return collections.map(({ name, ids }) => ({
    name, total: ids.length,
    count: ids.filter(id => ALL_ITEMS.some(i => i.id === id && isUnlocked(i, lv, journeyDays))).length,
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
