// Anime Shiritori rooms in a Durable Object: one object holds every room, so polling players always meet it.
// The referee is the same code as the local server (server/shiritori/rooms.js).
import { DurableObject } from 'cloudflare:workers';
import { Matcher } from '../server/shiritori/matcher.js';
import { ShiritoriRooms } from '../server/shiritori/rooms.js';
import { AmqRooms } from './amq-rooms.js';
import { playerOf } from './players.js';

const EVENT = { id: 'shiritori', time_limit: 20 };
// Scores are not stored until registration exists, so the room code's database calls do nothing.
const noDb = { prepare: () => ({ run: () => ({ lastInsertRowid: 0 }) }) };
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

export class ShiritoriHub extends DurableObject {
  async #rooms() {
    if (!this.rooms) {
      const data = await (await this.env.ASSETS.fetch('https://assets.local/data/shiritori.json')).json();
      this.matcher = Matcher.fromData(data);
      this.rooms = new ShiritoriRooms({ matcher: this.matcher, db: noDb, timer: false });
    }
    this.rooms.tick();      // time-outs are applied whenever anyone asks, so no timer is needed
    return this.rooms;
  }

  async fetch(req) {
    // Room requests run one at a time, so "who answered first" follows arrival even while one waits on the database.
    if (new URL(req.url).pathname.startsWith('/api/amq/rooms')) {
      const turn = (this.queue || Promise.resolve()).then(() => this.#music(req));
      this.queue = turn.catch(() => {});
      return turn;
    }
    try { return await this.#handle(req); } catch (e) {
      if (!(e instanceof HttpError)) console.log(e.stack);
      return json({ error: e instanceof HttpError ? e.message : 'Something went wrong on the server.' }, e.status || 500);
    }
  }

  // Music quiz PvP rooms (see amq-rooms.js). Players must be registered: the x-player header names them.
  async #music(req) {
    try {
      this.music ||= new AmqRooms(this.env, this.ctx.storage);
      const path = new URL(req.url).pathname.replace('/api/amq/rooms', '');
      const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
      const player = await playerOf(req, this.env.DB);
      if (!player) throw new HttpError(401, 'Register with your name and phone first.');
      const rooms = this.music;
      if (path === '' && req.method === 'POST') { const room = await rooms.create(player, body.segment); await rooms.save(room); return json(rooms.view(room, player)); }
      const m = path.match(/^\/([A-Za-z]{5})(?:\/([a-z]+))?(?:\/(\d+))?$/);
      if (!m) throw new HttpError(404, 'Not found.');
      const room = await rooms.get(m[1]);
      const before = `${room.phase}:${room.n}`;
      await rooms.tick(room);
      if (`${room.phase}:${room.n}` !== before) await rooms.save(room);
      if (!m[2] && req.method === 'GET') return json(rooms.view(room, player));
      if (m[2] === 'audio') return await rooms.audio(room, player, Number(m[3]), req);
      if (req.method !== 'POST') throw new HttpError(404, 'Not found.');
      if (m[2] === 'join') rooms.add(room, player);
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

  async #handle(req) {
    const rooms = await this.#rooms(), path = new URL(req.url).pathname.replace('/api/shiritori', '');
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const need = (v, msg) => (v == null || String(v).trim() === '' ? (() => { throw new HttpError(400, msg); })() : String(v).trim());
    const who = () => ({ name: need(body.name, 'Enter your name.').slice(0, 20), contact: need(body.contact, 'Enter an email or phone number.').slice(0, 120) });
    const view = (room, p) => rooms.view(room, p);

    if (path === '/info') return json({ indexed: this.matcher.size, hostRuling: !!this.env.HOST_PIN });
    if (path === '/rooms' && req.method === 'POST') {
      if (body.eventId !== 'shiritori') throw new HttpError(404, 'This event is closed.');
      if (!this.matcher.size) throw new HttpError(503, 'The Shiritori name index is missing.');
      const { name, contact } = who(), { room, player } = rooms.create(EVENT, name, contact);
      return json({ code: room.code, token: player.token });
    }
    const m = path.match(/^\/rooms\/([A-Za-z0-9]{5})(?:\/([a-z]+))?$/);
    if (!m) throw new HttpError(404, 'Not found.');
    const room = rooms.get(m[1]) || (() => { throw new HttpError(404, "That room doesn't exist or has closed. Check the code."); })();
    const token = req.headers.get('x-player') || '', me = rooms.player(room, token);
    if (!m[2] && req.method === 'GET') return json(view(room, me));
    if (m[2] === 'join') {
      const { name, contact } = who();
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
