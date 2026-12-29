-- Pictures come from a built-in set. Zero means the player's initial, or the first card back.
ALTER TABLE users ADD COLUMN avatar INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN card_back INTEGER NOT NULL DEFAULT 0;
