-- Legacy rows retain NULL. Rematches get distinct IDs even in the same room.
ALTER TABLE matches ADD COLUMN result_id TEXT;
CREATE UNIQUE INDEX matches_result_id ON matches(result_id);
