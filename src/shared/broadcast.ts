export const presets = {
  hunt: ['👑', 'GM Hunt', 'Beat the GM in Quick Match 1v1 to earn Kingslayer and +500 XP.', '#ffda60'],
  play: ['🎮', 'Let’s play!', 'The GM is ready to play. Join Quick Match!', '#a9e6ff'],
  challenge: ['🏆', 'Challenge', 'Think you can beat the GM?', '#ffcc94'],
  event: ['🎉', 'Community event', 'A community event is live. Come join the party!', '#dacbff'],
  maintenance: ['🛠️', 'Maintenance soon', 'Finish your match before the break.', '#ffd69e'],
  notice: ['⚠️', 'Server notice', 'Some services may be temporarily unavailable.', '#ffbaba'],
  back: ['✅', 'Maintenance complete', 'We’re back! Enjoy the game.', '#a8f2bf'],
  thanks: ['❤️', 'Thank you!', 'Thanks for playing Quoridor Party!', '#ffcde3'],
} as const;
export const durations = [5, 15, 30, 60];
export type Channel = 'marquee' | 'official';
export interface Broadcast { id: string; value: string; expiresAt: number }
export type Bulletin = Partial<Record<Channel, Broadcast>> & { huntUntil?: number };

export function active(b: Bulletin, now: number): Bulletin {
  const result: Bulletin = {};
  if (b.huntUntil && b.huntUntil > now) result.huntUntil = b.huntUntil;
  if (b.marquee && b.marquee.expiresAt > now) result.marquee = b.marquee;
  if (b.official && b.official.expiresAt > now)
    result.official = b.official;
  return result;
}

export function editBroadcast(b: Bulletin, input: Record<string, unknown>, now: number): Bulletin | null {
  const { channel, minutes, stop, value } = input;
  if (channel !== 'marquee' && channel !== 'official') return null;
  const next = active(b, now);
  if (typeof stop === 'string') {
    if (next[channel]?.id !== stop) return null;
    delete next[channel];
    return next;
  }
  if (typeof minutes !== 'number' || !durations.includes(minutes) || typeof value !== 'string') return null;
  const text = value.trim();
  if (!text || text.length > 120) return null;
  if (channel === 'official' && !Object.hasOwn(presets, text)) return null;
  next[channel] = { id: crypto.randomUUID(), value: text, expiresAt: now + minutes * 60000 };
  return next;
}
