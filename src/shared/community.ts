export interface CommunityEntry {
  mode?: 'quick' | 'friends' | 'bot';
  team?: boolean;
  id: string;
  published: number;
  names: string[];
  moves: number;
  ms: number;
}
