-- The ledger. Rows are only ever added, by the Ledger object alone.
CREATE TABLE ledger_entries (
  seq  INTEGER PRIMARY KEY,
  type TEXT NOT NULL,
  -- What makes an entry unique: the game for a result, the proposal for a correction.
  ref  TEXT,
  body TEXT NOT NULL,
  hash TEXT NOT NULL
);
CREATE INDEX ledger_by_type ON ledger_entries(type, seq);
CREATE UNIQUE INDEX ledger_once ON ledger_entries(type, ref) WHERE ref IS NOT NULL;

CREATE TRIGGER ledger_no_edits BEFORE UPDATE ON ledger_entries BEGIN SELECT RAISE(ABORT, 'ledger entries are never edited'); END;
CREATE TRIGGER ledger_no_deletes BEFORE DELETE ON ledger_entries BEGIN SELECT RAISE(ABORT, 'ledger entries are never deleted'); END;

-- Corrections waiting for approval. An approved one becomes a ledger entry.
CREATE TABLE proposals (
  id         TEXT PRIMARY KEY,
  result     INTEGER NOT NULL REFERENCES ledger_entries(seq),
  status     TEXT NOT NULL DEFAULT 'pending',
  expires_at INTEGER NOT NULL,
  body       TEXT NOT NULL
);
CREATE INDEX proposals_waiting ON proposals(status, expires_at);

ALTER TABLE games ADD COLUMN place TEXT;
