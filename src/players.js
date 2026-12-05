// Accounts and paid play, the live leaderboard and the thank-you screen, shared by every game.
// The player is remembered on this phone (localStorage) and sent to the server as the x-player header.
import lottie from 'lottie-web/build/player/lottie_light';
import confetti from './confetti.json';

const KEY = 'animahou-player';
export const player = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };
export const forget = () => localStorage.removeItem(KEY);
const headers = () => ({ 'Content-Type': 'application/json', ...(player() ? { 'x-player': player().id } : {}) });

/** fetch for the quiz APIs: JSON in and out, the player header, and a readable error. */
export async function api(url, body) {
  const res = await fetch(url, body ? { method: 'POST', headers: headers(), body: JSON.stringify(body) } : { headers: headers() });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && player()) { forget(); changed(); }   // the account is gone: show Log in again
  if (!res.ok) throw Object.assign(new Error(data.error || 'The quiz server did not respond. Tell the stall host.'), { status: res.status });
  return data;
}

/* ---------- Accounts: log in or sign up from the top right; every game waits for the stall team's approval ---------- */
const authed = () => !!player()?.username;   // a phone that only registered a name and phone before accounts must sign up
const changed = () => dispatchEvent(new CustomEvent('animahou-auth'));
export function logOut() { forget(); changed(); }

/**
 * The login and sign-up window. Resolves with the player once logged in, or null if closed.
 * Sign up asks for a username, email and phone; log in takes the username or the email.
 */
export function openAuth(esc, tab = 'signup') {
  document.querySelector('.auth-back')?.remove();
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'auth-back';
    back.innerHTML = `<div class="auth-card panel" role="dialog" aria-modal="true" aria-labelledby="auth-h">
      <button class="hud-btn auth-close" type="button" aria-label="Close"><svg class="i"><use href="#i-close"/></svg></button>
      <h2 class="display" id="auth-h">Your account</h2>
      <nav class="mode-toggle" aria-label="Sign up or log in"><button type="button" data-tab="signup">Sign up</button><button type="button" data-tab="login">Log in</button></nav>
      <form class="auth-form" novalidate></form>
    </div>`;
    document.body.append(back);
    const form = back.querySelector('form');
    const close = (value) => { back.remove(); removeEventListener('keydown', onKey); resolve(value); };
    const onKey = (e) => { if (e.key === 'Escape') close(null); };
    addEventListener('keydown', onKey);
    back.querySelector('.auth-close').addEventListener('click', () => close(null));
    back.addEventListener('click', (e) => { if (e.target === back) close(null); });
    function draw(t) {
      back.querySelectorAll('[data-tab]').forEach((b) => b.toggleAttribute('aria-current', b.dataset.tab === t));
      form.innerHTML = t === 'signup' ? `
        <div class="field"><label for="au-user">Username</label><input id="au-user" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="20" placeholder="hana_07" required>
          <p class="hint">Shown on the leaderboard. 3 to 20 letters, numbers, dots or underscores.</p></div>
        <div class="field"><label for="au-email">Email</label><input id="au-email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" maxlength="120" placeholder="hana@example.com" required></div>
        <div class="field"><label for="au-phone">Phone number</label><input id="au-phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="16" placeholder="01712 345678" required>
          <p class="hint">Your email and number stay with the stall team, to reach you if you win.</p></div>
        <p class="hint err" id="au-err" hidden></p>
        <button class="btn" type="submit">Sign up</button>`
        : `
        <div class="field"><label for="au-who">Username or email</label><input id="au-who" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="120" placeholder="hana_07" required></div>
        <p class="hint err" id="au-err" hidden></p>
        <button class="btn" type="submit">Log in</button>`;
      form.dataset.tab = t;
      form.querySelector('input').focus();
    }
    back.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => draw(b.dataset.tab)));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = form.querySelector('#au-err'), btn = form.querySelector('button[type="submit"]'), v = (id) => form.querySelector(id)?.value || '';
      err.hidden = true; btn.disabled = true;
      try {
        const me = form.dataset.tab === 'signup'
          ? await api('/api/account/signup', { username: v('#au-user'), email: v('#au-email'), phone: v('#au-phone') })
          : await api('/api/account/login', { who: v('#au-who') });
        localStorage.setItem(KEY, JSON.stringify(me));
        changed();
        close(me);
      } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; }
    });
    draw(tab);
  });
}

/** The line at the top of a play card: "Playing as …" with Log out, or a button to log in. onChange runs after either. */
export function signup(host, esc, onChange) {
  const me = player();
  if (authed()) {
    host.innerHTML = `<p class="who-line">Playing as <b>${esc(me.username)}</b> <button type="button" class="link-btn" id="pl-switch">Not you?</button></p>`;
    host.querySelector('#pl-switch').addEventListener('click', () => { logOut(); signup(host, esc, onChange); onChange?.(); });
    return;
  }
  host.innerHTML = `<div class="login-ask"><p>Log in or sign up to play. Every game is paid at the stall desk.</p>
    <button type="button" class="btn btn-ghost" id="pl-login">Log in or sign up</button></div>`;
  host.querySelector('#pl-login').addEventListener('click', async () => { if (await openAuth(esc)) { signup(host, esc, onChange); onChange?.(); } });
}

