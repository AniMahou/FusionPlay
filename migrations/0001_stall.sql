-- Cloud copy of the stall site: the music quiz's answer keys, songs and games.
CREATE TABLE amq_anime (id INTEGER PRIMARY KEY, keys TEXT NOT NULL);
CREATE TABLE amq_tracks (id INTEGER PRIMARY KEY, segment TEXT NOT NULL, clip TEXT NOT NULL, answer TEXT NOT NULL, anime_id INTEGER, keys TEXT NOT NULL DEFAULT '[]');
CREATE INDEX idx_amq_tracks_segment ON amq_tracks(segment);
CREATE TABLE amq_games (
  id TEXT PRIMARY KEY, segment TEXT NOT NULL, order_ids TEXT NOT NULL, at INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL DEFAULT 0, score INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
);
