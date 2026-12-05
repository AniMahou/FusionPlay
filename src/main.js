import { mountScene, sceneThumb } from './scenes.js';
import { createAmq } from './amq.js';
import { createShiritori } from './shiritori.js';
import { createTrivia } from './trivia.js';
import { createMeme } from './meme.js';
import { createBingo } from './bingo.js';
import { liveBoard, openAuth, player, profile } from './players.js';

const app = document.getElementById('app');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const HOME_THEME = { scene: 'home', tint: ['#14284A', '#D3BC8E'], bg: '/media/home/bg.jpg', video: '/media/home/bg.mp4', bgm: '/media/home/bgm.mp3', name: 'AniMahou' };

let events = [];
let cleanup = () => {};

// Each event has an Anime and a Genshin side; these are the wallpapers behind them.
const ART = {
  bingo: { anime: 'scene', genshin: 'mondstadt', icon: 'gem' },
  amq: { anime: 'opening', genshin: 'liyue', icon: 'note' },
  meme: { anime: 'lore', genshin: 'fontaine', icon: 'scroll' },
  shiritori: { anime: 'shiritori', genshin: 'inazuma', icon: 'wish' },
  trivia: { anime: 'voice-character', genshin: 'sumeru', icon: 'compass' },
};
const SEGMENTS = { anime: 'Anime', genshin: 'Genshin' };
// Only Trivia and Link the Meme have a Genshin side; Bingo, the music quiz and Shiritori are Anime only.
const WITH_GENSHIN = new Set(['trivia', 'meme']);
const segmentsFor = (ev) => (WITH_GENSHIN.has(ev.kind) ? SEGMENTS : { anime: 'Anime' });
function themed(ev, wanted = 'anime') {
  const segment = wanted === 'mixed' ? 'genshin' : wanted;
  const art = ART[ev.kind] || ART.trivia, file = art[segment], base = `/media/${segment === 'anime' ? 'anime' : 'hoyoverse'}/${file}`;
  const scene = segment === 'anime' ? ev.theme.scene : file === 'sumeru' ? 'sumeru' : file;
  return { ...ev, theme: { ...ev.theme, scene, bg: `${base}.jpg`, video: `${base}.mp4` } };
}

/* ---------- API ---------- */
async function api(url, body) {
  const res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'The quiz server did not respond. Tell the stall host.');
  return data;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (id) => `<svg class="i"><use href="#i-${id}"/></svg>`;

/* ---------- Background: tint fallback, optional image / looping video ---------- */
const bgImg = document.getElementById('bg-img'), bgVideo = document.getElementById('bg-video');
let bgToken = 0;
const sceneHost = document.getElementById('scene-host');
let sceneKey = null, unmountScene = () => {};
function setTheme({ scene, tint, bg, video }) {
  if (scene !== sceneKey) { unmountScene(); unmountScene = mountScene(sceneHost, scene); sceneKey = scene; }
  const root = document.documentElement.style;
  root.setProperty('--t1', tint[0]); root.setProperty('--t2', tint[1]);
  const token = ++bgToken;
  bgImg.classList.remove('on');
  document.body.classList.remove('wallpaper');
  const showing = () => { if (token === bgToken) document.body.classList.add('wallpaper'); };
  if (bg) { const im = new Image(); im.onload = () => { if (token !== bgToken) return; bgImg.style.backgroundImage = `url("${bg}")`; bgImg.classList.add('on'); showing(); }; im.src = bg; }
  bgVideo.classList.remove('on'); bgVideo.pause();
  if (video && !reduce.matches) {
    bgVideo.oncanplay = () => { if (token !== bgToken) return; bgVideo.classList.add('on'); showing(); bgVideo.play().catch(() => {}); };
    bgVideo.onerror = () => bgVideo.classList.remove('on');
    if (!bgVideo.src.endsWith(video)) { bgVideo.src = video; bgVideo.load(); } else if (bgVideo.readyState >= 3) bgVideo.oncanplay();
  }
}
const preload = (src, cb) => { const im = new Image(); im.onload = () => cb(src); im.src = src; };