/** The logged-in player, opening the login window first if needed. Throws (status 401) if it is closed. */
export async function ensurePlayer(host, esc = (x) => String(x)) {
  if (authed()) return player();
  const me = await openAuth(esc);
  const line = host?.querySelector?.('#signup');
  if (line) signup(line, esc);
  if (!me) throw Object.assign(new Error('Log in or sign up first.'), { status: 401, quiet: true });
  return me;
}

/* ---------- Paid play ---------- */
// The request this phone raised for a game is kept here, so pressing Start again (or after a reload) shows the same
// request, and an approval cannot be used from another phone that logged in to the same account.
const ticketKey = (event, mode) => `animahou-ticket:${event}:${mode}`;
export const doneTicket = (event, mode) => localStorage.removeItem(ticketKey(event, mode));

/**
 * Asks the stall team to approve one game and waits. Resolves with the ticket (request id) to send with the game's start;
 * rejects if the player cancels or the team declines. onTap runs inside the "Start now" tap (phones need a tap for sound).
 */
export async function approval(esc, { event, segment = 'anime', mode = 'solo', label, onTap }) {
  const key = ticketKey(event, mode);
  let r = await api('/api/requests', { event, segment, mode, ticket: localStorage.getItem(key) });
  localStorage.setItem(key, r.id);
  if (r.status === 'approved') return r.id;
  document.querySelector('.auth-back')?.remove();
  return new Promise((resolve, reject) => {
    const back = document.createElement('div');
    back.className = 'auth-back';
    back.innerHTML = `<div class="auth-card panel wait-card" role="dialog" aria-modal="true" aria-labelledby="wait-h" aria-live="polite">
      <span class="wait-dot" aria-hidden="true"></span>
      <h2 class="display" id="wait-h">Waiting for the stall team</h2>
      <p class="wait-game">${esc(label)}</p>
      <p class="sub" id="wait-text">Pay at the stall desk. The game opens here as soon as the team accepts it. Keep this page open.</p>
      <div class="wait-actions"><button class="btn btn-ghost" type="button" id="wait-cancel">Cancel</button><button class="btn" type="button" id="wait-go" hidden>Start now</button></div>
    </div>`;
    document.body.append(back);
    let timer = 0, over = false;
    const end = (fn) => { over = true; clearTimeout(timer); back.remove(); fn(); };
    const text = back.querySelector('#wait-text'), go = back.querySelector('#wait-go'), cancel = back.querySelector('#wait-cancel');
    go.addEventListener('click', () => { onTap?.(); end(() => resolve(r.id)); });
    cancel.addEventListener('click', async () => {
      if (r.status === 'pending') await api(`/api/requests/${r.id}/cancel`, {}).catch(() => {});
      localStorage.removeItem(key);
      end(() => reject(Object.assign(new Error('Cancelled.'), { quiet: true })));
    });
    function paint() {
      if (r.status === 'approved') {
        back.querySelector('#wait-h').textContent = 'Approved';
        text.textContent = 'You are good to go. Press Start now when you are ready.';
        back.querySelector('.wait-dot').classList.add('ok');
        go.hidden = false; cancel.textContent = 'Not now'; go.focus();
      } else if (r.status === 'rejected') {
        back.querySelector('#wait-h').textContent = 'Not approved';
        text.textContent = 'The stall team did not approve this game. Ask at the desk.';
        localStorage.removeItem(key); cancel.textContent = 'Close';
      } else if (r.status !== 'pending') {   // used or cancelled elsewhere: a fresh request is needed
        localStorage.removeItem(key);
        end(() => reject(new Error('That request is no longer open. Press Start to ask again.')));
      }
    }
    async function poll() {
      if (over) return;
      try { r = await api(`/api/requests/${r.id}`); paint(); } catch { /* keep waiting; the next poll tries again */ }
      if (!over && r.status === 'pending') timer = setTimeout(poll, 2500);
    }
    paint();
    timer = setTimeout(poll, 2500);
  });
}

