-- Cloud save accounts for Bobbly's Minesweeper.
CREATE TABLE IF NOT EXISTS users (
  username TEXT PRIMARY KEY,
  display TEXT NOT NULL,
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  profile TEXT,
  updated INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (username);

-- Login and sign-up attempts per IP, for rate limiting.
CREATE TABLE IF NOT EXISTS attempts (
  ip TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS attempts_ip ON attempts (ip, at);
