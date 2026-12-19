ALTER TABLE replays ADD COLUMN publish_keys TEXT;
ALTER TABLE replays ADD COLUMN publisher TEXT;
ALTER TABLE replays ADD COLUMN public_id TEXT;
ALTER TABLE replays ADD COLUMN published INTEGER;
ALTER TABLE replays ADD COLUMN summary TEXT;
CREATE UNIQUE INDEX community_id ON replays(public_id) WHERE public_id IS NOT NULL;
CREATE INDEX community_latest ON replays(published DESC, public_id DESC) WHERE published IS NOT NULL;
