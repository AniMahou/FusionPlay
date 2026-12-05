// The stall site as one Worker: static pages (ASSETS), the music quiz, trivia and Link the Meme (D1), and Shiritori, music quiz
// and Bingo rooms (Durable Object).
import { amq } from './amq.js';
import { trivia } from './trivia.js';
import { meme } from './meme.js';
import { events, realms } from './catalog.js';
import { fail, leaderboard, login, me, requests, signup } from './players.js';
import { admin } from './admin.js';
import { bingoInfo } from './bingo-rooms.js';
export { ShiritoriHub } from './hub.js';

export default {
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname;
    if (!path.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      if (path === '/api/catalog') return Response.json({ realms, events });
      // Name-and-phone registration was replaced by accounts; an old page still open on a phone is told to reload.
      if (path === '/api/players' && req.method === 'POST') return fail(410, 'The site was updated. Reload the page, then sign up or log in at the top right.');
      if (path === '/api/account/signup' && req.method === 'POST') return await signup(req, env.DB);
      if (path === '/api/account/login' && req.method === 'POST') return await login(req, env.DB);
      if (path === '/api/account/me') return await me(req, env.DB);
      if (path === '/api/requests' || path.startsWith('/api/requests/')) return await requests(req, env.DB, path.slice('/api/requests'.length));
      if (path === '/api/leaderboard') return await leaderboard(env.DB, url, req);
      if (path.startsWith('/api/admin/')) return await admin(req, env, path.slice('/api/admin'.length));
      if (path === '/api/bingo/info') return Response.json(await bingoInfo(env.DB), { headers: { 'Cache-Control': 'no-store' } });
      if (path.startsWith('/api/bingo/rooms')) return await env.HUB.get(env.HUB.idFromName('hub')).fetch(req);
      if (path.startsWith('/api/amq/rooms')) return await env.HUB.get(env.HUB.idFromName('hub')).fetch(req);
      if (path.startsWith('/api/amq/')) return await amq(req, env, path.slice('/api/amq'.length));
      if (path.startsWith('/api/trivia/')) return await trivia(req, env, path.slice('/api/trivia'.length));
      if (path.startsWith('/api/meme/')) return await meme(req, env, path.slice('/api/meme'.length));
      if (path.startsWith('/api/shiritori/')) return await env.HUB.get(env.HUB.idFromName('hub')).fetch(req);
    } catch (e) {
      console.log(e.stack);
      return Response.json({ error: 'Something went wrong on the server.' }, { status: 500 });
    }
    return Response.json({ error: 'Not found.' }, { status: 404 });
  },
};
