export const BADGES = [
  { id: 'warrior', name: 'Wallless Warrior', metric: 'wallless', target: 1, label: 'Wins without walls' },
  { id: 'architect', name: 'The Architect', metric: 'walls', target: 500, label: 'Walls placed' },
  { id: 'leap', name: 'Leap of Faith', metric: 'jumps', target: 50, label: 'Pawns jumped' },
] as const;

export type BadgeId = typeof BADGES[number]['id'];
export interface BadgeProgress {
  walls: number;
  jumps: number;
  wallless: number;
  earned: BadgeId[];
}
