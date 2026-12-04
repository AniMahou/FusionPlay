// Stall admin in the cloud: players with their phone numbers, finished games and every answer with its time.
// Locked with the Worker secret ADMIN_PASSWORD, sent by staff.html as the x-admin header.
import { fail, json } from './players.js';

async function same(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([a, b].map((v) => crypto.subtle.digest('SHA-256', enc.encode(String(v)))));
  return crypto.subtle.timingSafeEqual ? crypto.subtle.timingSafeEqual(x, y) : new Uint8Array(x).every((v, i) => v === new Uint8Array(y)[i]);
}

const csv = (rows) => {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]), cell = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
};

const QUERIES = {
  players: `SELECT p.name, p.phone, datetime(p.created / 1000, 'unixepoch') AS registered,
      (SELECT COUNT(*) FROM results r WHERE r.player_id = p.id) AS games,
      (SELECT MAX(score) FROM results r WHERE r.player_id = p.id AND r.event = 'trivia') AS best_trivia,
      (SELECT MAX(score) FROM results r WHERE r.player_id = p.id AND r.event = 'amq' AND r.mode = 'solo') AS best_music_solo,
      (SELECT MAX(score) FROM results r WHERE r.player_id = p.id AND r.event = 'amq' AND r.mode = 'pvp') AS best_music_pvp,
      p.id AS player_id
    FROM players p ORDER BY p.created DESC`,
  results: `SELECT p.name, p.phone, r.event, r.mode, r.segment, r.score, r.answered, ROUND(r.time_ms / 1000.0, 1) AS answer_seconds,
      datetime(r.created / 1000, 'unixepoch') AS finished, r.game_id
    FROM results r JOIN players p ON p.id = r.player_id ORDER BY r.created DESC`,
  answers: `SELECT p.name, p.phone, a.event, a.mode, a.segment, a.n + 1 AS question, a.given, a.outcome, a.points,
      ROUND(a.ms / 1000.0, 2) AS seconds, datetime(a.created / 1000, 'unixepoch') AS answered_at, a.game_id, a.item
    FROM answers a JOIN players p ON p.id = a.player_id ORDER BY a.created DESC`,
};

export async function admin(req, env, path) {
  if (!env.ADMIN_PASSWORD) return fail(503, 'The admin is off. Set the Worker secret ADMIN_PASSWORD.');
  if (!(await same(req.headers.get('x-admin') || '', env.ADMIN_PASSWORD))) {
    await new Promise((r) => setTimeout(r, 600));   // slows down guessing
    return fail(401, 'Wrong password.');
  }
  const db = env.DB, url = new URL(req.url);
  if (path === '/summary') {
    const one = async (sql) => (await db.prepare(sql).first()).n;
    return json({
      players: await one('SELECT COUNT(*) n FROM players'), games: await one('SELECT COUNT(*) n FROM results'),
      answers: await one('SELECT COUNT(*) n FROM answers'),
      avgSeconds: (await db.prepare("SELECT ROUND(AVG(ms) / 1000.0, 2) n FROM answers WHERE ms IS NOT NULL").first()).n,
    });
  }
  const m = path.match(/^\/(players|results|answers)(\.csv)?$/);
  if (!m) return fail(404, 'Not found.');
  let sql = QUERIES[m[1]], binds = [];
  const player = url.searchParams.get('player');
  if (player && m[1] === 'answers') { sql = sql.replace('ORDER BY', 'WHERE a.player_id = ? ORDER BY'); binds = [player]; }
  if (!m[2]) sql += ' LIMIT 500';
  const { results } = await db.prepare(sql).bind(...binds).all();
  if (m[2]) return new Response(csv(results), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="stall-${m[1]}.csv"`, 'Cache-Control': 'no-store' } });
  return json(results);
}
