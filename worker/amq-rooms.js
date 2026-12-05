// Anime Music Quiz, PvP rooms. They live in the ShiritoriHub Durable Object (one object, so every phone meets
// the same rooms, and it handles one request at a time, so "who answered first" is exact).
// A host opens a room and gets a 5-letter code; any number of players join with it. Each round plays a song for
// 20 seconds. Right answers score +10, +8, then +6 for everyone after, in the order they reach the server.
// A wrong answer is −5 for everyone, a skip or no answer 0. Nobody learns who was right until the final standings.
import { PVP, GRACE, clip, isRight, segmentOf } from './amq.js';
import { logAnswer, logResult } from './players.js';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';   // no I or O, they look like 1 and 0
const READY_MS = 3000;                          // "get ready" before the first song, while phones load it
const IDLE_MS = 2 * 3600e3;
const err = (status, message) => Object.assign(new Error(message), { status });

export class AmqRooms {
  // storage: the Durable Object's own storage, so a room survives the object being unloaded while phones are idle.
  constructor(env, storage) { this.env = env; this.storage = storage; this.rooms = new Map(); }

  async save(room) {
    const { track, ...rest } = room;
    await this.storage.put(`amq:${room.code}`, { ...rest, players: [...room.players.values()], answers: [...room.answers] });
  }

  async load(code) {
    const saved = await this.storage.get(`amq:${code}`);
    if (!saved) return null;
    const room = { ...saved, players: new Map(saved.players.map((p) => [p.id, p])), answers: new Map(saved.answers), track: null };
    this.rooms.set(code, room);
    return room;
  }

