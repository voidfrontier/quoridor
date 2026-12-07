// GM (game master) easter egg. A guest whose localStorage key `qp.gm` holds the
// secret becomes GM: everything unlocked, and a GM tag on their player card.
// Only the SHA-256 of the secret ships, so reading the bundle doesn't reveal it.
// The client sends the secret with its connection and the room checks it again,
// so another player can't just claim the tag.

export const GM_STORAGE_KEY = 'qp.gm';
const GM_HASH = '310a607f55af669d1e081e8f7d982fcf36c702a0856a77fdf30f48487610a6bc';

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** True when `value` is the GM secret. Never throws. */
export async function isGmSecret(value: string | null | undefined): Promise<boolean> {
  if (!value || value.length > 200) return false;
  try { return (await sha256Hex(value.trim())) === GM_HASH; } catch { return false; }
}
