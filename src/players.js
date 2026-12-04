// Registration, the live leaderboard and the thank-you screen, shared by the Trivia Quiz and the music quiz.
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
  if (res.status === 401) forget();
  if (!res.ok) throw Object.assign(new Error(data.error || 'The quiz server did not respond. Tell the stall host.'), { status: res.status });
  return data;
}

/**
 * The sign-up block at the top of a play card: a name and phone form, or "Playing as …" once registered.
 * onChange runs after registering or switching player.
 */
export function signup(host, esc, onChange) {
  const me = player();
  if (me) {
    host.innerHTML = `<p class="who-line">Playing as <b>${esc(me.name)}</b> <button type="button" class="link-btn" id="pl-switch">Not you?</button></p>`;
    host.querySelector('#pl-switch').addEventListener('click', () => { forget(); signup(host, esc, onChange); onChange?.(); });
    return;
  }
  host.innerHTML = `
    <form class="signup" id="pl-form" novalidate>
      <div class="field"><label for="pl-name">Your name</label><input id="pl-name" autocomplete="name" maxlength="24" placeholder="Hana" required></div>
      <div class="field"><label for="pl-phone">Phone number</label><input id="pl-phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="16" placeholder="01712 345678" required></div>
      <p class="hint">Your name shows on the leaderboard. Your number stays with the stall team, to reach you if you win.</p>
      <p class="hint err" id="pl-error" hidden></p>
    </form>`;
}

/** Registers from the sign-up form if it is showing. Throws with a readable message on a bad form. */
export async function ensurePlayer(host) {
  if (player()) return player();
  const name = host.querySelector('#pl-name')?.value || '', phone = host.querySelector('#pl-phone')?.value || '';
  const err = host.querySelector('#pl-error');
  try {
    const me = await api('/api/players', { name, phone });
    localStorage.setItem(KEY, JSON.stringify(me));
    return me;
  } catch (e) { if (err) { err.textContent = e.message; err.hidden = false; } throw e; }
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
