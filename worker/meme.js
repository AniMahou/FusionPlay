// Link the Meme in the cloud, solo. A game shows 20 meme pictures and 15 captions ("clues"): each clue belongs to
// one picture, and 5 pictures are dummies with no clue. The player drags each clue onto a picture, then submits.
// +10 for a clue on its own picture, −5 for a clue on another picture or a dummy, 0 for a clue left in the tray.
// Five minutes, after which the page submits by itself. Nothing is revealed but the final score.
import { fail, json, logAnswer, logResult, playerOf, ticketFor } from './players.js';

export const RULES = { clues: 15, dummies: 5, time: 300, right: 10, wrong: -5 };
const GRACE_MS = 30e3;   // a slow phone's automatic submit still counts
const SEGMENTS = ['anime', 'genshin'];
const parse = (v, d = []) => { try { return JSON.parse(v); } catch { return d; } };
const rand = (n) => { const buf = new Uint32Array(1), lim = Math.floor(2 ** 32 / n) * n; do crypto.getRandomValues(buf); while (buf[0] >= lim); return buf[0] % n; };
const shuffled = (list) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export async function meme(req, env, path) {
  const db = env.DB;
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};

  if (path === '/info') {
    const { results } = await db.prepare("SELECT segment, SUM(caption <> '') clues, SUM(caption = '') dummies FROM meme_items GROUP BY segment").all();
    const counts = Object.fromEntries(SEGMENTS.map((s) => [s, { clues: 0, dummies: 0 }]));
    for (const r of results) counts[r.segment] = { clues: r.clues, dummies: r.dummies };
    return json({ rules: RULES, counts });
  }

  if (path === '/games' && req.method === 'POST') {
    const player = await playerOf(req, db);
    if (!player) return fail(401, 'Log in or sign up first (top right).');
    const ticket = ticketFor(db, player, body.ticket, 'meme', 'solo'), no = await ticket.check();
    if (no) return fail(403, no);
    const segment = SEGMENTS.includes(body.segment) ? body.segment : 'anime';
    const { results } = await db.prepare('SELECT id, image, caption FROM meme_items WHERE segment = ?').bind(segment).all();
    const withClue = shuffled(results.filter((r) => r.caption)).slice(0, RULES.clues);
    const dummies = shuffled(results.filter((r) => !r.caption)).slice(0, RULES.dummies);
    if (withClue.length < 2) return fail(409, 'No memes have been added for this section yet.');
    const used = await ticket.use(); if (used) return fail(403, used);
    const slots = shuffled([...withClue, ...dummies]), clues = shuffled(withClue);
    const id = crypto.randomUUID().replace(/-/g, '');
    await db.batch([
      db.prepare('DELETE FROM meme_games WHERE created < ?').bind(Date.now() - 6 * 3600e3),
      db.prepare('INSERT INTO meme_games (id, player_id, segment, slots, clues, created) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(id, player.id, segment, JSON.stringify(slots.map((r) => r.id)), JSON.stringify(clues.map((r) => r.id)), Date.now()),
    ]);
    return json({ id, time: RULES.time, images: slots.map((r) => `/meme-img/${r.image}`), clues: clues.map((r) => r.caption) });
  }

  const m = path.match(/^\/games\/([0-9a-f]{32})\/submit$/);
  if (!m || req.method !== 'POST') return fail(404, 'Not found.');
  const game = await db.prepare('SELECT * FROM meme_games WHERE id = ?').bind(m[1]).first();
  if (!game) return fail(404, 'This game has expired. Start a new one.');
  if (game.done) return fail(409, 'This game was already submitted.');
  const elapsed = Date.now() - game.created;
  if (elapsed > RULES.time * 1000 + GRACE_MS) return fail(409, 'Time ran out for this game. Start a new one.');
  const slots = parse(game.slots), clues = parse(game.clues);

  // pairs: [[slot, clue], ...]. One clue per picture and one picture per clue; anything else is ignored.
  const placed = new Map(), usedSlots = new Set();
  for (const p of Array.isArray(body.pairs) ? body.pairs : []) {
    const [s, c] = Array.isArray(p) ? p.map(Number) : [];
    if (!Number.isInteger(s) || !Number.isInteger(c) || s < 0 || s >= slots.length || c < 0 || c >= clues.length) continue;
    if (placed.has(c) || usedSlots.has(s)) continue;
    placed.set(c, s); usedSlots.add(s);
  }
  const limit = Math.min(elapsed, RULES.time * 1000), times = body.times && typeof body.times === 'object' ? body.times : {};
  const log = [];
  let score = 0, answered = 0;
  clues.forEach((itemId, c) => {
    const s = placed.get(c);
    let outcome = 'skip', points = 0, ms = null;
    if (s !== undefined) {
      const right = slots[s] === itemId;
      outcome = right ? 'right' : 'wrong';
      points = right ? RULES.right : RULES.wrong;
      ms = Math.max(0, Math.min(limit, Math.round(Number(times[c]) || limit)));   // when the clue was last dropped
      answered++;
    }
    score += points;
    log.push(logAnswer(db, { player: game.player_id, event: 'meme', segment: game.segment, game: game.id, n: c, item: itemId, given: s === undefined ? '' : slots[s], outcome, points, ms }));
  });
  const done = await db.prepare('UPDATE meme_games SET done = 1 WHERE id = ? AND done = 0').bind(game.id).run();
  if (!done.meta.changes) return fail(409, 'This game was already submitted.');
  log.push(logResult(db, { player: game.player_id, event: 'meme', segment: game.segment, game: game.id, score, answered, time_ms: limit }));   // time to submit: faster breaks a tie
  await db.batch(log);
  return json({ saved: true, done: true, score });
}
