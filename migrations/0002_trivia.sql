-- Cloud copy of the Trivia Quiz: the questions (filled by cloud/seed.sql) and games in progress.
CREATE TABLE trivia_questions (
  id INTEGER PRIMARY KEY, segment TEXT NOT NULL, set_name TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT '',
  prompt TEXT NOT NULL, quote TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '', answer TEXT NOT NULL, wrong TEXT NOT NULL
);
CREATE TABLE trivia_games (
  id TEXT PRIMARY KEY, segment TEXT NOT NULL, items TEXT NOT NULL, at INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL DEFAULT 0, score INTEGER NOT NULL DEFAULT 0, right_n INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
);
