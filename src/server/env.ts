export interface Env {
  ROOM: DurableObjectNamespace;
  MATCHMAKER: DurableObjectNamespace;
  PRESENCE: DurableObjectNamespace;
  REPLAY_LIMIT: RateLimit;
  DB: D1Database;
  ASSETS: Fetcher;
}
