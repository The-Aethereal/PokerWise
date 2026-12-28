CREATE TABLE games (
  id          TEXT PRIMARY KEY,
  mode        TEXT NOT NULL,
  operator_id TEXT NOT NULL REFERENCES users(id),
  created_at  INTEGER NOT NULL,
  ended_at    INTEGER,
  -- Final counts as JSON, written once when the game ends.
  result      TEXT
);
-- One phone can run only one game at a time.
CREATE UNIQUE INDEX one_running_game_per_operator ON games(operator_id) WHERE ended_at IS NULL;

CREATE TABLE game_players (
  game_id TEXT NOT NULL REFERENCES games(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  active  INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (game_id, user_id)
);
-- A player can be seated at only one game at a time.
CREATE UNIQUE INDEX one_seat_per_player ON game_players(user_id) WHERE active = 1;
