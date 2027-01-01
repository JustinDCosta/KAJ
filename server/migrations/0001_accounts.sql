CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  kdf TEXT NOT NULL,
  verifier TEXT NOT NULL,
  recovery TEXT NOT NULL,
  created INTEGER NOT NULL,
  -- Locked and waiting to be deleted, by the user or with scripts/forget.mjs.
  doomed INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  user TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  created INTEGER NOT NULL,
  seen INTEGER NOT NULL,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_user ON sessions (user);
CREATE INDEX sessions_expires ON sessions (expires);

-- Restore keys, to log in automatically on a new phone.
CREATE TABLE restore_keys (
  id TEXT PRIMARY KEY,
  user TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  session TEXT NOT NULL,
  key TEXT NOT NULL,
  created INTEGER NOT NULL
) STRICT;
CREATE INDEX restore_keys_user ON restore_keys (user);

CREATE TABLE challenges (
  id TEXT PRIMARY KEY,
  user TEXT,
  expires INTEGER NOT NULL
) STRICT;

-- Rate limits. Addresses and emails are only stored as HMACs.
CREATE TABLE hits (
  key TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  reset INTEGER NOT NULL
) STRICT;
