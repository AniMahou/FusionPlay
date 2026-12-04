-- Registration, every answer with its time, and finished games for the leaderboard.
-- A player is one phone number: registering again with the same number reuses the player and updates the name.
CREATE TABLE players (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, created INTEGER NOT NULL
);
-- One row per question or song a player saw. ms: time from the start of the question to the answer,
-- NULL when the player skipped or ran out of time. outcome: right, wrong, skip or timeout.
CREATE TABLE answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, player_id TEXT NOT NULL, event TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'solo',
  segment TEXT NOT NULL, game_id TEXT NOT NULL, n INTEGER NOT NULL, item TEXT NOT NULL, given TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL, points INTEGER NOT NULL, ms INTEGER, created INTEGER NOT NULL
);
CREATE INDEX idx_answers_player ON answers(player_id);
CREATE INDEX idx_answers_game ON answers(game_id);
-- One row per finished game. time_ms: total answer time, the tie-break on the leaderboard.
CREATE TABLE results (
  id INTEGER PRIMARY KEY AUTOINCREMENT, player_id TEXT NOT NULL, event TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'solo',
  segment TEXT NOT NULL, game_id TEXT NOT NULL UNIQUE, score INTEGER NOT NULL, answered INTEGER NOT NULL, time_ms INTEGER NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX idx_results_board ON results(event, segment, score);
ALTER TABLE trivia_games ADD COLUMN player_id TEXT NOT NULL DEFAULT '';
ALTER TABLE trivia_games ADD COLUMN time_ms INTEGER NOT NULL DEFAULT 0;
ALTER TABLE trivia_games ADD COLUMN answered INTEGER NOT NULL DEFAULT 0;
ALTER TABLE amq_games ADD COLUMN player_id TEXT NOT NULL DEFAULT '';
ALTER TABLE amq_games ADD COLUMN time_ms INTEGER NOT NULL DEFAULT 0;
ALTER TABLE amq_games ADD COLUMN answered INTEGER NOT NULL DEFAULT 0;