/* ---------- Music: silent everywhere except a Shiritori game in progress (see shiritori.js) ---------- */
const audio = document.getElementById('bgm'), nowPlaying = document.getElementById('now-playing'), musicBtn = document.getElementById('btn-music');
let musicOn = true, trackLabel = '', fallback = null;
// `alt` is tried when `src` is missing (an event without its own track uses its section's music).
function setMusic(src, label, alt = null) {
  trackLabel = label; fallback = alt;
  if (audio.getAttribute('src') === src) { if (musicOn) audio.play().catch(() => {}); return; }
  nowPlaying.hidden = true;
  audio.setAttribute('src', src);
  if (musicOn) audio.play().catch(() => {});
}
audio.addEventListener('playing', () => { nowPlaying.textContent = `♪ ${trackLabel}`; nowPlaying.hidden = false; });
audio.addEventListener('error', () => {
  nowPlaying.hidden = true;
  if (fallback) { const f = fallback; fallback = null; trackLabel = f.label; audio.setAttribute('src', f.src); if (musicOn) audio.play().catch(() => {}); }
});
function stopMusic() {
  if (!audio.getAttribute('src')) return; // already silent; rooms call this on every refresh
  fallback = null; audio.pause(); audio.removeAttribute('src'); audio.load(); nowPlaying.hidden = true;
}
musicBtn.addEventListener('click', () => {
  musicOn = !musicOn;
  musicBtn.setAttribute('aria-pressed', musicOn); musicBtn.setAttribute('aria-label', musicOn ? 'Turn music off' : 'Turn music on');
  musicBtn.innerHTML = icon(musicOn ? 'note' : 'mute');
  if (musicOn && audio.getAttribute('src')) audio.play().catch(() => {}); else { audio.pause(); nowPlaying.hidden = true; }
});


/* ---------- HUD: clock, fullscreen, leaderboard ---------- */
const clock = document.getElementById('clock');
const tick = () => { clock.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };
tick(); setInterval(tick, 15000);
document.getElementById('btn-full').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {});
});
const overlay = document.getElementById('overlay');
// Top right: "Log in" opens the login and sign-up window; once logged in it shows the username and opens the profile.
const accountBtn = document.getElementById('btn-account');
function paintAccount() {
  const me = player();
  accountBtn.textContent = me?.username || 'Log in';
  accountBtn.classList.toggle('in', !!me?.username);
  accountBtn.setAttribute('aria-label', me?.username ? `Your profile, ${me.username}` : 'Log in or sign up');
}
accountBtn.addEventListener('click', () => { if (player()?.username) location.hash = '#/profile'; else openAuth(esc); });
addEventListener('animahou-auth', () => { paintAccount(); if (location.hash === '#/profile') route(); });
addEventListener('storage', (e) => { if (e.key === 'animahou-player') paintAccount(); });
paintAccount();
document.getElementById('btn-board').addEventListener('click', openBoard);
// The live leaderboards, one per game and side. Names and scores only.
const BOARDS = [
  ['Trivia, Anime', { event: 'trivia', segment: 'anime' }], ['Trivia, Genshin', { event: 'trivia', segment: 'genshin' }],
  ['Music quiz, solo', { event: 'amq', segment: 'anime' }], ['Music quiz, PvP', { event: 'amq', segment: 'anime', mode: 'pvp' }],
  ['Memes, Anime', { event: 'meme', segment: 'anime' }], ['Memes, Genshin', { event: 'meme', segment: 'genshin' }],
];
function openBoard() {
  overlay.innerHTML = `<div class="panel board" role="dialog" aria-modal="true" aria-label="Leaderboards">
    <button class="hud-btn close" aria-label="Close">${icon('close')}</button>
    <nav class="board-tabs" aria-label="Leaderboard">${BOARDS.map(([label], k) => `<button type="button" data-k="${k}"${k ? '' : ' aria-current="true"'}>${label}</button>`).join('')}</nav>
    <div id="hud-board"></div>
  </div>`;
  overlay.hidden = false;
  let stopBoard = () => {};
  const show = (k) => {
    stopBoard();
    overlay.querySelectorAll('.board-tabs button').forEach((b) => b.toggleAttribute('aria-current', +b.dataset.k === k));
    stopBoard = liveBoard(overlay.querySelector('#hud-board'), esc, { ...BOARDS[k][1], title: BOARDS[k][0] });
  };
  overlay.querySelectorAll('.board-tabs button').forEach((b) => b.addEventListener('click', () => show(+b.dataset.k)));
  show(0);
  const close = () => { stopBoard(); overlay.hidden = true; removeEventListener('keydown', esc_); };
  const esc_ = (e) => { if (e.key === 'Escape') close(); };
  overlay.querySelector('.close').addEventListener('click', close);
  overlay.onclick = (e) => { if (e.target === overlay) close(); };
  addEventListener('keydown', esc_);
  overlay.querySelector('.close').focus();
}

