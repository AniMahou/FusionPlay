// Anime Shiritori rooms in a Durable Object: one object holds every room, so polling players always meet it.
// The referee is the same code as the local server (server/shiritori/rooms.js).
import { DurableObject } from 'cloudflare:workers';
import { Matcher } from '../server/shiritori/matcher.js';
import { ShiritoriRooms } from '../server/shiritori/rooms.js';
import { AmqRooms } from './amq-rooms.js';
import { BingoRooms } from './bingo-rooms.js';
import { playerOf, ticketFor } from './players.js';

const EVENT = { id: 'shiritori', time_limit: 20 };
// Scores are not stored until registration exists, so the room code's database calls do nothing.
const noDb = { prepare: () => ({ run: () => ({ lastInsertRowid: 0 }) }) };
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

export class ShiritoriHub extends DurableObject {
  async #rooms() {
    // One shared start-up: two requests arriving together used to build two room lists, and the later one
    // replaced the earlier, so a room just made could vanish. Right after a deploy the file can briefly be served
    // as the home page, so retry.
    this.ready ||= (async () => {
      for (let k = 0; ; k++) {
        try {
          const data = await (await this.env.ASSETS.fetch('https://assets.local/data/shiritori.json')).json();
          this.matcher = Matcher.fromData(data);
          this.rooms = new ShiritoriRooms({ matcher: this.matcher, db: noDb, timer: false });
          // Rooms are kept in this object's storage too: its memory is dropped when no phone has asked for a while
          // (all screens locked), and a deploy restarts it. Without this every open room closed then.
          const saved = await this.ctx.storage.list({ prefix: 'shiri:' });
          for (const [key, r] of saved) {
            if (Date.now() - r.touched > 3 * 3600e3) { await this.ctx.storage.delete(key); continue; }
            this.rooms.rooms.set(r.code, { ...r, used: new Set(r.used) });
          }
          this.savedAt = new Map([...this.rooms.rooms.values()].map((r) => [r.code, r.version]));
          return;
        } catch (e) { if (k >= 3) { this.ready = null; throw e; } await new Promise((r) => setTimeout(r, 200)); }
      }
    })();
    await this.ready;
    this.rooms.tick();      // time-outs are applied whenever anyone asks, so no timer is needed
    return this.rooms;
  }

  async fetch(req) {
    // Room requests run one at a time, so "who answered first" follows arrival even while one waits on the database.
    const pathname = new URL(req.url).pathname;
    if (pathname.startsWith('/api/amq/rooms') || pathname.startsWith('/api/bingo/rooms')) {
      const turn = (this.queue || Promise.resolve()).then(() => (pathname.startsWith('/api/bingo') ? this.#bingo(req) : this.#music(req)));
      this.queue = turn.catch(() => {});
      return turn;
    }
    try { return await this.#handle(req); } catch (e) {
      if (!(e instanceof HttpError)) console.log(e.stack);
      return json({ error: e instanceof HttpError ? e.message : 'Something went wrong on the server.' }, e.status || 500);
    }
  }

  // Music quiz PvP rooms (see amq-rooms.js). Players must be logged in: the x-player header names them.
  async #music(req) {
    try {
      this.music ||= new AmqRooms(this.env, this.ctx.storage);
      const path = new URL(req.url).pathname.replace('/api/amq/rooms', '');
      const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
      const player = await playerOf(req, this.env.DB);
      if (!player) throw new HttpError(401, 'Log in or sign up first (top right).');
      const rooms = this.music;
      // Opening or joining a room uses up this player's approved ticket (each player pays at the desk).
      const ticket = ticketFor(this.env.DB, player, body.ticket, 'amq', 'pvp');
      const pay = async () => { const no = (await ticket.check()) || (await ticket.use()); if (no) throw new HttpError(403, no); };
      if (path === '' && req.method === 'POST') { await pay(); const room = await rooms.create(player, body.segment); await rooms.save(room); return json(rooms.view(room, player)); }
      const m = path.match(/^\/([A-Za-z]{5})(?:\/([a-z]+))?(?:\/(\d+))?$/);
      if (!m) throw new HttpError(404, 'Not found.');
      const room = await rooms.get(m[1]);
      const before = `${room.phase}:${room.n}`;
      await rooms.tick(room);
      if (`${room.phase}:${room.n}` !== before) await rooms.save(room);
      if (!m[2] && req.method === 'GET') return json(rooms.view(room, player));
      if (m[2] === 'audio') return await rooms.audio(room, player, Number(m[3]), req);
      if (req.method !== 'POST') throw new HttpError(404, 'Not found.');
      if (m[2] === 'join') {
        if (!room.players.has(player.id)) {   // someone already in the room (a reload) rejoins free
          if (room.phase !== 'lobby') throw new HttpError(409, 'This room has already started. Ask the host for a new one.');
          await pay();
        }
        rooms.add(room, player);
      }
      else if (m[2] === 'start') await rooms.start(room, player);
      else if (m[2] === 'answer') await rooms.answer(room, player, body.n, body.answerId ?? null, !!body.timeUp);
      else if (m[2] === 'leave') { rooms.leave(room, player); if (room.closed) await this.ctx.storage.delete(`amq:${room.code}`); else await rooms.save(room); return json({ left: true }); }
      else throw new HttpError(404, 'Not found.');
      await rooms.save(room);
      return json(rooms.view(room, player));
    } catch (e) {
      if (!e.status) console.log(e.stack);
      return json({ error: e.status ? e.message : 'Something went wrong on the server.' }, e.status || 500);
    }
  }

  // Anime Bingo rooms, one against one (see bingo-rooms.js). Every check runs before the player's approval is used,
  // so a full or started room never costs anyone their paid game.
  async #bingo(req) {
    try {
      this.bingo ||= new BingoRooms(this.env, this.ctx.storage);
      const path = new URL(req.url).pathname.replace('/api/bingo/rooms', '');
      const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
      const player = await playerOf(req, this.env.DB);
      if (!player) throw new HttpError(401, 'Log in or sign up first (top right).');
      const rooms = this.bingo;
      const ticket = ticketFor(this.env.DB, player, body.ticket, 'bingo', 'pvp');
      const pay = async () => { const no = (await ticket.check()) || (await ticket.use()); if (no) throw new HttpError(403, no); };
      if (path === '' && req.method === 'POST') {
        await rooms.canOpen(body.set); await pay();
        const room = await rooms.create(player, body.set); await rooms.save(room); return json(rooms.view(room, player));
      }
      const m = path.match(/^\/([A-Za-z]{5})(?:\/([a-z]+))?$/);
      if (!m) throw new HttpError(404, 'Not found.');
      const room = await rooms.get(m[1]);
      const before = `${room.phase}:${room.i}`;
      await rooms.tick(room);
      if (`${room.phase}:${room.i}` !== before) await rooms.save(room);
      if (!m[2] && req.method === 'GET') return json(rooms.view(room, player));
      if (req.method !== 'POST') throw new HttpError(404, 'Not found.');
      if (m[2] === 'join') { if (rooms.canJoin(room, player)) await pay(); rooms.add(room, player); }
      else if (m[2] === 'start') await rooms.start(room, player);
      else if (m[2] === 'answer') await rooms.answer(room, player, body.i, body.answerId ?? null, !!body.timeUp);
      else if (m[2] === 'leave') { rooms.leave(room, player); if (room.closed) await this.ctx.storage.delete(`bingo:${room.code}`); else await rooms.save(room); return json({ left: true }); }
      else throw new HttpError(404, 'Not found.');
      await rooms.save(room);
      return json(rooms.view(room, player));
    } catch (e) {
      if (!e.status) console.log(e.stack);
      return json({ error: e.status ? e.message : 'Something went wrong on the server.' }, e.status || 500);
    }
  }

  /** Writes a room to storage when it changed (or deletes it once it is gone), so it survives the object restarting. */
  async #persist(room) {
    if (!room) return;
    if (!this.rooms.rooms.has(room.code)) { this.savedAt.delete(room.code); await this.ctx.storage.delete(`shiri:${room.code}`); return; }
    if (this.savedAt.get(room.code) === room.version) return;
    this.savedAt.set(room.code, room.version);
    await this.ctx.storage.put(`shiri:${room.code}`, { ...room, used: [...room.used] });
  }

  async #handle(req) {
    let touched = null;
    try { return await this.#route(req, (room) => { touched = room; }); } finally { await this.#persist(touched); }
  }

  async #route(req, touch) {
    const rooms = await this.#rooms(), path = new URL(req.url).pathname.replace('/api/shiritori', '');
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const need = (v, msg) => (v == null || String(v).trim() === '' ? (() => { throw new HttpError(400, msg); })() : String(v).trim());
    // Creating and joining need a logged-in account (header x-player = account id) with an approved ticket.
    // After that the room's own token (also sent as x-player) identifies the player inside the room.
    const account = async () => {
      const p = await playerOf(req, this.env.DB);
      if (!p) throw new HttpError(401, 'Log in or sign up first (top right).');
      return p;
    };
    const ticketOf = (p) => ticketFor(this.env.DB, p, body.ticket, 'shiritori', 'pvp');
    const pay = async (t) => { const no = (await t.check()) || (await t.use()); if (no) throw new HttpError(403, no); };
    const view = (room, p) => rooms.view(room, p);

    if (path === '/info') return json({ indexed: this.matcher.size, hostRuling: !!this.env.HOST_PIN });
    if (path === '/rooms' && req.method === 'POST') {
      if (body.eventId !== 'shiritori') throw new HttpError(404, 'This event is closed.');
      if (!this.matcher.size) throw new HttpError(503, 'The Shiritori name index is missing.');
      const p = await account(); await pay(ticketOf(p));
      const { room, player } = rooms.create(EVENT, (p.username || p.name).slice(0, 20), `player ${p.id}`);
      touch(room);
      return json({ code: room.code, token: player.token });
    }
    const m = path.match(/^\/rooms\/([A-Za-z0-9]{5})(?:\/([a-z]+))?$/);
    if (!m) throw new HttpError(404, 'Not found.');
    const room = rooms.get(m[1]) || (() => { throw new HttpError(404, "That room doesn't exist or has closed. Check the code."); })();
    touch(room);
    const token = req.headers.get('x-player') || '', me = rooms.player(room, token);
    if (!m[2] && req.method === 'GET') return json(view(room, me));
    if (m[2] === 'join') {
      const p = await account(), name = (p.username || p.name).slice(0, 20), contact = `player ${p.id}`;
      // Back in a room you are already in (another phone, cleared storage): same seat, no new ticket.
      const mine = room.players.find((x) => x.contact === contact);
      if (mine) return json({ code: room.code, token: mine.token });
      if (room.status !== 'lobby') throw new HttpError(409, 'This game has already started.');
      if (room.players.length >= 12) throw new HttpError(409, 'This room is full (12 players).');
      if (room.players.some((x) => x.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, 'Someone in this room already uses that name.');
      await pay(ticketOf(p));
      try { return json({ code: room.code, token: rooms.join(room, name, contact).token }); } catch (e) { throw new HttpError(409, e.message); }
    }
    if (m[2] === 'rule') {
      const pin = this.env.HOST_PIN;
      if (!pin) throw new HttpError(503, 'Host rulings are off. Set HOST_PIN for the Worker.');
      if (String(body.pin || '') !== pin) throw new HttpError(403, 'Wrong host PIN.');
      return json({ result: rooms.rule(room, !!body.accept, body.text), room: view(room, me) });
    }
    if (!me) throw new HttpError(403, "You're not in this room. Join it with the code first.");
    const acts = {
      ready: () => rooms.setReady(room, me, body.ready), start: () => rooms.start(room, me), leave: () => rooms.leave(room, me),
      play: () => rooms.play(room, me, body.text), choose: () => rooms.choose(room, me, String(body.option)), appeal: () => rooms.appeal(room, me),
    };
    if (!acts[m[2]] || req.method !== 'POST') throw new HttpError(404, 'Not found.');
    let result;
    try { result = acts[m[2]]() || { status: 'ok' }; } catch (e) { throw new HttpError(409, e.message); }
    return json({ result, room: view(room, me) });
  }
}
