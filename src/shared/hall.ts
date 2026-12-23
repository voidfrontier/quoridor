import type { Cosmetics } from './cosmetics';

export interface Honoree {
  /** Only sent on uncached card requests from the owning browser. */
  mine?: boolean;
  name: string;
  outfit: Cosmetics;
  value: number;
}

export interface HallOfFame {
  champion: Honoree | null;
  level: Honoree | null;
  streak: Honoree | null;
}
