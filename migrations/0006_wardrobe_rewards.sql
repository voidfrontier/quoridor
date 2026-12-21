-- Attribute retroactive rewards to the latest contributing match.
WITH latest AS (
  SELECT player_id, MAX(match_id) AS match_id FROM achievement_contributions GROUP BY player_id
), rewards(id, metric, target) AS (VALUES
  ('warrior2', 'wallless', 5),
  ('warrior3', 'wallless', 10),
  ('architect2', 'walls', 1000),
  ('architect3', 'walls', 1500),
  ('leap2', 'jumps', 100),
  ('leap3', 'jumps', 150)
)
INSERT OR IGNORE INTO achievement_claims (player_id, achievement_id, match_id, earned_at)
SELECT t.player_id, r.id, m.id, m.ended_at
FROM achievement_totals t JOIN latest l ON l.player_id = t.player_id
JOIN matches m ON m.id = l.match_id CROSS JOIN rewards r
WHERE CASE r.metric WHEN 'walls' THEN t.walls WHEN 'jumps' THEN t.jumps ELSE t.wallless END >= r.target;
