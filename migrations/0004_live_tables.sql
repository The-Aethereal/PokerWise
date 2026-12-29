-- What people type or scan to join. Only running games keep theirs, so codes can be used again.
ALTER TABLE games ADD COLUMN code TEXT;
CREATE UNIQUE INDEX one_game_per_code ON games(code) WHERE ended_at IS NULL AND code IS NOT NULL;