/** Profile page (#/profile): account details, play requests and best scores, and Log out. */
export async function profile(app, esc) {
  const GAME = { trivia: 'Trivia', amq: 'Music quiz', meme: 'Link the Meme', shiritori: 'Shiritori', bingo: 'Bingo' };
  const STATUS = { pending: 'Waiting for the stall team', approved: 'Approved, ready to start', used: 'Played', rejected: 'Not approved', cancelled: 'Cancelled' };
  const game = (r) => `${GAME[r.event] || r.event}${['shiritori', 'amq', 'bingo'].includes(r.event) ? '' : `, ${r.segment === 'genshin' ? 'Genshin' : 'Anime'}`}${r.mode === 'pvp' ? ', room' : ''}`;
  if (!authed()) {
    app.innerHTML = `<section class="panel register screen profile"><h1 class="display">Your profile</h1><p class="sub">Log in or sign up to see your games and scores.</p>
      <div class="form-foot"><button class="btn" id="pf-login">Log in or sign up</button></div></section>`;
    app.querySelector('#pf-login').addEventListener('click', async () => { if (await openAuth(esc)) profile(app, esc); });
    return;
  }
  app.innerHTML = '<section class="panel register screen profile"><p class="sub">Loading your profile</p></section>';
  let me;
  try { me = await api('/api/account/me'); } catch (ex) { app.innerHTML = `<section class="panel register screen profile"><p class="verdict bad">${esc(ex.message)}</p></section>`; return; }
  app.innerHTML = `
    <section class="panel register screen profile">
      <p class="eyebrow-star">Your profile</p>
      <h1 class="display">${esc(me.username)}</h1>
      <dl class="pf-facts"><div><dt>Email</dt><dd>${esc(me.email)}</dd></div><div><dt>Phone</dt><dd>${esc(me.phone)}</dd></div></dl>
      <h2 class="display">Best scores</h2>
      ${me.best.length ? `<ul class="pf-list">${me.best.map((b) => `<li><span>${esc(game(b))}</span><b>${b.score}</b><small>${b.games} ${b.games === 1 ? 'game' : 'games'}</small></li>`).join('')}</ul>` : '<p class="sub">No finished games yet.</p>'}
      <h2 class="display">Your requests</h2>
      ${me.requests.length ? `<ul class="pf-list">${me.requests.map((r) => `<li><span>${esc(game(r))}</span><i class="st-${r.status}">${STATUS[r.status] || r.status}</i></li>`).join('')}</ul>` : '<p class="sub">Press Start on any game to ask the stall team to approve it.</p>'}
      <div class="form-foot pf-foot"><a class="btn btn-ghost" href="#/">All events</a><button class="btn" id="pf-out">Log out</button></div>
    </section>`;
  app.querySelector('#pf-out').addEventListener('click', () => { logOut(); location.hash = '#/'; });
}

/** A live leaderboard for one event, side and mode. Polls every 4 seconds while it is on the page. */
export function liveBoard(host, esc, { event, segment, mode = 'solo', title = 'Live leaderboard' }) {
  host.innerHTML = `<section class="panel board-card" aria-live="off">
      <div class="board-head"><h2 class="display">${esc(title)}</h2><span class="live-dot" aria-hidden="true"></span></div>
      <ol class="live-board"><li class="empty">Loading</li></ol>
    </section>`;
  const list = host.querySelector('.live-board');
  let alive = true, timer = 0, last = '';
  async function load() {
    if (!alive || !host.isConnected) return stop();
    try {
      const rows = await api(`/api/leaderboard?event=${encodeURIComponent(event)}&segment=${encodeURIComponent(segment)}&mode=${encodeURIComponent(mode)}`);
      const html = rows.length ? rows.map((r) => `<li class="${r.you ? 'you' : ''}"><span class="rank">${r.rank}</span><span class="nm">${esc(r.name)}${r.you ? ' <small>you</small>' : ''}</span><span class="sc">${r.score}</span></li>`).join('')
        : '<li class="empty">No scores yet. Be the first</li>';
      if (html !== last) { list.innerHTML = html; last = html; }
    } catch { /* keep the last list; the next poll tries again */ }
    timer = setTimeout(load, document.hidden ? 10000 : 4000);
  }
  function stop() { alive = false; clearTimeout(timer); }
  load();
  return stop;
}

/** The end of a game: confetti, thanks, the final score and the live leaderboard. */
export function thanks(app, esc, { event, segment, mode = 'solo', label, score, setCleanup, again }) {
  app.innerHTML = `
    <section class="thanks screen">
      <div class="thanks-card panel">
        <div class="confetti" aria-hidden="true"></div>
        <p class="eyebrow-star">${esc(label)}</p>
        <h1 class="display">Thanks for playing${player() ? `, ${esc(player().name)}` : ''}</h1>
        <p class="final"><span>Your score</span><b>${score}</b></p>
        <div class="form-foot thanks-actions"><a class="btn btn-ghost" href="#/">All events</a><button class="btn" id="again">Play again</button></div>
      </div>
      <div id="board"></div>
    </section>`;
  window.scrollTo(0, 0);
  let anim = null;
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    anim = lottie.loadAnimation({ container: app.querySelector('.confetti'), renderer: 'svg', loop: false, autoplay: true, animationData: confetti });
  }
  const stopBoard = liveBoard(app.querySelector('#board'), esc, { event, segment, mode });
  setCleanup(() => { stopBoard(); anim?.destroy(); });
  app.querySelector('#again').addEventListener('click', again);
}
