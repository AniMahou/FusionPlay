// Trivia Quiz in the cloud. Same rules and picking as server/trivia/routes.js, but the questions and games live in D1
// and the pictures are static files under /trivia-img/ with names that give nothing away.
import { RULES, counts, grade, pickQuestions, segmentOf, shuffled } from '../server/trivia/rules.js';

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (status, error) => json({ error }, status);
const parse = (v, d = []) => { try { return JSON.parse(v); } catch { return d; } };
// Unbiased integer in [0, n) from the Web Crypto source.
const rand = (n) => { const buf = new Uint32Array(1), lim = Math.floor(2 ** 32 / n) * n; do crypto.getRandomValues(buf); while (buf[0] >= lim); return buf[0] % n; };

export async function trivia(req, env, path) {
  const db = env.DB;
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};

  if (path === '/info') {
    const { results } = await db.prepare('SELECT segment FROM trivia_questions').all();
    return json({ rules: RULES, counts: counts(results) });
  }
  if (path === '/games' && req.method === 'POST') {
    const segment = segmentOf(body.segment);
    const { results } = await db.prepare('SELECT id, segment, answer FROM trivia_questions').all();
    const set = pickQuestions(results, segment, rand);
    if (!set.length) return fail(409, 'No questions have been added for this section yet.');
    const id = crypto.randomUUID().replace(/-/g, '');
    const items = set.map((q) => ({ id: q.id, order: shuffled([0, 1, 2, 3], rand) }));
    await db.batch([
      db.prepare('DELETE FROM trivia_games WHERE created < ?').bind(Date.now() - 6 * 3600e3),
      db.prepare('INSERT INTO trivia_games (id, segment, items, created) VALUES (?, ?, ?, ?)').bind(id, segment, JSON.stringify(items), Date.now()),
    ]);
    return json({ id, total: items.length });
  }

  const m = path.match(/^\/games\/([0-9a-f]{32})\/(question|start|answer)$/);
  if (!m || req.method !== 'POST') return fail(404, 'Not found.');
  const game = await db.prepare('SELECT * FROM trivia_games WHERE id = ?').bind(m[1]).first();
  if (!game) return fail(404, 'This game has expired. Start a new one.');
  const items = parse(game.items);
  if (body.n !== game.at || game.at >= items.length) return fail(409, 'That question is already over.');
  const item = items[game.at];
  const q = await db.prepare('SELECT * FROM trivia_questions WHERE id = ?').bind(item.id).first();
  if (!q) return fail(409, 'This question was removed. Start a new game.');
  const all = [q.answer, ...parse(q.wrong)];

  if (m[2] === 'question') {
    return json({ n: game.at, total: items.length, segment: q.segment, kind: q.kind, prompt: q.prompt, quote: q.quote, image: q.image ? `/trivia-img/${q.image}` : '', options: item.order.map((k) => all[k]) });
  }
  if (m[2] === 'start') {
    await db.prepare('UPDATE trivia_games SET started_at = ? WHERE id = ? AND at = ? AND started_at = 0').bind(Date.now(), game.id, game.at).run();
    const fresh = await db.prepare('SELECT started_at FROM trivia_games WHERE id = ?').bind(game.id).first();
    return json({ elapsed: (Date.now() - fresh.started_at) / 1000 });
  }

  if (!game.started_at) return fail(409, 'The question has not started yet.');
  const correct = item.order.indexOf(0);
  const choice = Number.isInteger(body.choice) && body.choice >= 0 && body.choice < 4 ? body.choice : null;
  const { outcome, points } = grade(choice, correct, (Date.now() - game.started_at) / 1000);
  const right = outcome === 'right' ? 1 : 0;
  // One answer per question, even if two requests arrive together.
  const done = await db.prepare('UPDATE trivia_games SET at = at + 1, started_at = 0, score = score + ?, right_n = right_n + ? WHERE id = ? AND at = ?')
    .bind(points, right, game.id, game.at).run();
  if (!done.meta.changes) return fail(409, 'That question is already over.');
  return json({ outcome, points, correct, answer: q.answer, score: game.score + points, right: game.right_n + right, done: game.at + 1 >= items.length });
}
