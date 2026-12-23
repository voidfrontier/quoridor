-- Private badge-session identity. Never include this field in public snapshots.
ALTER TABLE players ADD COLUMN hall_owner TEXT;
