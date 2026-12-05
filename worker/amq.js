// Anime Music Quiz in the cloud, solo: 20 songs, each plays for 20 seconds and the guess must come in that time.
// +10 right, −5 wrong, 0 for a skip or a time-out. Players are not told during the game whether they were right.
// The games live in D1; the song clips are static files that only this code hands out, under names that give nothing away.
import { fail, json, logAnswer, logResult, playerOf, ticketFor } from './players.js';

export const RULES = { rounds: 20, listen: 20, right: 10, wrong: -5 };
export const PVP = { rounds: 10, listen: 20, points: [10, 8, 6], wrong: -5, gap: 4 };
export const GRACE = 0.7;
const SEGMENTS = ['anime', 'genshin'];
const parse = (v, d = []) => { try { return JSON.parse(v); } catch { return d; } };
export const segmentOf = (v) => (SEGMENTS.includes(v) ? v : 'anime');

/** Whether the picked answer names this track's show. Shared by solo games and PvP rooms. */
export async function isRight(db, segment, track, given) {
  if (segment !== 'anime') return String(given) === track.answer;
  const chosen = await db.prepare('SELECT keys FROM amq_anime WHERE id = ?').bind(Number(given)).first();
  if (!chosen) return null;
  const keys = new Set(parse(chosen.keys));
  return Number(given) === track.anime_id || parse(track.keys).some((k) => keys.has(k));
}

/**
 * The clip of a track from the static files. Right after a deploy a file can briefly be served as the home page, so retry.
 * Byte ranges are answered here (206 + Content-Range): iPhones ask for "bytes=0-1" first and do not play a song
 * from a server that ignores ranges. The static files ignore them, so the clip (about 0.4 MB) is sliced here.
 */
export async function clip(env, req, track) {
  let res;
  for (let k = 0; k < 4; k++) {
    res = await env.ASSETS.fetch(new Request(new URL(`/clips/${track.clip}`, req.url)));
    if (res.ok && (res.headers.get('content-type') || '').startsWith('audio')) break;
    res = null;
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!res) return fail(503, 'The song file is not ready. Press Try again.');
  const buf = await res.arrayBuffer(), size = buf.byteLength;
  const headers = { 'Content-Type': res.headers.get('content-type'), 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  const m = /^bytes=(\d*)-(\d*)$/.exec((req.headers.get('range') || '').trim());
  if (m && (m[1] || m[2])) {
    let start, end;
    if (!m[1]) { start = Math.max(0, size - Number(m[2])); end = size - 1; }   // "bytes=-500": the last 500 bytes
    else { start = Number(m[1]); end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; }
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
    return new Response(buf.slice(start, end + 1), { status: 206, headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) } });
  }
  return new Response(buf, { headers: { ...headers, 'Content-Length': String(size) } });
}

export async function amq(req, env, path) {
  const db = env.DB, url = new URL(req.url);
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
  const segment = segmentOf(body.segment ?? url.searchParams.get('segment'));

  if (path === '/info') {
    const { results } = await db.prepare('SELECT segment, COUNT(*) n FROM amq_tracks GROUP BY segment').all();
    const n = Object.fromEntries(results.map((r) => [r.segment, r.n]));
    return json({ rules: RULES, pvp: PVP, tracks: { anime: n.anime || 0, genshin: n.genshin || 0 } });
  }
  if (path === '/options') {   // the anime list itself is the static file /data/anime.json
    const { results } = await db.prepare("SELECT DISTINCT answer FROM amq_tracks WHERE segment = 'genshin' ORDER BY answer").all();
    return json(results.map((r) => [r.answer, r.answer, []]));
  }
  if (path === '/games' && req.method === 'POST') {
    const player = await playerOf(req, db);
    if (!player) return fail(401, 'Log in or sign up first (top right).');
    const ticket = ticketFor(db, player, body.ticket, 'amq', 'solo'), no = await ticket.check();
    if (no) return fail(403, no);
    const { results } = await db.prepare('SELECT id FROM amq_tracks WHERE segment = ? ORDER BY random() LIMIT ?').bind(segment, RULES.rounds).all();
    if (!results.length) return fail(409, 'No songs have been added for this section yet.');
    const used = await ticket.use(); if (used) return fail(403, used);
    const id = crypto.randomUUID().replace(/-/g, '');
    await db.batch([
      db.prepare('DELETE FROM amq_games WHERE created < ?').bind(Date.now() - 6 * 3600e3),
      db.prepare('INSERT INTO amq_games (id, segment, order_ids, created, player_id) VALUES (?, ?, ?, ?, ?)').bind(id, segment, JSON.stringify(results.map((r) => r.id)), Date.now(), player.id),
    ]);
    return json({ id, total: results.length, listen: RULES.listen });
  }

  const m = path.match(/^\/games\/([0-9a-f]{32})\/(audio|start|answer)(?:\/(\d+))?$/);
  if (!m) return fail(404, 'Not found.');
  const game = await db.prepare('SELECT * FROM amq_games WHERE id = ?').bind(m[1]).first();
  if (!game) return fail(404, 'This game has expired. Start a new one.');
  const order = parse(game.order_ids), n = m[2] === 'audio' ? Number(m[3]) : body.n;
  if (n !== game.at || game.at >= order.length) return fail(409, 'That round is already over.');
  const track = await db.prepare('SELECT * FROM amq_tracks WHERE id = ?').bind(order[game.at]).first();

  if (m[2] === 'audio') return clip(env, req, track);
  if (m[2] === 'start') {
    await db.prepare('UPDATE amq_games SET started_at = ? WHERE id = ? AND at = ? AND started_at = 0').bind(Date.now(), game.id, game.at).run();
    const fresh = await db.prepare('SELECT started_at FROM amq_games WHERE id = ?').bind(game.id).first();
    return json({ elapsed: (Date.now() - fresh.started_at) / 1000, start: 0 });
  }

  // Answer, skip (answerId null) or time-out: graded and logged, but nothing about it goes back to the player.
  if (!game.started_at) return fail(409, 'The song has not started yet.');
  const msTaken = Date.now() - game.started_at, given = body.answerId ?? null;
  let outcome = 'skip', points = 0;
  if (msTaken / 1000 > RULES.listen + GRACE || (given === null && body.timeUp)) outcome = 'timeout';
  else if (given !== null) {
    const right = await isRight(db, game.segment, track, given);
    if (right === null) return fail(400, 'Pick an anime from the list.');
    outcome = right ? 'right' : 'wrong';
    points = right ? RULES.right : RULES.wrong;
  }
  const timed = outcome === 'right' || outcome === 'wrong', ms = timed ? msTaken : null;
  // One answer per round, even if two requests arrive together.
  const done = await db.prepare('UPDATE amq_games SET at = at + 1, started_at = 0, score = score + ?, answered = answered + ?, time_ms = time_ms + ? WHERE id = ? AND at = ?')
    .bind(points, timed ? 1 : 0, ms || 0, game.id, game.at).run();
  if (!done.meta.changes) return fail(409, 'That round is already over.');
  const log = [logAnswer(db, { player: game.player_id, event: 'amq', segment: game.segment, game: game.id, n: game.at, item: track.id, given: given ?? '', outcome, points, ms })];
  const finished = game.at + 1 >= order.length;
  if (finished) log.push(logResult(db, { player: game.player_id, event: 'amq', segment: game.segment, game: game.id, score: game.score + points, answered: game.answered + (timed ? 1 : 0), time_ms: game.time_ms + (ms || 0) }));
  await db.batch(log);
  return json(finished ? { saved: true, done: true, score: game.score + points } : { saved: true, done: false });
}
