// Anime Bingo, one against one. A poster at the stall shows a grid of numbered anime (two posters: set 1 and set 2).
// Both phones show the same number at the same moment; each player finds it on the poster and picks the anime from
// the list within 12 seconds. Right +10; if the other player was right first, +5. Wrong −5. No answer 0.
// Every number of the set comes up once, in a random order. Nobody learns during the game whether an answer was
// right (the posters are replayed all day, so the answers must not leak); the final scores show at the end.
// The rooms live in the ShiritoriHub Durable Object, which handles one request at a time, so "who was first" is exact.
import { isRight } from './amq.js';
import { logAnswer, logResult } from './players.js';

export const BINGO = { time: 12, first: 10, second: 5, wrong: -5, gap: 3, players: 2 };
const GRACE = 0.7;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const READY_MS = 3000;
const IDLE_MS = 2 * 3600e3;
const err = (status, message) => Object.assign(new Error(message), { status });
const setOf = (v) => (Number(v) === 2 ? 2 : 1);

/** How many numbers each set has (0 until the sets are loaded). */
export async function bingoInfo(db) {
  const { results } = await db.prepare('SELECT set_no, COUNT(*) n FROM bingo_cells GROUP BY set_no').all();
  const n = Object.fromEntries(results.map((r) => [r.set_no, r.n]));
  return { rules: BINGO, sets: { 1: n[1] || 0, 2: n[2] || 0 } };
}

export class BingoRooms {
  constructor(env, storage) { this.env = env; this.storage = storage; this.rooms = new Map(); }

  async save(room) {
    await this.storage.put(`bingo:${room.code}`, { ...room, players: [...room.players.values()], answers: [...room.answers] });
  }

  async load(code) {
    const saved = await this.storage.get(`bingo:${code}`);
    if (!saved) return null;
    const room = { ...saved, players: new Map(saved.players.map((p) => [p.id, p])), answers: new Map(saved.answers) };
    this.rooms.set(code, room);
    return room;
  }

