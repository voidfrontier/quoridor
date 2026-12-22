export const KINGSLAYER_XP = 500;
export const BADGES = [
  { id: 'warrior', name: 'Wallless Warrior', metric: 'wallless', target: 1, label: 'Wins without walls' },
  { id: 'architect', name: 'The Architect', metric: 'walls', target: 500, label: 'Walls placed' },
  { id: 'leap', name: 'Leap of Faith', metric: 'jumps', target: 50, label: 'Pawns jumped' },
  { id: 'kingslayer', name: 'Kingslayer', metric: 'gmWin', target: 1, label: `Beat a GM in Quick Match 1v1 (no rematches) · +${KINGSLAYER_XP} XP` },
] as const;

export type Track = typeof BADGES[number]['id'];
export const REWARDS = [
  { id: 'warrior2', metric: 'wallless', target: 5, name: 'Pathfinder', kind: 'title' },
  { id: 'warrior3', metric: 'wallless', target: 10, name: 'Ember Fox', kind: 'pet' },
  { id: 'architect2', metric: 'walls', target: 1000, name: 'Citadel Keeper', kind: 'title' },
  { id: 'architect3', metric: 'walls', target: 1500, name: 'Castle Cub', kind: 'pet' },
  { id: 'leap2', metric: 'jumps', target: 100, name: 'Sky Dancer', kind: 'title' },
  { id: 'leap3', metric: 'jumps', target: 150, name: 'Moon Bunny', kind: 'pet' },
  { id: 'gm-slayer', metric: 'gmWin', target: 1, name: 'GM Slayer', kind: 'title' },
  { id: 'royal-tyrant', metric: 'gmWin', target: 1, name: 'Royal Tyrant', kind: 'pet' },
] as const;
export const AWARDS = [...BADGES, ...REWARDS];
export type BadgeId = typeof AWARDS[number]['id'];

export function titleName(id?: string) {
  return REWARDS.find(r => r.kind === 'title' && r.id === id)?.name ?? '';
}
export interface BadgeProgress {
  walls: number;
  jumps: number;
  wallless: number;
  earned: BadgeId[];
}
