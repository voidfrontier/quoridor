// Only display the cosmetics already in the room snapshot. No fetch or asset URL.
import { portraitFor } from './game/sorcerers';
import { hasAccessories } from '../shared/accessories';
import { cleanCosmetics } from '../shared/cosmetics';
import { COLORS, type SeatView } from '../shared/protocol';
import { pawnSvg } from './game/looks';

/** List portraits are static, decorative and bounded to the existing avatar slot. */
export function avatarPortrait(color: number, seat: Pick<SeatView, 'empty' | 'cos'>): string {
  const cos = seat.cos && !seat.empty ? cleanCosmetics(seat.cos) : null;
  if (cos && (cos.hat !== 'classic' || hasAccessories(cos) || cos.skin || cos.aura)) {
    // Full art has headroom for tall hats and character skins; compact art keeps
    // the other faces readable. Aura and skin accents are frozen with scoped CSS.
    const tall = cos.hat !== 'classic' || !!portraitFor(cos.skin);
    return `<div class="avatar-hat static-avatar" aria-hidden="true">${pawnSvg(COLORS[color], cos.hat, { tight: !tall, wear: cos })}</div>`;
  }
  return `<div class="avatar c${color}" ${seat.empty ? 'style="opacity:.3"' : ''} aria-hidden="true"></div>`;
}
