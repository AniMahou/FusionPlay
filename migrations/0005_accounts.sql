-- Accounts and paid play. Additive only: players who registered with name and phone keep their rows and scores.
-- A username and an email are each unique, ignoring case. `name` stays the name shown on leaderboards (= username).
ALTER TABLE players ADD COLUMN username TEXT;
ALTER TABLE players ADD COLUMN email TEXT;
CREATE UNIQUE INDEX idx_players_username ON players(username COLLATE NOCASE) WHERE username IS NOT NULL;
CREATE UNIQUE INDEX idx_players_email ON players(email COLLATE NOCASE) WHERE email IS NOT NULL;

-- Every game is paid at the stall desk. Pressing Start raises a request; the stall team approves it in /staff once the
-- player has paid, and the approval is used up by exactly one game (or one room joined).
-- status: pending, approved, rejected, used, cancelled. segment is shown to staff only; a ticket matches on event + mode.
CREATE TABLE requests (
  id TEXT PRIMARY KEY, player_id TEXT NOT NULL, event TEXT NOT NULL, segment TEXT NOT NULL DEFAULT 'anime', mode TEXT NOT NULL DEFAULT 'solo',
  status TEXT NOT NULL DEFAULT 'pending', created INTEGER NOT NULL, decided INTEGER, used_at INTEGER
);
CREATE INDEX idx_requests_status ON requests(status, created);
CREATE INDEX idx_requests_player ON requests(player_id, status);
