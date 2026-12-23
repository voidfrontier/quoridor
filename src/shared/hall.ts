import type { Cosmetics } from './cosmetics';

export interface Honoree {
  name: string;
  outfit: Cosmetics;
  value: number;
}

export interface HallOfFame {
  champion: Honoree | null;
  level: Honoree | null;
  streak: Honoree | null;
}
