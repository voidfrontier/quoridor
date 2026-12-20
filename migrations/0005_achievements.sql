-- The private player key is scoped to a browser and guest, not the public profile ID.
CREATE TABLE IF NOT EXISTS achievement_contributions (
  match_id INTEGER NOT NULL REFERENCES matches(id),
  player_id TEXT NOT NULL,
  walls INTEGER NOT NULL CHECK (walls >= 0),
  jumps INTEGER NOT NULL CHECK (jumps >= 0),
  wallless INTEGER NOT NULL CHECK (wallless IN (0, 1)),
  PRIMARY KEY (match_id, player_id)
);

CREATE TABLE IF NOT EXISTS achievement_totals (
  player_id TEXT PRIMARY KEY,
  walls INTEGER NOT NULL,
  jumps INTEGER NOT NULL,
  wallless INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS achievement_claims (
  player_id TEXT NOT NULL,
  achievement_id TEXT NOT NULL,
  match_id INTEGER NOT NULL REFERENCES matches(id),
  earned_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, achievement_id)
);
