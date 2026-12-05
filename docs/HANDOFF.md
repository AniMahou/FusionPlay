# AniMahou stall: handoff for a new session

Written 4 December 2026. Read this first, then `docs/STALL_PLAN.md` (event rules) and the `README.md` (how to run things).

## 1. What this project is

- **Event:** Fusion Play 2.0: Into the Hoyoverse, **5 December 2026**. AniMahou Anime Community runs a quiz stall there.
- **This repo:** the stall site. github.com/AniMahou/FusionPlay, branch `main`. Two local clones exist: `~/Documents/WEB DEVELOPMENT/AniMahou` (the one in use) and `.../FusionPlay`.
- **Not this repo:** the Archons' Gambit contest (registration site, admin, Discord quiz bot, promo film) is in `~/Documents/WEB DEVELOPMENT/ArchonsGambit`. See section 8.
- **Source plan:** the PDF "AniMahou Anime Community – Quiz Stall details" at `~/Downloads/AniMahou-Anime-Community-Quiz-stall-details.pdf`, turned into `docs/STALL_PLAN.md`.
- **Players:** most play **on their phones**. Every screen must work at 375 px wide first.

## 2. Where it runs

| What | Where |
|---|---|
| Online site | https://animahou-stall.archons-gambit.workers.dev |
| Cloudflare Worker | `animahou-stall` (`wrangler.jsonc`, code in `worker/`) |
| Static files | `cloud/site` (built by `scripts/build-cloud.mjs`, served as `ASSETS`) |
| Database | D1 `animahou-stall`, id `6f281cd1-05fd-4d75-a092-2e5c65a8f2fd`, migrations in `migrations/` |
| Shiritori rooms | Durable Object `ShiritoriHub` (binding `HUB`) |
| Offline backup | stall laptop, `npm run preview` (Express + SQLite, `server/`) |
| Local development | `npm run dev` (Vite on port 5173, API runs inside it). Launch config: `.claude/launch.json`, name `animahou` |

Online (branch `unslop-polish`, once deployed): registration, live leaderboards, answer times and the staff page `/staff`. The old admin (`/admin.html`) exists only on the local server.

## 3. Deployment and git rules

These come from the user. Follow them exactly.

1. **Commit or push only when the user asks.** Deploying the live site also needs the user's OK each time.
2. **Never commit media, songs or `.env`.** `public/media/**`, `server/amq/data/`, `server/trivia/data/`, `trivia/`, `cloud/`, `.claude/` and `.env` are gitignored on purpose.
3. End commit messages with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
4. Never print credentials, keys or the admin password in chat. Never share the user's email with outside services.
5. Keep token use low. The user prefers short answers.

### How to deploy the online site

```bash
node scripts/build-cloud.mjs
../ArchonsGambit/node_modules/.bin/wrangler deploy
```

(`npm run cloud:deploy` does both, using `npx wrangler`.) When songs or trivia questions change, also run:

```bash
npx wrangler d1 execute animahou-stall --remote --file cloud/seed.sql
```

New tables: `npx wrangler d1 migrations apply animahou-stall --remote` first.

### What the build does
- Copies the Vite build without mp4 files and admin pages.
- Cuts each song to a 30-second AAC clip.
- Writes `data/anime.json` and `data/shiritori.json`, and `cloud/seed.sql`.
- **Songs are not in git.** If they are missing on this computer, the build downloads the clips and answers from the live site and D1. A deploy from a fresh clone therefore keeps the songs.
- **It refuses to build without the pictures** (`public/media`, checked through `media/anime/opening.jpg` and `media/hoyoverse/liyue.jpg`). This guard exists because a deploy from a machine without the pictures once removed every picture from the live site. On a new computer, copy `public/media` over before deploying.

## 4. The five events (rules)

Every event except the music quiz and Shiritori has two segments, **Anime** and **HoYoverse (Genshin)**. Each event page has an **Anime / Genshin** switch.

| # | Event | PDF type | State |
|---|---|---|---|
| 1 | Anime / HoYoverse Bingo | PvP | "Coming soon" page only |
| 2 | Anime Music Quiz | PvP, changed to **solo** | Built, online |
| 3 | Link the Meme | Solo | Built on branch `unslop-polish`, not deployed |
| 4 | Anime Shiritori | PvP | Built, online (rooms of 2 to 12) |
| 5 | Anime / HoYoverse Trivia Quiz | Solo | Built, online (needs real wrong options) |

### 1. Bingo (one against one)
A poster with ~30 numbered anime (set 1 or set 2). Two players only, in a room; both see the same number and pick its anime within 12 s. Right +10, right but second +5, wrong −5, none 0. Every number once, shuffled; scores only at the end. Code: `worker/bingo-rooms.js` (in the hub Durable Object, key prefix `bingo:`), `src/bingo.js`, answer key in D1 `bingo_cells` (migration 0006) loaded by `scripts/build-cloud.mjs` from `server/bingo/data/sets.json` (see `server/bingo/sets.js`, template `docs/bingo-sets.example.json`). Loading only the sets: `wrangler d1 execute animahou-stall --remote --file cloud/bingo-seed.sql`. **Open:** the user sends the two sets.