/* ---------- Router ---------- */
async function load() {
  ({ events } = await api('/api/catalog'));
}
async function route() {
  // Refresh the catalog on browsing screens so admin changes show up for the next player.
  await load().catch(() => {});
  cleanup(); cleanup = () => {};
  overlay.hidden = true;
  const [, page, id, extra] = location.hash.slice(1).split('/');
  const views = { event: () => eventPage(id, extra), shiritori: () => shiritoriBoard(id), profile: () => { setTheme(HOME_THEME); stopMusic(); profile(app, esc); } };
  document.body.dataset.screen = views[page] ? page : 'home';
  (views[page] || home)();
  window.scrollTo(0, 0);
  if (views[page]) app.focus({ preventScroll: true });
}

/* ---------- 1. Home: the stall's events ---------- */
let introShown = false;   // the entrance plays when the site opens, not every time someone comes back home

function home() {
  const introNow = !introShown && !reduce.matches;
  setTheme(HOME_THEME);
  stopMusic();
  app.innerHTML = `
    <section class="home screen${introNow ? ' intro' : ''}">
      <div class="home-title">
        <p class="kicker pop" style="--d:0s">Fusion Play 2.0 · AniMahou stall</p>
        <h1 class="display pop" style="--d:.05s">Play, guess<br>and win</h1>
        <p class="pop" style="--d:.1s">Five quick games for anime and Genshin fans. Pay at the stall desk, then play on your phone.</p>
      </div>
      <img class="mascot m-left" src="/media/home/mascot-anime.webp" alt="" aria-hidden="true">
      <img class="mascot m-right" src="/media/home/mascot-genshin.webp" alt="" aria-hidden="true">
      <div class="events five">
        ${events.map((e, i) => { const t = themed(e).theme; return `
          <button class="event" data-id="${e.id}" style="--e1:${t.tint[0]};--e2:${t.tint[1]};--d:${80 + i * 40}ms">
            <span class="art" data-bg="${esc(t.bg)}">${sceneThumb(t.scene)}</span>
            <video class="preview" muted loop playsinline preload="none" data-src="${esc(t.video)}"></video>
            <svg class="seal"><use href="#i-${(ART[e.kind] || ART.trivia).icon}"/></svg>
            <h2>${esc(e.name)}</h2>
            <p>${esc(e.blurb)}</p>
          </button>`; }).join('')}
      </div>
      <div class="home-foot"><span class="tap-hint">Tap an event to enter</span><span class="ver">Stall 14, Hall B &nbsp; Ver. 1.1 ${/^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname) ? '&nbsp; <a class="admin-link" href="/admin.html">Admin</a>' : ''}</span></div>
    </section>`;
  if (introNow) {
    // The cards follow the headline with a small stagger.
    app.querySelectorAll('.event, .home-foot').forEach((el, k) => { el.classList.add('pop'); el.style.setProperty('--d', `${0.15 + k * 0.04}s`); });
    introShown = true;
  }
  app.querySelectorAll('.art').forEach((a) => preload(a.dataset.bg, (src) => { a.style.backgroundImage = `linear-gradient(transparent, transparent), url("${src}")`; a.classList.add('has-img'); }));
  app.querySelectorAll('.event').forEach((b) => b.addEventListener('click', () => { location.hash = `#/event/${b.dataset.id}`; }));
  // A muted preview of the event's wallpaper plays while the card is hovered or focused.
  if (!reduce.matches) app.querySelectorAll('.event').forEach((card) => {
    const v = card.querySelector('.preview');
    const start = () => { if (!card.querySelector('.art.has-img')) return; if (!v.src) v.src = v.dataset.src; v.play().then(() => v.classList.add('on')).catch(() => {}); };
    const end = () => { v.classList.remove('on'); v.pause(); };
    card.addEventListener('pointerenter', start); card.addEventListener('focus', start);
    card.addEventListener('pointerleave', end); card.addEventListener('blur', end);
  });
}

