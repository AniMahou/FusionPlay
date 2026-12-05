-- Anime Bingo: two poster sets, each a grid of numbered anime. A cell is one number on a poster and the anime it shows.
-- The answer key lives only here (never in the site's static files). anime_id is from the music quiz anime list
-- (amq_anime), so the same dropdown and the same name matching are used.
CREATE TABLE bingo_cells (
  set_no INTEGER NOT NULL, n INTEGER NOT NULL, anime_id INTEGER NOT NULL, title TEXT NOT NULL,
  PRIMARY KEY (set_no, n)
);
