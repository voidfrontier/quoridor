import { decodeWear, encodeWear } from './accessories';
import { cleanCosmetics, decodeEffects, encodeEffects, type Cosmetics } from './cosmetics';

export interface CommunityEntry {
  mode?: 'quick' | 'friends' | 'bot';
  team?: boolean;
  id: string;
  published: number;
  names: string[];
  moves: number;
  ms: number;
  /** Optional compact visual-only snapshots, in recorded seat order. */
  portraits?: (string | null)[];
}

/** Existing wire encodings, omitting wall, dance, title and gameplay effects. */
export function encodePortrait(raw: unknown): string | null {
  const look = cleanCosmetics(raw);
  const hat = look.hat === 'classic' ? '' : look.hat;
  const wear = encodeWear(look);
  const fx = encodeEffects({ skin: look.skin, aura: look.aura });
  return hat || wear || fx ? [hat, wear, fx].join('|') : null;
}

export function decodePortrait(value: unknown): Cosmetics | undefined {
  if (typeof value !== 'string' || value.length > 128) return;
  const parts = value.split('|');
  if (parts.length !== 3) return;
  const [hat, wear, fx] = parts;
  const { skin, aura } = decodeEffects(fx);
  return cleanCosmetics({ hat, ...decodeWear(wear), skin, aura });
}
