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
  return db.prepare('SELECT id, name, username, email FROM players WHERE id = ?').bind(id).first();
}

/* ---------- Accounts: sign up with username, email and phone; log in with the username or the email ---------- */
// There is no password, as the stall asked: knowing a username is enough to log in. Paid approvals are therefore tied
// to the request id the player's own phone raised (see useTicket), not to the account alone.
const USERNAME = /^[A-Za-z0-9_.]{3,20}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Anyone who knows a username can log in, so the player's own screens get the email and phone masked. Only the stall
// team (/staff) sees them in full.
const maskEmail = (e) => { const [u, d] = String(e || '').split('@'); return d ? `${u.slice(0, 2)}***@${d}` : ''; };
const maskPhone = (v) => { const s = String(v || ''); return s.length > 4 ? `${'•'.repeat(s.length - 4)}${s.slice(-4)}` : s; };
const account = (p) => ({ id: p.id, name: p.name, username: p.username, email: maskEmail(p.email) });

export async function signup(req, db) {
  const body = await req.json().catch(() => ({}));
  const username = String(body.username ?? '').trim(), email = String(body.email ?? '').trim().toLowerCase(), phone = phoneOf(body.phone);
  if (!USERNAME.test(username)) return fail(400, 'Pick a username of 3 to 20 letters, numbers, dots or underscores.');
  if (!EMAIL.test(email) || email.length > 120) return fail(400, 'Enter a valid email address.');
  if (phone.replace('+', '').length < 8 || phone.length > 16) return fail(400, 'Enter a phone number we can reach you on.');
  if (await db.prepare('SELECT 1 FROM players WHERE username = ? COLLATE NOCASE').bind(username).first()) return fail(409, 'That username is taken. Try another one.');
  if (await db.prepare('SELECT 1 FROM players WHERE email = ? COLLATE NOCASE').bind(email).first()) return fail(409, 'That email already has an account. Log in instead.');
  const byPhone = await db.prepare('SELECT id, username FROM players WHERE phone = ?').bind(phone).first();
  if (byPhone?.username) return fail(409, `This phone number already has an account (${byPhone.username}). Log in instead.`);
  try {
    if (byPhone) {
      // Played earlier with only a name and this phone: the account takes over that player, so earlier scores stay.
      await db.prepare('UPDATE players SET username = ?, email = ?, name = ? WHERE id = ?').bind(username, email, username, byPhone.id).run();
      return json(account({ id: byPhone.id, name: username, username, email }));
    }
    const id = crypto.randomUUID().replace(/-/g, '');
    await db.prepare('INSERT INTO players (id, name, phone, created, username, email) VALUES (?, ?, ?, ?, ?, ?)').bind(id, username, phone, Date.now(), username, email).run();
    return json(account({ id, name: username, username, email }));
  } catch (e) {
    if (/UNIQUE/i.test(String(e.message))) return fail(409, 'That username or email was just taken. Try another one.');
    throw e;
  }
}

export async function login(req, db) {
  const body = await req.json().catch(() => ({}));
  const who = String(body.who ?? '').trim();
  if (!who) return fail(400, 'Enter your username or email.');
  const p = await db.prepare(`SELECT id, name, username, email FROM players WHERE ${who.includes('@') ? 'email' : 'username'} = ? COLLATE NOCASE`).bind(who).first();
  if (!p) return fail(404, who.includes('@') ? 'No account has that email. Sign up first.' : 'No account has that username. Sign up first.');
  return json(account(p));
}

/** The profile page: the account, its play requests and its best score per game. */
export async function me(req, db) {
  const p = await playerOf(req, db);
  if (!p) return fail(401, 'Log in first.');
  const full = await db.prepare('SELECT id, name, username, email, phone, created FROM players WHERE id = ?').bind(p.id).first();
  const { results: requests } = await db.prepare('SELECT id, event, segment, mode, status, created FROM requests WHERE player_id = ? ORDER BY created DESC LIMIT 20').bind(p.id).all();
  const { results: best } = await db.prepare('SELECT event, mode, segment, MAX(score) AS score, COUNT(*) AS games FROM results WHERE player_id = ? GROUP BY event, mode, segment').bind(p.id).all();
  return json({ ...full, email: maskEmail(full.email), phone: maskPhone(full.phone), requests, best });
}

/* ---------- Paid play: a request per game, approved by the stall team, used up by one game ---------- */
const GAMES = { trivia: ['solo'], amq: ['solo', 'pvp'], meme: ['solo'], shiritori: ['pvp'], bingo: ['pvp'] };

export async function requests(req, db, path) {
  const p = await playerOf(req, db);
  if (!p) return fail(401, 'Log in first.');
  if (path === '' && req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    const event = String(body.event || ''), mode = String(body.mode || 'solo'), segment = body.segment === 'genshin' ? 'genshin' : 'anime';
    if (!GAMES[event]?.includes(mode)) return fail(400, 'Unknown game.');
    // One open request per game and mode: pressing Start again shows the same one instead of a second payment.
    const open = await db.prepare("SELECT id, event, segment, mode, status FROM requests WHERE player_id = ? AND event = ? AND mode = ? AND status IN ('pending', 'approved') ORDER BY created DESC LIMIT 1")
      .bind(p.id, event, mode).first();
    if (open) return json(open);
    const id = crypto.randomUUID().replace(/-/g, '');
    await db.prepare('INSERT INTO requests (id, player_id, event, segment, mode, created) VALUES (?, ?, ?, ?, ?, ?)').bind(id, p.id, event, segment, mode, Date.now()).run();
    return json({ id, event, segment, mode, status: 'pending' });
  }
  const m = path.match(/^\/([0-9a-f]{32})(\/cancel)?$/);
  if (!m) return fail(404, 'Not found.');
  if (m[2] && req.method === 'POST') {
    await db.prepare("UPDATE requests SET status = 'cancelled', decided = ? WHERE id = ? AND player_id = ? AND status IN ('pending', 'approved')").bind(Date.now(), m[1], p.id).run();
  }
  const r = await db.prepare('SELECT id, event, segment, mode, status FROM requests WHERE id = ? AND player_id = ?').bind(m[1], p.id).first();
  return r ? json(r) : fail(404, 'That request was not found.');
}

/**
 * The gate in front of every game start. `ticket` is the request id this phone raised; it must be approved and is used up.
 * check() runs before the game's own checks (no songs, room started), use() after, so a refused start keeps the ticket.
 */
export function ticketFor(db, player, ticket, event, mode) {
  const id = /^[0-9a-f]{32}$/.test(String(ticket || '')) ? String(ticket) : '';
  const NO = 'This game needs the stall team to approve it first. Pay at the desk, then press Start again.';
  return {
    async check() {
      if (!id) return NO;
      const r = await db.prepare('SELECT status FROM requests WHERE id = ? AND player_id = ? AND event = ? AND mode = ?').bind(id, player.id, event, mode).first();
      if (!r) return NO;
      if (r.status === 'used') return 'That approval was already used for a game. Press Start to ask for a new one.';
      return r.status === 'approved' ? null : NO;
    },
    async use() {
      const done = await db.prepare("UPDATE requests SET status = 'used', used_at = ? WHERE id = ? AND player_id = ? AND event = ? AND mode = ? AND status = 'approved'")
        .bind(Date.now(), id, player.id, event, mode).run();
      return done.meta.changes === 1 ? null : 'That approval was already used for a game. Press Start to ask for a new one.';
    },
  };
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
