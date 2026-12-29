-- How each player played in one finished game, counted from its hands.
CREATE TABLE game_stats (
  game_id TEXT NOT NULL REFERENCES games(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  body    TEXT NOT NULL,
  PRIMARY KEY (game_id, user_id)
);
CREATE INDEX stats_by_player ON game_stats(user_id);

-- Playing style is private unless the player chooses to share it.
ALTER TABLE users ADD COLUMN share_style INTEGER NOT NULL DEFAULT 0;
