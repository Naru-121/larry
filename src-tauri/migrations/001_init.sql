CREATE TABLE IF NOT EXISTS recent_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  path TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  hash TEXT,
  last_opened_at INTEGER NOT NULL,
  last_page INTEGER NOT NULL DEFAULT 0,
  last_zoom REAL NOT NULL DEFAULT 1.0,
  dark_mode INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_recent_last_opened ON recent_files(last_opened_at DESC);
