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

### 2. Anime Music Quiz (solo or a room)
On the event page players switch between **Solo** and **Room with friends**.
- Each song plays for **15 seconds** and the guess must come in that time. There is no extra guessing time.
- The player types and picks the anime from a dropdown of 5,000 AniList titles, then presses Answer, or presses Skip.
- **Solo:** 20 songs. Right **+10**, wrong **−5**, skip or no answer **0**.
- **Room (PvP):** a host opens a room and gets a 5-letter code; any number of players join with it, and the host starts once at least two are in. 10 songs. Right answers score **+10** for the first, **+8** for the second, **+6** for everyone after, in the order they reach the server. Wrong **−5** for everyone, skip **0**. A round ends when everyone has answered or the 15 seconds are up.
- Nobody is told during the game whether an answer was right. Scores show at the end (room: the final standings).
- Songs are added with `scripts/import-amq.mjs` (see README). Five songs from the zip are left out until their anime is confirmed: Styx Helix, Goya no Machiawase, Kimi no Sei, Silky Heart, Yukitoki.

Open: Genshin songs (none loaded yet) and what Genshin players guess.

### 3. Link the Meme (solo)
The player gets a list of anime or Genshin memes and a separate list of situations, and pairs each meme with its situation. Each right pair scores; the highest score wins.

Open: how many pairs a round, the time limit, and how ties are broken. The memes and situations are needed.

### 4. Anime Shiritori (PvP)
A word chain: each player names an **anime title or character** that starts with the **last letter** of the previous answer. Repeating an answer loses. (The PDF's Japanese "ん" rule does not apply to the English version.)
- The site runs rooms with a 5-letter code, a lobby, ready-up and elimination; 20 seconds a turn.
- Answers are checked against an AniList name index. Staff can accept an unknown name with the host PIN.

Open: the PDF says two players; the site allows up to 12 in a room.

### 5. Anime / HoYoverse Trivia Quiz (solo)
Players choose **Anime** or **Genshin**. There is no mixed round.
- 25 multiple-choice questions a game, drawn at random. 20 seconds each.
- Right **+10**, wrong **−5**, skip or no answer **0**.
- After picking an answer the player only sees "Answer saved", never whether it was right, then presses Next question. Skip moves on without answering.
- At the end: a thank-you screen with the score and the live leaderboard.
- Questions come from the question doc: AT1–AT4 (Anime: symbols, quotes, silhouettes, name the anime) and G1–G2 (Genshin).

Open: the real wrong options for every question.

## Registration, leaderboard and answer times
- Before the first game a player enters a **name and phone number** once; the phone remembers them. The same number later is the same player.
- Each event page shows a **live leaderboard** (names and scores, refreshed every few seconds) under the Start button, and again on the thank-you screen. The trophy button in the top bar shows all of them. A player's best game counts; a tie goes to the faster total answer time.
- Every answer is stored with the **seconds it took**, counted by the server from the moment the question or song started. Skips and time-outs have no time. Players never see these times.
- Staff see players with phone numbers, finished games and every answer at **/staff.html** on the online site, with CSV downloads. It needs the stall password (Worker secret `ADMIN_PASSWORD`).

## Running the stall

- **Online:** https://animahou-stall.archons-gambit.workers.dev. This is where the stall runs; venue internet required.
- **Offline backup:** the stall laptop (`npm run preview`) still runs the older rules without registration or rooms. It is not kept in step with the online site.
- Staff: the Archons' Gambit finals are on the same day at Fusion Play, so decide who runs the stall during them.

## Before 5 December

1. Play a full music quiz and a Shiritori game on a phone over mobile data.
2. Decide the open points above for Bingo, Link the Meme and Trivia, and gather their content.
3. Confirm the anime for the five left-out songs.
4. Keep `Anime Music.zip` and `server/amq/data/` backed up.
