# AniMahou

Anime and HoYoverse quiz kiosk for an event stall, plus an admin app to run it.

## Run

```bash
npm install
npm run dev
```

- Kiosk: http://localhost:5173
- Admin: http://localhost:5173/admin.html (also linked as "Admin" in the home page footer)

`npm run dev` starts one process: Vite serves the pages, and the API (`server/app.js`) runs inside it.
For the stall laptop, `npm run preview` builds the site and serves everything from `server/index.js`.

## Online copy (Cloudflare)
https://animahou-stall.archons-gambit.workers.dev runs the five-event site without the laptop: pages, the music quiz (30-second clips, D1) and Shiritori rooms (a Durable Object). Admin, scores and registration stay on the local server for now.
Update it with `npm run cloud:deploy` (needs `npx wrangler login` once). Without the songs on this computer, the build downloads the clips and answers from the live site, so a deploy from a fresh clone keeps them. When songs change, also run `npx wrangler d1 execute animahou-stall --remote --file cloud/seed.sql`.

### Developing against the online code
Registration, the leaderboard, answer times, music quiz rooms and the staff page exist only in the Worker (`worker/`). To work on them locally:

```bash
cp -R <a copy of>/cloud ./cloud        # or: node scripts/build-cloud.mjs
npx wrangler d1 migrations apply animahou-stall --local
npx wrangler d1 execute animahou-stall --local --file cloud/seed.sql
echo "ADMIN_PASSWORD=<any test password>" > .dev.vars
npx wrangler dev --local --port 8787     # the Worker
CLOUD=1 npx vite                         # the pages, with /api sent to the Worker
```

Before deploying these features the first time: `npx wrangler d1 migrations apply animahou-stall --remote` (adds the players, answers and results tables) and `npx wrangler secret put ADMIN_PASSWORD` (the staff page password). The staff page is `/staff.html`.

## Anime Music Quiz (solo)
The song plays for 15 seconds (right answer +15), then 10 more seconds to guess (+10). Wrong: −5. No answer: 0. Up to 10 songs a game. The answer box searches the AniList titles already stored for Shiritori, so no API key or internet is needed. Another season of the same show counts as right.

Add songs from a zip or folder (they stay in `server/amq/data/`, never committed):

```
node scripts/import-amq.mjs songs.zip                      # Anime
node scripts/import-amq.mjs songs.zip --segment genshin    # Genshin
```

The answer comes from the file name (`Attack on Titan - Opening 1.mp3`) or from an `answers.csv` in the zip with the columns `file,answer,start` (`start` = second to begin playing at). Check the printed answers. Unmatched songs are listed in `unmatched.csv`. Add `--replace` to start over. Scores are not saved until registration is added.

## Trivia Quiz (solo)
25 multiple-choice questions, 20 seconds each: right +10, wrong −5, no answer 0. Players pick Anime, Genshin or Mixed (both sides about evenly). Questions are drawn at random, and the same answer never comes up twice in one game. The server keeps the clock and the answers: the browser gets each question's four options only when it is shown, and learns the right one only after answering.

The questions live in a spreadsheet (one row per question) plus a folder of pictures. Both stay out of git, in `trivia/` and `server/trivia/data/`:

| Column | What |
|---|---|
| `set`, `number` | Where the question comes from (AT1–AT4, G1–G2 in the question doc), for reference |
| `segment` | `anime` or `genshin` |
| `type` | `symbol`, `quote`, `silhouette`, `anime`, … (used to group look-alike options) |
| `prompt` | The question shown, e.g. "Which anime is this?" |
| `quote` | The quote, for quote questions |
| `image` | A file name in the pictures folder; empty for text-only questions |
| `answer`, `wrong1`, `wrong2`, `wrong3` | The right answer and three wrong options |

Edit it in Google Sheets, download it as CSV, then load it (this replaces all questions):

