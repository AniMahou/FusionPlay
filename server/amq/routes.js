// Anime Music Quiz, solo. The server keeps the clock and the answers: the browser only gets the sound,
// under a name that gives nothing away.
import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { AMQ_DIR, SEGMENTS, animeList, sameShow, tracks } from './data.js';

export const RULES = { rounds: 20, listen: 15, guess: 10, fast: 15, slow: 10, wrong: -5 };
const GRACE = 0.7;                       // seconds allowed for the answer to travel
const games = new Map();
const fail = (res, status, error) => res.status(status).json({ error });
const segmentOf = (v) => (SEGMENTS.includes(v) ? v : 'anime');

export const amq = Router();

amq.get('/info', (req, res) => {
  const t = tracks();
  res.json({ rules: RULES, tracks: { anime: t.anime.length, genshin: t.genshin.length } });
});

// What the answer box searches. Anime: the AniList list. Genshin: the answers of the imported Genshin tracks.
amq.get('/options', (req, res) => {
  if (segmentOf(req.query.segment) === 'anime') return res.json(animeList().map((a) => [a.id, a.title, a.alt]));
  res.json([...new Set(tracks().genshin.map((x) => x.answer))].sort().map((a) => [a, a, []]));
});

amq.post('/games', (req, res) => {
  const segment = segmentOf(req.body?.segment), all = [...tracks()[segment]];
  if (!all.length) return fail(res, 409, 'No songs have been added for this section yet.');
  for (let i = all.length - 1; i > 0; i--) { const j = randomBytes(4).readUInt32BE() % (i + 1); [all[i], all[j]] = [all[j], all[i]]; }
  for (const [id, g] of games) if (g.expires < Date.now()) games.delete(id);
  const id = randomBytes(12).toString('hex');
  const set = all.slice(0, RULES.rounds);
  games.set(id, { segment, set, at: 0, startedAt: 0, score: 0, expires: Date.now() + 3600e3 });
  res.json({ id, total: set.length });
});

const gameFor = (req, res) => games.get(req.params.id) || (fail(res, 404, 'This game has expired. Start a new one.'), null);
const current = (req, res, g, n) => (n === g.at && g.at < g.set.length ? true : (fail(res, 409, 'That round is already over.'), false));

amq.get('/games/:id/audio/:n', (req, res) => {
  const g = gameFor(req, res);
  if (!g || !current(req, res, g, Number(req.params.n))) return;
  res.set('Cache-Control', 'no-store').sendFile(resolve(AMQ_DIR, g.set[g.at].file), (e) => { if (e && !res.headersSent) fail(res, 404, 'The song file is missing.'); });
});

amq.post('/games/:id/start', (req, res) => {
  const g = gameFor(req, res);
  if (!g || !current(req, res, g, req.body?.n)) return;
  g.startedAt ||= Date.now();            // starting twice never resets the clock
  res.json({ elapsed: (Date.now() - g.startedAt) / 1000, start: g.set[g.at].start || 0 });
});

amq.post('/games/:id/answer', (req, res) => {
  const g = gameFor(req, res);
  if (!g || !current(req, res, g, req.body?.n)) return;
  if (!g.startedAt) return fail(res, 409, 'The song has not started yet.');
  const track = g.set[g.at], elapsed = (Date.now() - g.startedAt) / 1000, given = req.body?.answerId ?? null;
  const inTime = elapsed <= RULES.listen + RULES.guess + GRACE;
  let outcome = 'none', points = 0, picked = '';
  if (given !== null && inTime) {
    let right;
    if (g.segment === 'anime') {
      const chosen = animeList().find((a) => a.id === Number(given));
      if (!chosen) return fail(res, 400, 'Pick an anime from the list.');
      const answer = animeList().find((a) => a.id === track.animeId);
      right = !!answer && sameShow(chosen, answer);
      picked = chosen.title;
    } else { right = String(given) === track.answer; picked = String(given); }
    outcome = right ? 'right' : 'wrong';
    points = right ? (elapsed <= RULES.listen + GRACE ? RULES.fast : RULES.slow) : RULES.wrong;
  }
  g.score += points;
  g.at += 1;
  g.startedAt = 0;
  res.json({ outcome, points, picked, answer: track.answer, score: g.score, done: g.at >= g.set.length });
});
