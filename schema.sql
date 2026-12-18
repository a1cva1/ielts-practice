-- IELTS Practice — Cloudflare D1 schema
-- Run this once in the D1 console (or: wrangler d1 execute <db-name> --remote --file=schema.sql)

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  email         TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,              -- format: pbkdf2$iterations$salt_b64$hash_b64
  target_band   REAL,
  exam_date     TEXT,                       -- YYYY-MM-DD
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS daily_practice (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date        TEXT NOT NULL,                -- YYYY-MM-DD (student's local date)
  items       TEXT NOT NULL DEFAULT '[]',   -- JSON: generated task list for the day
  completed   TEXT NOT NULL DEFAULT '[]',   -- JSON: ids of completed tasks
  word_ids    TEXT NOT NULL DEFAULT '[]',   -- JSON: vocabulary indexes for the day
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, date)
);

CREATE TABLE IF NOT EXISTS exam_attempts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exam_type    TEXT NOT NULL,               -- vocabulary | grammar | mixed
  score        INTEGER NOT NULL,
  total        INTEGER NOT NULL,
  answers      TEXT NOT NULL DEFAULT '[]',  -- JSON: per-question detail
  duration_sec INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS word_progress (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  word       TEXT NOT NULL,                 -- lower-cased headword
  status     TEXT NOT NULL DEFAULT 'learned', -- learned | known
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, word)
);

CREATE INDEX IF NOT EXISTS idx_daily_user_date   ON daily_practice (user_id, date);
CREATE INDEX IF NOT EXISTS idx_exams_user_time   ON exam_attempts (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_words_user        ON word_progress (user_id);
