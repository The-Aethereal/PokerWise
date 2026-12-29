-- One finished hand as one compact record. Holds only cards that everyone saw.
CREATE TABLE hands (
  game_id TEXT NOT NULL REFERENCES games(id),
  number  INTEGER NOT NULL,
  body    TEXT NOT NULL,
  PRIMARY KEY (game_id, number)
);

-- Laptops and TVs showing a table. The token is random and only opens what everyone at the table sees.
CREATE TABLE screens (
  token     TEXT PRIMARY KEY,
  game_id   TEXT NOT NULL REFERENCES games(id),
  linked_at INTEGER NOT NULL
);