  code() {
    for (;;) {
      const c = Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => LETTERS[b % LETTERS.length]).join('');
      if (!this.rooms.has(c)) return c;   // a clash with an unloaded saved room is one in 8 million; it would be replaced
    }
  }

  async create(player, segment) {
    for (const [c, r] of this.rooms) if (Date.now() - r.touched > IDLE_MS) { this.rooms.delete(c); await this.storage.delete(`amq:${c}`); }
    const room = { code: this.code(), segment: segmentOf(segment), hostId: player.id, players: new Map(), phase: 'lobby', order: [], n: 0,
      roundStart: 0, answers: new Map(), rightCount: 0, touched: Date.now(), gameId: crypto.randomUUID().replace(/-/g, '') };
    this.rooms.set(room.code, room);
    this.add(room, player);
    return room;
  }

  add(room, player) {
    if (room.players.has(player.id)) { room.players.get(player.id).name = player.name; return; }
    if (room.phase !== 'lobby') throw err(409, 'This room has already started. Ask the host for a new one.');
    room.players.set(player.id, { id: player.id, name: player.name, score: 0, answered: 0, time_ms: 0, left: false });
  }

  async get(code) {
    code = String(code || '').toUpperCase();
    const room = this.rooms.get(code) || (await this.load(code));
    if (!room) throw err(404, "That room doesn't exist or has closed. Check the code.");
    room.touched = Date.now();
    return room;
  }

  async start(room, player) {
    if (room.hostId !== player.id) throw err(403, 'Only the host can start the game.');
    if (room.phase !== 'lobby') throw err(409, 'The game has already started.');
    if ([...room.players.values()].filter((p) => !p.left).length < 2) throw err(409, 'Wait for at least one more player.');
    const db = this.env.DB;
    const { results } = await db.prepare('SELECT id FROM amq_tracks WHERE segment = ? ORDER BY random() LIMIT ?').bind(room.segment, PVP.rounds).all();
    if (!results.length) throw err(409, 'No songs have been added for this section yet.');
    room.order = results.map((r) => r.id);
    room.phase = 'play';
    this.openRound(room, 0, READY_MS);
  }

  openRound(room, n, delay) {
    room.n = n; room.roundStart = Date.now() + delay; room.answers = new Map(); room.rightCount = 0;
    room.track = null;
  }

  async track(room) {
    room.track ||= await this.env.DB.prepare('SELECT * FROM amq_tracks WHERE id = ?').bind(room.order[room.n]).first();
    return room.track;
  }

  /** Closes the round once its time is up or every player has answered, then opens the next one or ends the game. */
  async tick(room) {
    if (room.phase !== 'play') return;
    const active = [...room.players.values()].filter((p) => !p.left);
    const over = Date.now() > room.roundStart + (PVP.listen + GRACE) * 1000;
    const allIn = active.length > 0 && active.every((p) => room.answers.has(p.id));
    if (!over && !allIn) return;
    const db = this.env.DB, track = await this.track(room), log = [];
    for (const p of active) if (!room.answers.has(p.id)) {
      room.answers.set(p.id, { outcome: 'timeout', points: 0, ms: null });
      log.push(logAnswer(db, { player: p.id, event: 'amq', mode: 'pvp', segment: room.segment, game: room.gameId, n: room.n, item: track.id, outcome: 'timeout', points: 0, ms: null }));
    }
    if (room.n + 1 < room.order.length) this.openRound(room, room.n + 1, PVP.gap * 1000);
    else {
      room.phase = 'over';
      for (const p of room.players.values()) {
        log.push(logResult(db, { player: p.id, event: 'amq', mode: 'pvp', segment: room.segment, game: `${room.gameId}-${p.id.slice(0, 8)}`, score: p.score, answered: p.answered, time_ms: p.time_ms }));
      }
    }
    if (log.length) await db.batch(log);
  }

  async answer(room, player, n, given, timeUp = false) {
    if (room.phase !== 'play' || n !== room.n) throw err(409, 'That song is already over.');
    const me = room.players.get(player.id);
    if (!me || me.left) throw err(403, "You're not in this room.");
    if (room.answers.has(player.id)) throw err(409, 'You already answered this song.');
    const ms = Date.now() - room.roundStart;
    if (ms < 0) throw err(409, 'The song has not started yet.');
    const db = this.env.DB, track = await this.track(room);
    let outcome = 'skip', points = 0;
    if (ms / 1000 > PVP.listen + GRACE || ((given === null || given === undefined || given === '') && timeUp)) outcome = 'timeout';
    else if (given !== null && given !== undefined && given !== '') {
      const right = await isRight(db, room.segment, track, given);
      if (right === null) throw err(400, 'Pick an anime from the list.');
      outcome = right ? 'right' : 'wrong';
      points = right ? PVP.points[Math.min(room.rightCount++, PVP.points.length - 1)] : PVP.wrong;
    }
    const timed = outcome === 'right' || outcome === 'wrong';
    room.answers.set(player.id, { outcome, points, ms: timed ? ms : null });
    me.score += points; me.answered += timed ? 1 : 0; me.time_ms += timed ? ms : 0;
    await logAnswer(db, { player: player.id, event: 'amq', mode: 'pvp', segment: room.segment, game: room.gameId, n: room.n, item: track.id, given: given ?? '', outcome, points, ms: timed ? ms : null }).run();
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

  /** What one phone sees. Scores stay hidden until the game is over. */
  view(room, player) {
    const now = Date.now(), over = room.phase === 'over';
    const players = [...room.players.values()].filter((p) => !p.left || over).map((p) => ({
      name: p.name, host: p.id === room.hostId, you: p.id === player?.id, answered: room.phase === 'play' && room.answers.has(p.id),
      ...(over ? { score: p.score } : {}),
    }));
    if (over) players.sort((a, b) => b.score - a.score || 0);
    return {
      code: room.code, segment: room.segment, phase: room.phase, you: room.players.has(player?.id), isHost: room.hostId === player?.id,
      players, n: room.n, total: room.order.length || PVP.rounds, listen: PVP.listen, startsIn: room.roundStart - now,
      answered: room.answers.has(player?.id),
    };
  }

  /** The current song, only for players in the room. */
  async audio(room, player, n, req) {
    if (!room.players.has(player.id)) throw err(403, "You're not in this room.");
    if (room.phase !== 'play' || n !== room.n) throw err(409, 'That song is already over.');
    return clip(this.env, req, await this.track(room));
  }
}
