CREATE TABLE replays (
  code TEXT PRIMARY KEY,
  expires INTEGER NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX replay_expiry ON replays(expires);
