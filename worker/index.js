// The stall site as one Worker: static pages (ASSETS), the music quiz (D1) and Shiritori rooms (Durable Object).
import { amq } from './amq.js';
import { trivia } from './trivia.js';
import { events, realms } from './catalog.js';
import { leaderboard, register } from './players.js';
import { admin } from './admin.js';
export { ShiritoriHub } from './hub.js';

export default {
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname;
    if (!path.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      if (path === '/api/catalog') return Response.json({ realms, events });
      if (path === '/api/players' && req.method === 'POST') return await register(req, env.DB);
      if (path === '/api/leaderboard') return await leaderboard(env.DB, url, req);
      if (path.startsWith('/api/admin/')) return await admin(req, env, path.slice('/api/admin'.length));
      if (path.startsWith('/api/amq/rooms')) return await env.HUB.get(env.HUB.idFromName('hub')).fetch(req);
      if (path.startsWith('/api/amq/')) return await amq(req, env, path.slice('/api/amq'.length));
      if (path.startsWith('/api/trivia/')) return await trivia(req, env, path.slice('/api/trivia'.length));
      if (path.startsWith('/api/shiritori/')) return await env.HUB.get(env.HUB.idFromName('hub')).fetch(req);
    } catch (e) {
      console.log(e.stack);
      return Response.json({ error: 'Something went wrong on the server.' }, { status: 500 });
    }
    return Response.json({ error: 'Not found.' }, { status: 404 });
  },
};