### 2. Anime Music Quiz (solo)
- 20 songs a game, drawn at random (94 songs loaded).
- The song plays **15 s**: a right answer then scores **+15**.
- Then **10 more seconds**: a right answer scores **+10**.
- Wrong **−5**. No answer **0**.
- The player types and picks the anime from a list of 5,000 AniList titles. Another season of the same show counts as right.
- Add songs: `node scripts/import-amq.mjs songs.zip` (add `--segment genshin` for Genshin, `--replace` to start over). Answers come from file names or an `answers.csv` (`file,answer,start`).
- Five songs are left out until their anime is confirmed: Styx Helix, Goya no Machiawase, Kimi no Sei, Silky Heart, Yukitoki.
- **Open:** what Genshin players guess (region or track name), if a Genshin segment is wanted.

### 3. Link the Meme (solo)
- The player picks **Anime** or **Genshin**. A game shows **20 memes** in a grid and **15 captions** in a tray above them. Each caption belongs to one meme; **5 memes are dummies** with no caption.
- Drag a caption onto its meme, or tap a caption and then the meme. A caption can be moved again or dropped back in the tray. Then **Submit**.
- **+10** for a caption on its own meme, **−5** for a caption on another meme or a dummy, **0** for a caption left in the tray.
- **5 minutes**, then the page submits by itself. Nothing is shown during the game; the score shows on the thank-you screen.
- Leaderboard: best game per player; a tie goes to the faster submit. Each caption is logged with the time it was last dropped.
- Content: the question doc's **animeme** tab (25 memes, 10 dummies) and **genshin meme** tab (20 memes, 9 dummies). In the doc each caption sits on the line under its picture; a picture with no caption under it is a dummy. Re-import after editing the doc: export each tab as *Web page (.zip)*, then `node scripts/import-memes.mjs --anime animeme.zip --genshin genshin-meme.zip`.

### 4. Anime Shiritori (PvP)
- Each player names an **anime title or character** starting with the **last letter** of the previous answer. Repeating an answer loses. The Japanese "ん" rule does not apply.
- Rooms with a 5-letter code, lobby, ready-up, elimination. 20 s per turn. Running out of time knocks you out.
- Scoring: 100 per word, +300 to the winner.
- Answers are checked against an AniList index (`server/seed/shiritori.json`: 5,000 anime, about 11,000 characters). Spelling, romanization and typos are forgiven. Unknown names: "Ask the host", accepted with `HOST_PIN` from `.env`.
- Tests: `node scripts/test-shiritori.mjs`. Rebuild index: `node scripts/build-shiritori-index.mjs` (about 8 min).
- **Open:** the PDF says two players; the site allows up to 12.

### 5. Trivia Quiz (solo)
- Players choose Anime, Genshin or Mixed. **25 multiple-choice questions**, **20 s** each.
- Right **+10**, wrong **−5**, no answer **0**.
- The server keeps the clock and answers; the browser never sees the right option before answering.
- Questions come from the question doc: AT1–AT4 (Anime: symbols, quotes, silhouettes, name the anime) and G1–G2 (Genshin). Anime sets have 25 each: 3 symbols, 5 quotes, 6 silhouettes, 11 "name the anime".
- Spreadsheet `trivia/questions.csv` (columns in the README) plus pictures in `trivia/images`. Load with `node scripts/import-trivia.mjs trivia/questions.csv --images trivia/images` (`--fill-missing` fills blank wrong options for testing).
- **Open:** the writers must add three wrong options per question.

## 5. Design (current, not yet live)

The user rejected two earlier looks: the dark "game menu" (called AI slop: stars, icon badges on buttons) and an Apple-style dark version ("no background image"). They then sent a Dribbble reference video (`~/Downloads/5b895f550dbe4aaabb370e89c6f35751.mp4`, the "Eveee" concept) and asked for the site to look like it.

What is built now (**uncommitted, not deployed**):
- `src/refresh.css` (new, loaded after `style.css`) holds the whole light theme:
  - light canvas `#F4F3F1`, ink `#1D2B2A`, coral accent `#EF5C79` / `#F59B8B`;
  - Plus Jakarta Sans; white cards with soft shadow; coral 52 px buttons, radius 16;
  - phone game list with 92 px thumbnails; a picture hero at the top of each event page.
- Home: kicker "Fusion Play 2.0 · AniMahou stall", headline "Play, guess and win.", mascots Anya (`/media/home/mascot-anime.webp`) and Furina (`/media/home/mascot-genshin.webp`, from `ArchonsGambit/promo/assets/chars`).
- **Entrance animation** (from the reference): a character slides in, the headline letters appear one by one, then each card pops in with a stagger. It plays once per visit and is skipped for reduced motion.
- Removed: the emblem, Lottie title, stars, button icon badges, gold text effects, and the big pink spacing the user disliked.
- Changed files: `index.html`, `src/main.js`, `src/amq.js`, `src/shiritori.js`, `src/trivia.js`, `vite.config.js` (routes `/data/` to the API locally), `src/refresh.css`.
- Checked at 375 px (home, music quiz, Shiritori, Bingo, Trivia) and 1280 px.
- Known issue: on a phone the first second can be blank while the intro character image loads.
- `docs/DESIGN.md` still describes the **old** dark design. Update it when the new design is accepted.

