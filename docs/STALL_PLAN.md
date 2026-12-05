# AniMahou quiz stall: event plan

AniMahou Anime Community runs an interactive quiz stall at **Fusion Play 2.0: Into the Hoyoverse** on **5 December 2026**.
This file turns the stall plan (the PDF "AniMahou Anime Community – Quiz Stall details") into what the site does, what is decided and what is still open.

Only the Trivia Quiz and Link the Meme have a Genshin side (decided 5 December). Anime Bingo, the music quiz and Anime Shiritori are Anime only, and their pages have no Anime / Genshin switch.

## The five games

| # | Game | Type in the PDF | On the site now |
|---|---|---|---|
| 1 | Anime / HoYoverse Bingo | PvP | Event page only ("Coming soon") |
| 2 | Anime Music Quiz | PvP, changed to **solo** | Built and online |
| 3 | Link the Meme | Solo | Built on branch `unslop-polish`, not deployed |
| 4 | Anime Shiritori | PvP | Built and online (rooms for 2 to 12 players) |
| 5 | Anime / HoYoverse Trivia Quiz | Solo | Built (needs the wrong options for each question) |

### 1. Anime Bingo (one against one)
- A printed **poster** at the stall shows a grid of numbered anime (about 30). There are two posters, **set 1 and set 2**.
- Only two players, never solo or more: one opens a room (choosing set 1 or set 2), the other joins with its 5-letter code. Each pays and is approved separately. The player who opened the room presses Start.
- Both phones show the same **number** at the same moment. Each player finds it on the poster and picks that anime from the list (type part of the name), within **12 seconds**. Every number of the set comes up once, in a random order (30 numbers take about 8 minutes).
- Points: right **+10**; if both are right, the faster one gets +10 and the other **+5**; right while the other was wrong still +10; wrong **−5**; skip or no answer 0.
- Nobody sees during the game whether an answer was right (the posters are reused all day, so the answers must not spread); both scores and how many each got right show at the end. Scores go on the Bingo leaderboard.
- **Content:** the answer key goes in `server/bingo/data/sets.json` (not in git), in the shape of `docs/bingo-sets.example.json`: for each set, each number and its anime's name as in the dropdown (English or Japanese title), or its AniList id when two shows share a name. The build checks every name and stops on any it cannot place. Until a set is loaded, its Open a room button says "Coming soon".

### 2. Anime Music Quiz (solo or a room)
On the event page players switch between **Solo** and **Room with friends**.
- Each song plays for **20 seconds** and the guess must come in that time. There is no extra guessing time. After an answer or time-up the next song starts by itself (no Next button). Anime only: there is no Genshin music quiz.
- The player types and picks the anime from a dropdown of 5,000 AniList titles, then presses Answer, or presses Skip.
- **Solo:** 20 songs. Right **+10**, wrong **−5**, skip or no answer **0**.
- **Room (PvP):** a host opens a room and gets a 5-letter code; any number of players join with it, and the host starts once at least two are in. 10 songs. Right answers score **+10** for the first, **+8** for the second, **+6** for everyone after, in the order they reach the server. Wrong **−5** for everyone, skip **0**. A round ends when everyone has answered or the 20 seconds are up. Each phone fetches the song with its player id and plays it from memory; if a phone blocks the sound, a "Tap to hear the song" button joins the song where the room is. `?debug` in the address shows the song state under the clock.
- Nobody is told during the game whether an answer was right. Scores show at the end (room: the final standings).
- Songs are added with `scripts/import-amq.mjs` (see README). Five songs from the zip are left out until their anime is confirmed: Styx Helix, Goya no Machiawase, Kimi no Sei, Silky Heart, Yukitoki.

No Genshin music quiz (decided 5 December).

