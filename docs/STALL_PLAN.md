# AniMahou quiz stall: event plan

AniMahou Anime Community runs an interactive quiz stall at **Fusion Play 2.0: Into the Hoyoverse** on **5 December 2026**.
This file turns the stall plan (the PDF "AniMahou Anime Community – Quiz Stall details") into what the site does, what is decided and what is still open.

Every game except the Anime Music Quiz and Anime Shiritori has two separate segments, Anime and HoYoverse (Genshin). On the site each event page has an **Anime / Genshin** switch.

## The five games

| # | Game | Type in the PDF | On the site now |
|---|---|---|---|
| 1 | Anime / HoYoverse Bingo | PvP | Event page only ("Coming soon") |
| 2 | Anime Music Quiz | PvP, changed to **solo** | Built and online |
| 3 | Link the Meme | Solo | Event page only ("Coming soon") |
| 4 | Anime Shiritori | PvP | Built and online (rooms for 2 to 12 players) |
| 5 | Anime / HoYoverse Trivia Quiz | Solo | Built (needs the wrong options for each question) |

### 1. Anime / HoYoverse Bingo (PvP)
Two players are paired and get a grid of anime wallpapers or character pictures. The first to identify the required number of them and fill the grid wins.

Open: grid size, how many squares win, how a square is claimed (typed name or a pick), and whether a wrong answer costs anything. The pictures are needed.

### 2. Anime Music Quiz (solo)
The PDF describes a PvP game; the stall runs it **solo**.
- 20 songs a game, picked at random from the song list (94 songs now).
- The song plays for **15 seconds**. A right answer in that time scores **+15**.
- Then **10 more seconds** to guess. A right answer then scores **+10**.
- A wrong answer scores **−5**. No answer scores **0**.
- The player types into a box and picks the anime from a dropdown of 5,000 AniList titles. Another season of the same show counts as right.
- Songs are added with `scripts/import-amq.mjs` (see README). Five songs from the zip are left out until their anime is confirmed: Styx Helix, Goya no Machiawase, Kimi no Sei, Silky Heart, Yukitoki.

Open: what Genshin players guess (region or track name), if a Genshin segment is wanted.

### 3. Link the Meme (solo)
The player gets a list of anime or Genshin memes and a separate list of situations, and pairs each meme with its situation. Each right pair scores; the highest score wins.

Open: how many pairs a round, the time limit, and how ties are broken. The memes and situations are needed.

### 4. Anime Shiritori (PvP)
A word chain: each player names an **anime title or character** that starts with the **last letter** of the previous answer. Repeating an answer loses. (The PDF's Japanese "ん" rule does not apply to the English version.)
- The site runs rooms with a 5-letter code, a lobby, ready-up and elimination; 20 seconds a turn.
- Answers are checked against an AniList name index. Staff can accept an unknown name with the host PIN.

Open: the PDF says two players; the site allows up to 12 in a room.

### 5. Anime / HoYoverse Trivia Quiz (solo)
A mixed bag of questions. Players choose Anime, Genshin or Mixed. The highest score wins.
- 25 multiple-choice questions a game, drawn at random. 20 seconds each.
- Right **+10**, wrong **−5**, no answer **0**.
- Questions come from the question doc: AT1–AT4 (Anime: symbols, quotes, silhouettes, name the anime) and G1–G2 (Genshin).
- Anime sets have 25 questions each: 3 symbols, 5 quotes, 6 silhouettes, 11 "name the anime".
- The question writers add three wrong options per question in the spreadsheet (`trivia/questions.csv`); see the README.

Open: the wrong options for every question.

## Running the stall

- **Online:** https://animahou-stall.archons-gambit.workers.dev (music quiz and Shiritori, no laptop needed; venue internet required).
- **Offline backup:** the stall laptop runs the same site with `npm run preview`.
- **Not built yet:** registration, saved scores and the leaderboard. They will be added with registration.
- Staff: the Archons' Gambit finals are on the same day at Fusion Play, so decide who runs the stall during them.

## Before 5 December

1. Play a full music quiz and a Shiritori game on a phone over mobile data.
2. Decide the open points above for Bingo, Link the Meme and Trivia, and gather their content.
3. Confirm the anime for the five left-out songs.
4. Keep `Anime Music.zip` and `server/amq/data/` backed up.
