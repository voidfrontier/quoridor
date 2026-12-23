ALTER TABLE players ADD COLUMN is_gm INTEGER NOT NULL DEFAULT 0;
ALTER TABLE players ADD COLUMN online_xp INTEGER NOT NULL DEFAULT 0;
ALTER TABLE players ADD COLUMN streak INTEGER NOT NULL DEFAULT 0;
ALTER TABLE players ADD COLUMN play_day INTEGER NOT NULL DEFAULT -1;
ALTER TABLE players ADD COLUMN outfit TEXT;

CREATE INDEX public_rating ON players(rating DESC, wins DESC, id) WHERE games > 0 AND is_gm = 0;
CREATE INDEX public_xp ON players(online_xp DESC, id) WHERE online_xp > 0 AND is_gm = 0;
CREATE INDEX public_streak ON players(play_day, streak DESC, id) WHERE streak > 0 AND is_gm = 0;
