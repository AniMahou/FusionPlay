// Anime Music Quiz in the cloud. Same rules and answers as server/amq/routes.js, but the games live in D1
// and the song clips are static files that only this code hands out, under names that give nothing away.
export const RULES = { rounds: 20, listen: 15, guess: 10, fast: 15, slow: 10, wrong: -5 };
const GRACE = 0.7;
const SEGMENTS = ['anime', 'genshin'];
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (status, error) => json({ error }, status);
const parse = (v, d = []) => { try { return JSON.parse(v); } catch { return d; } };

export async function amq(req, env, path) {
  const db = env.DB, url = new URL(req.url);
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
  const segment = SEGMENTS.includes(body.segment ?? url.searchParams.get('segment')) ? (body.segment ?? url.searchParams.get('segment')) : 'anime';

  if (path === '/info') {
    const { results } = await db.prepare('SELECT segment, COUNT(*) n FROM amq_tracks GROUP BY segment').all();
    const n = Object.fromEntries(results.map((r) => [r.segment, r.n]));
    return json({ rules: RULES, tracks: { anime: n.anime || 0, genshin: n.genshin || 0 } });
  }
  if (path === '/options') {   // the anime list itself is the static file /data/anime.json
    const { results } = await db.prepare("SELECT DISTINCT answer FROM amq_tracks WHERE segment = 'genshin' ORDER BY answer").all();
    return json(results.map((r) => [r.answer, r.answer, []]));
  }
  if (path === '/games' && req.method === 'POST') {
    const { results } = await db.prepare('SELECT id FROM amq_tracks WHERE segment = ? ORDER BY random() LIMIT ?').bind(segment, RULES.rounds).all();
    if (!results.length) return fail(409, 'No songs have been added for this section yet.');
    const id = crypto.randomUUID().replace(/-/g, '');
    await db.batch([
      db.prepare("DELETE FROM amq_games WHERE created < ?").bind(Date.now() - 6 * 3600e3),
      db.prepare('INSERT INTO amq_games (id, segment, order_ids, created) VALUES (?, ?, ?, ?)').bind(id, segment, JSON.stringify(results.map((r) => r.id)), Date.now()),
    ]);
    return json({ id, total: results.length });
  }

  const m = path.match(/^\/games\/([0-9a-f]{32})\/(audio|start|answer)(?:\/(\d+))?$/);
  if (!m) return fail(404, 'Not found.');
  const game = await db.prepare('SELECT * FROM amq_games WHERE id = ?').bind(m[1]).first();
  if (!game) return fail(404, 'This game has expired. Start a new one.');
  const order = parse(game.order_ids), n = m[2] === 'audio' ? Number(m[3]) : body.n;
  if (n !== game.at || game.at >= order.length) return fail(409, 'That round is already over.');
  const track = await db.prepare('SELECT * FROM amq_tracks WHERE id = ?').bind(order[game.at]).first();

  if (m[2] === 'audio') {
    const range = req.headers.get('range');
    // Right after a deploy a file can briefly be served as the home page instead of sound, so check and try again.
    let res;
    for (let k = 0; k < 4; k++) {
      res = await env.ASSETS.fetch(new Request(new URL(`/clips/${track.clip}`, req.url), range ? { headers: { range } } : {}));
      if ((res.ok || res.status === 206) && (res.headers.get('content-type') || '').startsWith('audio')) break;
      res = null;
      await new Promise((r) => setTimeout(r, 150));
    }
    if (!res) return fail(503, 'The song file is not ready. Press Try again.');
    const out = new Response(res.body, res);
    out.headers.set('Cache-Control', 'no-store');
    return out;
  }
  if (m[2] === 'start') {
    await db.prepare('UPDATE amq_games SET started_at = ? WHERE id = ? AND at = ? AND started_at = 0').bind(Date.now(), game.id, game.at).run();
    const fresh = await db.prepare('SELECT started_at FROM amq_games WHERE id = ?').bind(game.id).first();
    return json({ elapsed: (Date.now() - fresh.started_at) / 1000, start: 0 });
  }

  if (!game.started_at) return fail(409, 'The song has not started yet.');
  const elapsed = (Date.now() - game.started_at) / 1000, given = body.answerId ?? null;
  let outcome = 'none', points = 0, picked = '';
  if (given !== null && elapsed <= RULES.listen + RULES.guess + GRACE) {
    let right;
    if (game.segment === 'anime') {
      const chosen = await db.prepare('SELECT keys FROM amq_anime WHERE id = ?').bind(Number(given)).first();
      if (!chosen) return fail(400, 'Pick an anime from the list.');
      const keys = new Set(parse(chosen.keys));
      right = Number(given) === track.anime_id || parse(track.keys).some((k) => keys.has(k));
      picked = String(given);
    } else { right = String(given) === track.answer; picked = String(given); }
    outcome = right ? 'right' : 'wrong';
    points = right ? (elapsed <= RULES.listen + GRACE ? RULES.fast : RULES.slow) : RULES.wrong;
  }
  // One answer per round, even if two requests arrive together.
  const done = await db.prepare('UPDATE amq_games SET at = at + 1, started_at = 0, score = score + ? WHERE id = ? AND at = ?').bind(points, game.id, game.at).run();
  if (!done.meta.changes) return fail(409, 'That round is already over.');
  return json({ outcome, points, picked, answer: track.answer, score: game.score + points, done: game.at + 1 >= order.length });
}
