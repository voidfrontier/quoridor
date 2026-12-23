-- public_rating covers both public Elo queries. Profile reads use the primary key.
DROP INDEX players_rating;

-- A Kingslayer award requires a server-verified GM opponent in a 1v1 Quick Match.
UPDATE players SET is_gm = 1 WHERE id IN (
  SELECT mp.player_id
  FROM achievement_claims c
  JOIN matches m ON m.id = c.match_id
  JOIN match_players mp ON mp.match_id = m.id
  WHERE c.achievement_id IN ('kingslayer', 'gm-slayer', 'royal-tyrant')
    AND m.size = 2 AND m.matchmade = 1 AND m.winner_seat IN (0, 1)
    AND mp.seat = 1 - m.winner_seat AND mp.won = 0
);

-- One compact key per eligible player/day, no separate rowid or secondary index.
CREATE TABLE hall_days (
  player_id TEXT NOT NULL,
  day INTEGER NOT NULL,
  PRIMARY KEY (player_id, day)
) WITHOUT ROWID;

-- Preserve known runs on upgrades from 0009.
WITH RECURSIVE active(player_id, day, remaining) AS (
  SELECT id, play_day, streak FROM players WHERE streak > 0 AND is_gm = 0
  UNION ALL
  SELECT player_id, day - 1, remaining - 1 FROM active WHERE remaining > 1
)
INSERT INTO hall_days SELECT player_id, day FROM active;