### 3. Link the Meme (solo)
- The player picks **Anime** or **Genshin**. A game shows **20 memes** in a grid and **15 captions** in a tray above them. Each caption belongs to one meme; **5 memes are dummies** with no caption.
- Drag a caption onto its meme, or tap a caption and then the meme. A caption can be moved again or dropped back in the tray. Then **Submit**.
- **+10** for a caption on its own meme, **−5** for a caption on another meme or a dummy, **0** for a caption left in the tray.
- **5 minutes**, then the page submits by itself. Nothing is shown during the game; the score shows on the thank-you screen.
- Leaderboard: best game per player; a tie goes to the faster submit. Each caption is logged with the time it was last dropped.
- Content: the question doc's **animeme** tab (25 memes, 10 dummies) and **genshin meme** tab (20 memes, 9 dummies). In the doc each caption sits on the line under its picture; a picture with no caption under it is a dummy. Re-import after editing the doc: export each tab as *Web page (.zip)*, then `node scripts/import-memes.mjs --anime animeme.zip --genshin genshin-meme.zip`.

### 4. Anime Shiritori (PvP)
A word chain: each player names an **anime title or character** that starts with the **last letter** of the previous answer. Repeating an answer loses. (The PDF's Japanese "ん" rule does not apply to the English version.)
- The site runs rooms with a 5-letter code, a lobby, ready-up and elimination. A turn is 20 seconds in round 1 and 1 second shorter each round after (a round = every player still in has had a turn), down to 8 seconds, where it stays. Players log in, then "Open a room" or type a code and "Join". Anime only. Rooms are saved in the Durable Object's storage, so they survive the object restarting (idle phones, a deploy).
- Answers are checked against an AniList name index. Staff can accept an unknown name with the host PIN.

Open: the PDF says two players; the site allows up to 12 in a room.

### 5. Anime / HoYoverse Trivia Quiz (solo)
Players choose **Anime** or **Genshin**. There is no mixed round.
- 25 multiple-choice questions a game, drawn at random. 13 seconds each. The next question shows by itself after an answer or time-up.
- Right **+10**, wrong **−5**, skip or no answer **0**.
- After picking an answer the player only sees "Answer saved", never whether it was right, then presses Next question. Skip moves on without answering.
- At the end: a thank-you screen with the score and the live leaderboard.
- Questions come from the question doc: AT1–AT4 (Anime: symbols, quotes, silhouettes, name the anime) and G1–G2 (Genshin).

Open: the real wrong options for every question.

## Accounts, paid games and approvals
- **Log in** sits at the top right. A new player signs up once with a **username, email and phone number**; the username is shown on leaderboards and no two players can share one (case ignored), nor an email. Later they log in with **either the username or the email** (no password, as decided: anyone who knows a username can log in and play under that name, but they see the email and phone only masked, and an approval only works on the phone that asked for it). Their **profile** (tap the username at the top right) shows email, phone, best scores and their requests.
- **Every game is paid at the stall desk.** Pressing Start sends a request and shows "Waiting for the stall team". Staff open **/staff** (tab Approvals, the first one), take the money, and press **Accept** (or Reject). The player's phone then shows "Approved, Start now". Nothing starts without approval.
- One approval is good for **one game** on that phone: one solo game of Trivia, the music quiz or Link the Meme, or opening or joining one music quiz or Shiritori room. In a room **every player** pays and is approved separately; someone already in a room who reloads gets back in free.
- Approvals waiting show as cards with the player's username, phone, email and game; the tab title shows how many wait. The last 12 hours of requests are listed under them.

## Leaderboard and answer times
- Each event page shows a **live leaderboard** (names and scores, refreshed every few seconds) under the Start button, and again on the thank-you screen. The trophy button in the top bar shows all of them. A player's best game counts; a tie goes to the faster total answer time.
- Every answer is stored with the **seconds it took**, counted by the server from the moment the question or song started. Skips and time-outs have no time. Players never see these times.
- Staff see players with phone numbers, finished games and every answer at **/staff** on the online site, with CSV downloads. It needs the stall password (Worker secret `ADMIN_PASSWORD`).

## Running the stall

- **Online:** https://animahou-stall.archons-gambit.workers.dev. This is where the stall runs; venue internet required.
- **Offline backup:** the stall laptop (`npm run preview`) still runs the older rules without registration or rooms. It is not kept in step with the online site.
- Staff: the Archons' Gambit finals are on the same day at Fusion Play, so decide who runs the stall during them.

## Before 5 December

1. Play a full music quiz and a Shiritori game on a phone over mobile data.
2. Decide the open points above for Bingo and Trivia, and gather their content.
3. Confirm the anime for the five left-out songs.
4. Keep `Anime Music.zip` and `server/amq/data/` backed up.
