-- One private signing key per database. Never return this table through the API.
CREATE TABLE replay_signing (id INTEGER PRIMARY KEY CHECK(id=1), secret TEXT NOT NULL);
INSERT INTO replay_signing VALUES (1, hex(randomblob(32)));