/* ---------- 2. One page per event, with the Anime / Genshin switch ---------- */
const toggle = (id, segment, options = SEGMENTS) => `<nav class="seg-toggle" aria-label="Section">${Object.entries(options).map(([k, label]) => `<a href="#/event/${id}/${k}"${k === segment ? ' aria-current="true"' : ''}>${label}</a>`).join('')}</nav>`;

function eventPage(id, wanted) {
  const found = events.find((e) => e.id === id);
  if (!found) return missing();
  const sides = segmentsFor(found), segment = sides[wanted] ? wanted : 'anime', ev = themed(found, segment);
  if (ev.kind === 'shiritori') return shiritori.setup(ev);
  setTheme(ev.theme);
  stopMusic();
  app.innerHTML = `
    <a class="btn btn-ghost btn-sm screen" href="#/">All events</a>
    ${Object.keys(sides).length > 1 ? toggle(id, segment, sides) : ''}
    <section class="event-page screen">
      <div class="event-intro">
        <span class="eyebrow-star">${icon((ART[ev.kind] || ART.trivia).icon)} ${sides[segment]}</span>
        <h1 class="display">${esc(ev.name)}</h1>
        <p>${esc(ev.blurb)}</p>
      </div>
      <div class="play-col"><div class="panel register" id="play"></div></div>
      <div class="board-col" id="board"></div>
    </section>`;
  const play = app.querySelector('#play'), board = app.querySelector('#board');
  if (ev.kind === 'amq') return amq.intro(play, segment, board);
  if (ev.kind === 'trivia') return trivia.intro(play, segment, board);
  if (ev.kind === 'meme') return meme.intro(play, segment, board);
  if (ev.kind === 'bingo') return bingo.intro(play, board);
  play.innerHTML = `<h2 class="display gold-text">Coming soon</h2><p class="sub">The ${SEGMENTS[segment]} side of ${esc(ev.name)} is being built.</p>`;
}

/* ---------- Anime Music Quiz (see amq.js) and Anime Shiritori (see shiritori.js) ---------- */
const amq = createAmq({ app, esc, icon, stopMusic, setCleanup: (fn) => { cleanup = fn; } });
const bingo = createBingo({ app, esc, stopMusic, setCleanup: (fn) => { cleanup = fn; } });
const trivia = createTrivia({ app, esc, icon, stopMusic, setCleanup: (fn) => { cleanup = fn; } });
const meme = createMeme({ app, esc, stopMusic, setCleanup: (fn) => { cleanup = fn; } });
const shiritori = createShiritori({
  app, esc, icon, setTheme, setMusic, stopMusic, reduce,
  setCleanup: (fn) => { cleanup = fn; },
});
function shiritoriBoard(eventId) {
  const found = events.find((e) => e.id === eventId), ev = found && themed(found);
  const code = location.hash.split('/')[3];
  if (!ev || !code) return missing();
  shiritori.room(ev, code);
}

function missing() {
  setTheme(HOME_THEME);
  app.innerHTML = `<section class="panel result screen"><h1 class="display gold-text">This page could not be found</h1>
    <p class="muted">The link may be out of date.</p><a class="btn" href="#/">Back to the start</a></section>`;
}

addEventListener('hashchange', route);
load().then(route);
