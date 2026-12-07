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

/** Taps on the version label that open the GM popup, and how fast they must come. */
export const GM_TAPS = 7;
export const GM_TAP_WINDOW_MS = 3000;

/** Counts quick taps; returns how many taps are in the current run (resets after a hit or a pause). */
export function tapCounter(need = GM_TAPS, windowMs = GM_TAP_WINDOW_MS) {
  let times: number[] = [];
  return (now: number): number => {
    times = times.filter((t) => now - t < windowMs);
    times.push(now);
    const n = times.length;
    if (n >= need) times = [];
    return n;
  };
}

/** Wrong guesses allowed before a pause, and how long the pause lasts. */
export const GM_MAX_MISSES = 5;
export const GM_LOCK_MS = 30_000;

export function guessLimiter(maxMisses = GM_MAX_MISSES, lockMs = GM_LOCK_MS) {
  let misses = 0;
  let lockedUntil = 0;
  return {
    /** Milliseconds left before another guess is allowed (0 = go ahead). */
    wait: (now: number) => Math.max(0, lockedUntil - now),
    miss(now: number) { if (++misses >= maxMisses) { misses = 0; lockedUntil = now + lockMs; } },
    reset() { misses = 0; lockedUntil = 0; },
  };
}