**Waiting on the user:** approval to deploy the new design and push it to `main`.

## 6. Design skills installed

Both live in `.claude/skills/` (gitignored, so a new clone will not have them):
- **impeccable** (v4.13.1, Apache 2.0). Its helper launcher downloads a program from GitHub releases on first use. **Not run yet: needs the user's OK.**
- **unslop** (CC BY 4.0, Damir Sokolovsky). Its screenshot and video scripts need Playwright and ffmpeg; not run.

## 7. State on 4 December 2026 (evening) and open work

Branch `unslop-polish` (pushed, not merged, **not deployed**) holds, on top of `main`:
1. the light design (`a958359`), 2. the unslop polish (`05c515b`), 3. registration, live leaderboard, answer times, Trivia and music quiz changes, music quiz rooms and the staff page (`e680065` and later), 4. Link the Meme (5 December). The rules are in `docs/STALL_PLAN.md`.
It is checked out in the worktree `.claude/worktrees/unslop`. Local test: launch configs `unslop-worker` (wrangler dev, port 8787) and `animahou-unslop` (Vite with `CLOUD=1`, port 5174).

Deploying it needs, in order (each with the user's OK):
1. `wrangler d1 migrations apply animahou-stall --remote` (0003: players, answers, results; 0004: Link the Meme).
2. `wrangler secret put ADMIN_PASSWORD` (staff page password; never print it).
3. `node scripts/build-cloud.mjs`, then check `cloud/site/trivia-img` (119 files), the clip count and 139 trivia rows in `cloud/seed.sql`. Also check `cloud/site/meme-img` (64 files). Do not run the whole remote seed (songs and questions did not change); load only the memes: `grep meme_items cloud/seed.sql > cloud/meme-seed.sql`, then `wrangler d1 execute animahou-stall --remote --file cloud/meme-seed.sql`. The meme pictures come from `server/meme/data/` (not in git), made by `scripts/import-memes.mjs`.
4. `wrangler deploy`, then register, play one Trivia question and one Link the Meme game, open `/staff`.

Accounts and paid approvals (5 December, uncommitted in the worktree, not deployed): migration `0005_accounts.sql` (players get `username` and `email`, unique ignoring case; new table `requests`). Sign up (username, email, phone) and log in (username or email, no password) at the top right; profile at `#/profile`. Every game start raises a request; staff accept or reject it at `/staff` (Approvals tab); one approval = one game or one room join, matched on event and mode and bound to the phone (localStorage `animahou-ticket:<event>:<mode>`). Server side: `ticketFor()` in `worker/players.js`, used by trivia, meme, amq solo, amq rooms and Shiritori rooms. The old `/api/players` answers 410. Players see their own email and phone masked (anyone who knows a username can log in); only `/staff` shows them in full. Tested locally: API script, and in the browser trivia, music quiz solo and room, Shiritori room with two players (a reload rejoins free). Deploy order: `wrangler d1 migrations apply animahou-stall --remote` first, then build and `wrangler deploy`. From then on no game starts without someone approving it in `/staff`.

How-it-works guides (5 December): the Trivia page has full written steps (log in, pay, answer, points with an example, leaderboard) and a one-minute demo that plays like a video with subtitles and chapters (`src/howto.js`: `demoPlayer` and the Trivia script; made-up questions only). It is drawn from page elements on a timeline, not a video file. The user is judging it on Trivia first; if approved, write a script of the same shape for each other event.

Open:
1. Deploy (above) and test a solo game and a two-phone room on real phones, ideally an iPhone (sound start is untested on iOS).
2. Trivia: load the real wrong options.
3. Bingo: rules and content, or leave "Coming soon". Link the Meme has no copy on the laptop backup.
4. Shiritori answer times are not recorded (its rooms do not store scores).
5. No Genshin songs; confirm the five left-out songs.
6. The laptop backup (`npm run preview`) does not have registration, rooms or the new rules.
7. Staff during the Archons' Gambit finals; back up `Anime Music.zip`, `server/amq/data/`, `public/media`.

## 8. Archons' Gambit (separate repo, for reference)

- Repo `~/Documents/WEB DEVELOPMENT/ArchonsGambit`, github.com/AniMahou/ArchonsGambit. Site https://archons-gambit.pages.dev (admin `/admin.html`), D1 `archons-gambit`, Discord bot Worker `archons-gambit-bot`.
- Buzzer quiz flow: admins write questions, players check in and buzz, admins mark answers (Right +10, Half +5, Wrong −5, Zero 0) in the admin site. Guide: `bot/QUIZMASTER.md`.
- All work is committed on branch `buzzer-flow` (`b7dae34`) and pushed, with tag `prelim-fallback`. GitHub `main` is still the old `e5447be`.
- Voice WAVs in `promo/vo` stay uncommitted.
- The stall's wrangler binary is borrowed from this repo (`../ArchonsGambit/node_modules/.bin/wrangler`).
