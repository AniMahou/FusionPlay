import lottie from 'lottie-web/build/player/lottie_light';
import { mountScene, sceneThumb } from './scenes.js';
import { createAmq } from './amq.js';
import { createShiritori } from './shiritori.js';
import { createTrivia } from './trivia.js';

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
// Trivia can also mix both sides in one game.
const segmentsFor = (ev) => (ev.kind === 'trivia' ? { ...SEGMENTS, mixed: 'Mixed' } : SEGMENTS);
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
document.getElementById('btn-board').addEventListener('click', openBoard);
async function openBoard() {
  const top = await api('/api/leaderboard?today=1').catch(() => []);
  overlay.innerHTML = `<div class="panel board" role="dialog" aria-modal="true" aria-labelledby="board-h">
    <button class="hud-btn close" aria-label="Close">${icon('close')}</button>
    <h2 class="display gold-text" id="board-h">Today's leaderboard</h2>
    ${top.length ? `<ol>${top.map((p, i) => `<li><span class="rank">${i + 1}</span><span>${esc(p.name)}<small>${esc(p.eventName)}</small></span><b>${p.score}</b></li>`).join('')}</ol>`
      : '<p class="empty">No scores yet today. The first player sets the bar.</p>'}
  </div>`;
  overlay.hidden = false;
  const close = () => { overlay.hidden = true; removeEventListener('keydown', esc_); };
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
  const views = { event: () => eventPage(id, extra), shiritori: () => shiritoriBoard(id) };
  document.body.dataset.screen = views[page] ? page : 'home';
  (views[page] || home)();
  window.scrollTo(0, 0);
  if (views[page]) app.focus({ preventScroll: true });
}

/* ---------- 1. Home: the stall's events ---------- */
function home() {
  setTheme(HOME_THEME);
  stopMusic();
  const title = 'AniMahou'.split('').map((c, i) => `<span class="letter gold-text" style="--i:${i}">${c}</span>`).join('');
  app.innerHTML = `
    <section class="home screen">
      <div class="emblem-wrap"><div class="emblem" id="emblem" role="img" aria-label="AniMahou emblem. Click it."></div></div>
      <div class="home-title">
        <h1 class="display" aria-label="AniMahou">${title}</h1>
        <p>Choose your trial</p>
      </div>
      <div class="events five">
        ${events.map((e, i) => { const t = themed(e).theme; return `
          <button class="event" data-id="${e.id}" style="--e1:${t.tint[0]};--e2:${t.tint[1]};--d:${600 + i * 90}ms">
            <span class="art" data-bg="${esc(t.bg)}">${sceneThumb(t.scene)}</span>
            <video class="preview" muted loop playsinline preload="none" data-src="${esc(t.video)}"></video>
            <svg class="seal"><use href="#i-${(ART[e.kind] || ART.trivia).icon}"/></svg>
            <h2>${esc(e.name)}</h2>
            <p>${esc(e.blurb)}</p>
          </button>`; }).join('')}
      </div>
      <div class="home-foot"><span class="tap-hint">Tap an event to enter</span><span class="ver">Stall 14, Hall B &nbsp; Ver. 1.1 ${/^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname) ? '&nbsp; <a class="admin-link" href="/admin.html">Admin</a>' : ''}</span></div>
    </section>`;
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
  mountEmblem(app.querySelector('#emblem'));
}

function mountEmblem(el) {
  let anim;
  fetch('/lottie/emblem.json').then((r) => r.json()).then((data) => {
    anim = lottie.loadAnimation({ container: el, renderer: 'svg', loop: true, autoplay: !reduce.matches, animationData: data });
    if (reduce.matches) anim.goToAndStop(60, true);
  });
  // Interactive: tilts toward the pointer, spins up on hover, bursts on click.
  let speed = 1, target = 1, raf = 0;
  const loop = () => { speed += (target - speed) * .06; anim?.setSpeed(speed); target += (1 - target) * .02; raf = requestAnimationFrame(loop); };
  const onMove = (e) => {
    const r = el.getBoundingClientRect(), dx = (e.clientX - (r.left + r.width / 2)) / innerWidth, dy = (e.clientY - (r.top + r.height / 2)) / innerHeight;
    el.style.transform = `rotateY(${dx * 30}deg) rotateX(${-dy * 30}deg)`;
  };
  if (!reduce.matches) {
    raf = requestAnimationFrame(loop);
    addEventListener('pointermove', onMove);
    el.addEventListener('pointerenter', () => { target = 2.2; });
    el.addEventListener('click', () => { target = 6; el.animate([{ scale: 1 }, { scale: 1.12 }, { scale: 1 }], { duration: 500, easing: 'cubic-bezier(.2,.7,.2,1)' }); });
  }
  cleanup = () => { cancelAnimationFrame(raf); removeEventListener('pointermove', onMove); anim?.destroy(); };
}

/* ---------- 2. One page per event, with the Anime / Genshin switch ---------- */
const toggle = (id, segment, options = SEGMENTS) => `<nav class="seg-toggle" aria-label="Section">${Object.entries(options).map(([k, label]) => `<a href="#/event/${id}/${k}"${k === segment ? ' aria-current="true"' : ''}>${label}</a>`).join('')}</nav>`;

function eventPage(id, wanted) {
  const found = events.find((e) => e.id === id);
  if (!found) return missing();
  const sides = segmentsFor(found), segment = sides[wanted] ? wanted : 'anime', ev = themed(found, segment);
  if (ev.kind === 'shiritori' && segment === 'anime') {
    shiritori.setup(ev);
    app.querySelector('.shiri-setup').insertAdjacentHTML('beforebegin', toggle(id, segment));
    return;
  }
  setTheme(ev.theme);
  stopMusic();
  app.innerHTML = `
    <a class="btn btn-ghost btn-sm screen" href="#/"><span class="badge">${icon('back')}</span>All events</a>
    ${toggle(id, segment, sides)}
    <section class="event-page screen">
      <div class="event-intro">
        <span class="eyebrow-star">${icon((ART[ev.kind] || ART.trivia).icon)} ${sides[segment]}</span>
        <h1 class="display">${esc(ev.name)}</h1>
        <p>${esc(ev.blurb)}</p>
      </div>
      <div class="panel register" id="play"></div>
    </section>`;
  const play = app.querySelector('#play');
  if (ev.kind === 'amq') return amq.intro(play, segment);
  if (ev.kind === 'trivia') return trivia.intro(play, segment);
  play.innerHTML = `<h2 class="display gold-text">Coming soon</h2><p class="sub">The ${SEGMENTS[segment]} side of ${esc(ev.name)} is being built.</p>`;
}

/* ---------- Anime Music Quiz (see amq.js) and Anime Shiritori (see shiritori.js) ---------- */
const amq = createAmq({ app, esc, icon, stopMusic, setCleanup: (fn) => { cleanup = fn; } });
const trivia = createTrivia({ app, esc, icon, stopMusic, setCleanup: (fn) => { cleanup = fn; } });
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
    <p class="muted">The link may be out of date.</p><a class="btn" href="#/"><span class="badge">${icon('back')}</span>Back to the start</a></section>`;
}

addEventListener('hashchange', route);
load().then(route);
