// Registration, the answer log, finished games and the live leaderboard, all in D1.
// Phone numbers stay on the server: the leaderboard shows names only, the admin sees everything.
export const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
export const fail = (status, error) => json({ error }, status);

const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
// Digits only, keeping a leading +, so "017 1234-5678" and "01712345678" are the same player.
const phoneOf = (v) => { const s = String(v ?? '').trim(); return (s.startsWith('+') ? '+' : '') + s.replace(/\D/g, ''); };

/** The registered player for this request (header x-player), or null. */
export async function playerOf(req, db) {
  const id = req.headers.get('x-player') || '';
  if (!/^[0-9a-f]{32}$/.test(id)) return null;
  return db.prepare('SELECT id, name FROM players WHERE id = ?').bind(id).first();
}

export async function register(req, db) {
  const body = await req.json().catch(() => ({}));
  const name = clean(body.name, 24), phone = phoneOf(body.phone);
  if (name.length < 2) return fail(400, 'Enter your name.');
  if (phone.replace('+', '').length < 8 || phone.length > 16) return fail(400, 'Enter a phone number we can reach you on.');
  const found = await db.prepare('SELECT id FROM players WHERE phone = ?').bind(phone).first();
  if (found) {
    await db.prepare('UPDATE players SET name = ? WHERE id = ?').bind(name, found.id).run();
    return json({ id: found.id, name });
  }
  const id = crypto.randomUUID().replace(/-/g, '');
  await db.prepare('INSERT INTO players (id, name, phone, created) VALUES (?, ?, ?, ?)').bind(id, name, phone, Date.now()).run();
  return json({ id, name });
}

/** One answer for the log. ms is null for a skip or a time-out. */
export const logAnswer = (db, a) => db.prepare('INSERT INTO answers (player_id, event, mode, segment, game_id, n, item, given, outcome, points, ms, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .bind(a.player, a.event, a.mode || 'solo', a.segment, a.game, a.n, String(a.item), String(a.given ?? ''), a.outcome, a.points, a.ms ?? null, Date.now());

/** A finished game for the leaderboard (once per game). */
export const logResult = (db, r) => db.prepare('INSERT OR IGNORE INTO results (player_id, event, mode, segment, game_id, score, answered, time_ms, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .bind(r.player, r.event, r.mode || 'solo', r.segment, r.game, r.score, r.answered, r.time_ms, Date.now());

/** Best game per player, highest score first; less total answer time wins a tie. */
export async function leaderboard(db, url, req) {
  const event = clean(url.searchParams.get('event'), 20), segment = clean(url.searchParams.get('segment'), 20) || 'anime';
  const mode = clean(url.searchParams.get('mode'), 10) || 'solo';
  const { results } = await db.prepare(`
    SELECT p.name, r.score, r.time_ms, r.player_id FROM results r JOIN players p ON p.id = r.player_id
    WHERE r.event = ? AND r.segment = ? AND r.mode = ?
      AND r.id = (SELECT r2.id FROM results r2 WHERE r2.player_id = r.player_id AND r2.event = r.event AND r2.segment = r.segment AND r2.mode = r.mode
                  ORDER BY r2.score DESC, r2.time_ms ASC LIMIT 1)
    ORDER BY r.score DESC, r.time_ms ASC LIMIT 20`).bind(event, segment, mode).all();
  const me = req.headers.get('x-player') || '';
  return json(results.map((r, i) => ({ rank: i + 1, name: r.name, score: r.score, seconds: Math.round(r.time_ms / 100) / 10, you: r.player_id === me || undefined })));
}
