export interface Env {
  CUP: DurableObjectNamespace;
  ROOM: DurableObjectNamespace;
  MATCHMAKER: DurableObjectNamespace;
  PRESENCE: DurableObjectNamespace;
  DB: D1Database;
  ASSETS: Fetcher;
}
