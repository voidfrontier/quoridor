import type { TelegramEnv } from './telegram';

export interface Env extends TelegramEnv {
  ROOM: DurableObjectNamespace;
  MATCHMAKER: DurableObjectNamespace;
  PRESENCE: DurableObjectNamespace;
  REPLAY_LIMIT: RateLimit;
  DB: D1Database;
  ASSETS: Fetcher;
}
