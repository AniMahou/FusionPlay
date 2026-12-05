-- Link the Meme: the pictures with their captions (filled by cloud/seed.sql) and games in progress.
CREATE TABLE meme_items (
  id INTEGER PRIMARY KEY, segment TEXT NOT NULL, image TEXT NOT NULL, caption TEXT NOT NULL DEFAULT ''
);
CREATE TABLE meme_games (
  id TEXT PRIMARY KEY, player_id TEXT NOT NULL, segment TEXT NOT NULL,
  slots TEXT NOT NULL,          -- item ids of the pictures, in grid order
  clues TEXT NOT NULL,          -- item ids of the captions, in tray order
  created INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0
);