```
node scripts/import-trivia.mjs trivia/questions.csv --images trivia/images
```

Rows without three wrong options are skipped and listed. To try the game before the options are written, add `--fill-missing`: blanks are filled with the answers of other questions of the same type. The import shrinks pictures to WebP if `sharp` or `ffmpeg` is installed; otherwise it copies them as they are, so keep them small (the pictures in `trivia/images` are already JPEGs within 1280×960).

For the online copy, apply the new table once with `npx wrangler d1 migrations apply animahou-stall --remote`, then `npm run cloud:deploy` and `npx wrangler d1 execute animahou-stall --remote --file cloud/seed.sql`.

## Share a public link (Cloudflare quick tunnel)

```bash
brew install cloudflared   # once
npm run share
```

This builds the site, serves it on port 8080, and prints a public `https://….trycloudflare.com` link for the kiosk and admin.
The link works while that terminal stays open and the laptop is awake. It changes every time you run the command.

## Admin sign-in

The one admin account is set on each computer, not in the code. Copy the example file and fill it in:

```bash
cp .env.example .env
```

Then set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` and restart the server. `.env` is git-ignored.
Without it, admin sign-in is disabled. For hosting, set the same two environment variables instead.
Sessions last 12 hours. After 5 wrong attempts, sign-in is blocked for one minute.

## Data

- Database: `server/animahou.db` (SQLite, built into Node 22+). Created and seeded from `server/seed/*.json` on first run.
- To start over, stop the server and delete `server/animahou.db*`.
- Uploaded question images and audio go to `server/uploads/`.
- Back up both before and after the event. The admin can export registrations and plays as CSV.

## Layout

| Path | What |
|---|---|
| `server/db.js` | Schema, seed |
| `server/app.js` | API: public kiosk routes, `/api/admin/*` (signed in only) |
| `src/main.js`, `src/scenes.js` | Kiosk |
| `src/admin/main.js` | Admin router and shell |
| `src/admin/api.js`, `src/admin/ui.js` | Admin API client and UI kit (sheets, toasts, switches) |
| `src/admin/views/*` | One file per admin page |

The server grades answers. The kiosk never receives the correct option.

## Anime Shiritori (multiplayer rooms)

An Anime event where players name an anime character or anime title that starts with the last letter of the previous answer. Anyone creates a room and gets a 5-letter code; others join with it on their own phone or laptop. Everyone presses Ready, then the room host starts. Turns go round the room, and whoever runs out of time is out. The last player standing wins. Rooms live in server memory: all players must use the same address, and a restart clears games in progress.

- **Referee:** the server (`server/shiritori/`). Answers are matched against `server/seed/shiritori.json`, an index of 5,000 anime and about 11,000 characters from AniList (the most-favourited characters plus the casts of the 600 most popular anime, including spoiler names). There's no AI, and nothing is called over the network during play.
- **Matching:** spelling, accents, long vowels (Rintarou = Rintaro), romanization variants (tsu/tu, shi/si, Shimbun/Shinbun), name order, first or last name alone, and typos scaled to the name's length are all forgiven. Long titles typed from memory match word by word. The official spelling decides the next letter. When a name matches several entries ("Sakura"), the player picks from a list. Every season of an anime counts as the same answer.
- **Unknown answers:** the player taps "Ask the host". The clock pauses, and the host accepts or rejects with `HOST_PIN` from `.env`.
- **Scoring:** 100 points per word, plus 300 for the winner. Running out of time knocks you out, and the next player gets the same letter.
- **Refreshing the index:** run `node scripts/build-shiritori-index.mjs` (about 8 minutes, because of AniList's rate limit), then restart the server.
- **Testing answers:** `node scripts/test-shiritori.mjs` plays 270 typical answers through the real referee and lists any that fail; add `-v` to see what each one resolved to.
- **Music:** the site is silent except during a Shiritori game, which plays `public/media/anime/shiritori.mp3`.