  code() {
    for (;;) {
      const c = Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => LETTERS[b % LETTERS.length]).join('');
      if (!this.rooms.has(c)) return c;
    }
  }

  /** The checks before a player pays: opening needs a loaded set. */
  async canOpen(set) {
    const row = await this.env.DB.prepare('SELECT COUNT(*) n FROM bingo_cells WHERE set_no = ?').bind(setOf(set)).first();
    if (!row?.n) throw err(409, `Set ${setOf(set)} has not been added yet. Ask the stall team.`);
  }

  /** The checks before a player pays to join: a room still in its lobby with a free seat. */
  canJoin(room, player) {
    if (room.players.has(player.id)) return false;   // already in (a reload): rejoins free
    if (room.phase !== 'lobby') throw err(409, 'This game has already started. Ask for a new room.');
    if ([...room.players.values()].filter((p) => !p.left).length >= BINGO.players) throw err(409, 'This room already has two players. Bingo is one against one.');
    return true;
  }

  async create(player, set) {
    for (const [c, r] of this.rooms) if (Date.now() - r.touched > IDLE_MS) { this.rooms.delete(c); await this.storage.delete(`bingo:${c}`); }
    const room = { code: this.code(), set: setOf(set), hostId: player.id, players: new Map(), phase: 'lobby', cells: [], i: 0,
      roundStart: 0, answers: new Map(), rightCount: 0, touched: Date.now(), gameId: crypto.randomUUID().replace(/-/g, '') };
    this.rooms.set(room.code, room);
    this.add(room, player);
    return room;
  }

  add(room, player) {
    if (room.players.has(player.id)) { room.players.get(player.id).name = player.name; return; }
    room.players.set(player.id, { id: player.id, name: player.name, score: 0, answered: 0, right: 0, time_ms: 0, left: false });
  }

  async get(code) {
    code = String(code || '').toUpperCase();
    const room = this.rooms.get(code) || (await this.load(code));
    if (!room) throw err(404, "That room doesn't exist or has closed. Check the code.");
    room.touched = Date.now();
    return room;
  }

  async start(room, player) {
    if (room.hostId !== player.id) throw err(403, 'Only the player who opened the room can start.');
    if (room.phase !== 'lobby') throw err(409, 'The game has already started.');
    if ([...room.players.values()].filter((p) => !p.left).length < 2) throw err(409, 'Wait for the other player to join.');
    // The whole set, shuffled, with each anime's answer keys, so answers are checked without another lookup.
    const { results } = await this.env.DB.prepare('SELECT b.n, b.anime_id, a.keys FROM bingo_cells b JOIN amq_anime a ON a.id = b.anime_id WHERE b.set_no = ? ORDER BY random()')
      .bind(room.set).all();
    if (!results.length) throw err(409, `Set ${room.set} has not been added yet. Ask the stall team.`);
    room.cells = results;
    room.phase = 'play';
    this.openRound(room, 0, READY_MS);
  }

  openRound(room, i, delay) { room.i = i; room.roundStart = Date.now() + delay; room.answers = new Map(); room.rightCount = 0; }

  /** Closes the round once its time is up or both have answered, then opens the next one or ends the game. */
  async tick(room) {
    if (room.phase !== 'play') return;
    const active = [...room.players.values()].filter((p) => !p.left);
    const over = Date.now() > room.roundStart + (BINGO.time + GRACE) * 1000;
    const allIn = active.length > 0 && active.every((p) => room.answers.has(p.id));
    if (!over && !allIn) return;
    const db = this.env.DB, cell = room.cells[room.i], log = [];
    for (const p of active) if (!room.answers.has(p.id)) {
      room.answers.set(p.id, { outcome: 'timeout', points: 0 });
      log.push(logAnswer(db, { player: p.id, event: 'bingo', mode: 'pvp', segment: 'anime', game: room.gameId, n: room.i, item: `${room.set}-${cell.n}`, outcome: 'timeout', points: 0, ms: null }));
    }
    if (room.i + 1 < room.cells.length && active.length) this.openRound(room, room.i + 1, BINGO.gap * 1000);
    else {
      room.phase = 'over';
      for (const p of room.players.values()) {
        log.push(logResult(db, { player: p.id, event: 'bingo', mode: 'pvp', segment: 'anime', game: `${room.gameId}-${p.id.slice(0, 8)}`, score: p.score, answered: p.answered, time_ms: p.time_ms }));
      }
    }
    if (log.length) await db.batch(log);
  }

  async answer(room, player, i, given, timeUp = false) {
    if (room.phase !== 'play' || i !== room.i) throw err(409, 'That number is already over.');
    const me = room.players.get(player.id);
    if (!me || me.left) throw err(403, "You're not in this room.");
    if (room.answers.has(player.id)) throw err(409, 'You already answered this number.');
    const ms = Date.now() - room.roundStart;
    if (ms < 0) throw err(409, 'The number has not shown yet.');
    const db = this.env.DB, cell = room.cells[room.i], none = given === null || given === undefined || given === '';
    let outcome = 'skip', points = 0;
    if (ms / 1000 > BINGO.time + GRACE || (none && timeUp)) outcome = 'timeout';
    else if (!none) {
      const right = await isRight(db, 'anime', cell, given);
      if (right === null) throw err(400, 'Pick an anime from the list.');
      outcome = right ? 'right' : 'wrong';
      // Both right: the faster one gets the full points, the other a part. Right while the other was wrong: full.
      points = right ? (room.rightCount++ === 0 ? BINGO.first : BINGO.second) : BINGO.wrong;
    }
    const timed = outcome === 'right' || outcome === 'wrong';
    room.answers.set(player.id, { outcome, points });
    me.score += points; me.answered += timed ? 1 : 0; me.right += outcome === 'right' ? 1 : 0; me.time_ms += timed ? ms : 0;
    await logAnswer(db, { player: player.id, event: 'bingo', mode: 'pvp', segment: 'anime', game: room.gameId, n: room.i, item: `${room.set}-${cell.n}`, given: given ?? '', outcome, points, ms: timed ? ms : null }).run();
    await this.tick(room);
  }

  leave(room, player) {
    const me = room.players.get(player.id);
    if (!me) return;
    if (room.phase === 'lobby') room.players.delete(player.id); else me.left = true;
    if (room.hostId === player.id) {
      const next = [...room.players.values()].find((p) => !p.left);
      if (next) room.hostId = next.id; else { this.rooms.delete(room.code); room.closed = true; }
    }
  }

  /** What one phone sees: the number to find, never its anime. Scores stay hidden until the game is over. */
  view(room, player) {
    const now = Date.now(), over = room.phase === 'over';
    const players = [...room.players.values()].filter((p) => !p.left || over).map((p) => ({
      name: p.name, host: p.id === room.hostId, you: p.id === player?.id, answered: room.phase === 'play' && room.answers.has(p.id),
      ...(over ? { score: p.score, right: p.right, left: p.left } : {}),
    }));
    if (over) players.sort((a, b) => b.score - a.score);
    return {
      code: room.code, set: room.set, phase: room.phase, you: room.players.has(player?.id), isHost: room.hostId === player?.id,
      players, i: room.i, total: room.cells.length, number: room.phase === 'play' ? room.cells[room.i].n : null,
      time: BINGO.time, startsIn: room.roundStart - now, answered: room.answers.has(player?.id),
    };
  }
}
