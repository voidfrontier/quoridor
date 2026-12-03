-- Guest profiles, ratings and match history.
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  rating INTEGER NOT NULL DEFAULT 1000,
  games INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS players_rating ON players (rating DESC);

CREATE TABLE IF NOT EXISTS matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_code TEXT NOT NULL,
  size INTEGER NOT NULL,
  matchmade INTEGER NOT NULL,
  winner_seat INTEGER,
  plies INTEGER NOT NULL,
  players TEXT NOT NULL, -- JSON [{name, bot, pid?}]
  started_at INTEGER NOT NULL,
  ended_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS matches_ended ON matches (ended_at DESC);

CREATE TABLE IF NOT EXISTS match_players (
  match_id INTEGER NOT NULL,
  player_id TEXT NOT NULL,
  seat INTEGER NOT NULL,
  won INTEGER NOT NULL,
  rating_change INTEGER NOT NULL,
  PRIMARY KEY (match_id, player_id)
);
CREATE INDEX IF NOT EXISTS match_players_player ON match_players (player_id, match_id DESC);
