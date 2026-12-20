CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  credential TEXT NOT NULL UNIQUE,
  public_key BLOB NOT NULL,
  counter INTEGER NOT NULL
);

CREATE TABLE challenges (
  challenge TEXT PRIMARY KEY,
  origin TEXT NOT NULL,
  ceremony TEXT NOT NULL,
  account TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX challenge_expiry ON challenges(expires);

CREATE TABLE sessions (
  digest TEXT PRIMARY KEY,
  account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL,
  minute INTEGER NOT NULL DEFAULT 0,
  requests INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX session_expiry ON sessions(expires);
CREATE INDEX session_account ON sessions(account);

CREATE TABLE saves (
  account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  created INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (account, revision)
);
