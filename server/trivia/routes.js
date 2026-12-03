// Trivia Quiz, solo: 25 multiple-choice questions, 20 seconds each, +10 right, −5 wrong, 0 for no answer.
// The server keeps the clock and the answers: the browser gets each question's four options only when it is asked,
// and never learns which one is right until it has answered.
import { Router } from 'express';
import { randomBytes, randomInt } from 'node:crypto';
import { RULES, counts, grade, pickQuestions, segmentOf, shuffled } from './rules.js';
import { questions } from './data.js';

const games = new Map();
const rand = (n) => randomInt(n);
const fail = (res, status, error) => res.status(status).json({ error });

export const trivia = Router();

trivia.get('/info', (req, res) => res.json({ rules: RULES, counts: counts(questions()) }));

trivia.post('/games', (req, res) => {
  const segment = segmentOf(req.body?.segment), set = pickQuestions(questions(), segment, rand);
  if (!set.length) return fail(res, 409, 'No questions have been added for this section yet.');
  for (const [id, g] of games) if (g.expires < Date.now()) games.delete(id);
  const id = randomBytes(12).toString('hex');
  // Option order is fixed per game when it starts: index 0 of `options` is always the right answer.
  games.set(id, { segment, set: set.map((q) => ({ q, order: shuffled([0, 1, 2, 3], rand) })), at: 0, startedAt: 0, score: 0, right: 0, expires: Date.now() + 3600e3 });
  res.json({ id, total: set.length });
});

const gameFor = (req, res) => games.get(req.params.id) || (fail(res, 404, 'This game has expired. Start a new one.'), null);
const current = (res, g, n) => (n === g.at && g.at < g.set.length ? true : (fail(res, 409, 'That question is already over.'), false));
const optionsOf = ({ q, order }) => order.map((k) => [q.answer, ...q.wrong][k]);

// The question itself, without starting its clock (the browser loads the picture first).
trivia.post('/games/:id/question', (req, res) => {
  const g = gameFor(req, res);
  if (!g || !current(res, g, req.body?.n)) return;
  const item = g.set[g.at], { q } = item;
  res.set('Cache-Control', 'no-store').json({ n: g.at, total: g.set.length, segment: q.segment, kind: q.kind, prompt: q.prompt, quote: q.quote || '', image: q.image ? `/trivia-img/${q.image}` : '', options: optionsOf(item) });
});

trivia.post('/games/:id/start', (req, res) => {
  const g = gameFor(req, res);
  if (!g || !current(res, g, req.body?.n)) return;
  g.startedAt ||= Date.now();            // asking twice never resets the clock
  res.json({ elapsed: (Date.now() - g.startedAt) / 1000 });
});

trivia.post('/games/:id/answer', (req, res) => {
  const g = gameFor(req, res);
  if (!g || !current(res, g, req.body?.n)) return;
  if (!g.startedAt) return fail(res, 409, 'The question has not started yet.');
  const item = g.set[g.at], correct = item.order.indexOf(0);
  const choice = Number.isInteger(req.body?.choice) && req.body.choice >= 0 && req.body.choice < 4 ? req.body.choice : null;
  const { outcome, points } = grade(choice, correct, (Date.now() - g.startedAt) / 1000);
  g.score += points; g.right += outcome === 'right' ? 1 : 0;
  g.at += 1; g.startedAt = 0;
  res.json({ outcome, points, correct, answer: item.q.answer, score: g.score, right: g.right, done: g.at >= g.set.length });
});
