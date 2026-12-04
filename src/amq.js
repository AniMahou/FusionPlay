// Anime Music Quiz: each song plays for 15 seconds and the guess must come in that time.
// Solo: 20 songs, +10 right, −5 wrong, 0 for a skip. Room (PvP): a host opens a room, others join with its code;
// right answers score +10, +8, then +6 in the order they arrive, wrong −5. Nobody is told during the game whether an
// answer was right; scores show at the end. The server keeps the clock and the answers.
import { api, ensurePlayer, liveBoard, signup, thanks } from './players.js';

// Lowercase, no accents or punctuation, so "rezero" and "Re:ZERO" meet.
const plain = (s) => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
// A silent sound played on a tap, so the phone allows the songs to start later without another tap.
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
const SIDE = { anime: 'Anime', genshin: 'Genshin' };

export function createAmq({ app, esc, icon, stopMusic, setCleanup }) {
  const call = (url, body) => api(`/api/amq${url}`, body);
  const audio = new Audio();
  const unlock = () => { audio.src = SILENCE; audio.play().catch(() => {}); };

  /** The answer list: titles that start with what was typed come first, then word starts, then anywhere. */
  async function answerIndex(segment) {
    const options = segment === 'anime' ? await fetch('/data/anime.json').then((r) => r.json()) : await call(`/options?segment=${segment}`);
    const index = options.map(([id, title, alt]) => ({ id, title, keys: [title, ...alt].map(plain) }));
    return (text) => {
      const q = plain(text), tight = q.replace(/ /g, '');
      if (!q) return [];
      const found = [[], [], []];
      for (const o of index) {
        let rank = 3;
        for (const k of o.keys) {
          const r = k.startsWith(q) ? 0 : ` ${k}`.includes(` ${q}`) ? 1 : k.includes(q) || (tight.length > 3 && k.replace(/ /g, '').includes(tight)) ? 2 : 3;
          if (r < rank) rank = r;
        }
        if (rank < 3) found[rank].push(o);
        if (found[0].length >= 30) break;
      }
      return found.flat().slice(0, 30);
    };
  }

  /** The playing card: clock, answer box with its dropdown, Answer and Skip. onSend(id or null) sends the answer. */
  function card({ title, n, total, segment, search, onSend }) {
    let chosen = null, shown = [], at = 0;
    app.innerHTML = `
      <section class="panel quiz amq screen">
        <div class="quiz-top"><span class="who">${esc(title)}</span><span class="count">${n + 1} / ${total}</span></div>
        <div class="amq-clock" role="timer" aria-live="off"><span id="phase">Loading the song</span><b id="left">–</b></div>
        <div class="timer-track"><div class="timer-fill" id="fill"></div></div>
        <div class="amq-eq" id="eq" aria-hidden="true">${'<i></i>'.repeat(24)}</div>
        <form class="amq-answer" autocomplete="off">
          <div class="combo">
            <input id="guess" role="combobox" aria-expanded="false" aria-controls="list" aria-autocomplete="list" placeholder="Type the ${segment === 'anime' ? 'anime' : 'answer'} name" autocomplete="off" spellcheck="false" disabled>
            <ul id="list" role="listbox" hidden></ul>
          </div>
          <button class="btn" type="submit" id="send" disabled>Answer</button>
        </form>
        <div class="quiz-foot"><p class="verdict" aria-live="polite"></p><span id="next-slot"><button class="btn btn-ghost btn-sm" type="button" id="skip" disabled>Skip</button></span></div>
        <div id="room-strip"></div>
      </section>`;
    window.scrollTo(0, 0);
    const $ = (s) => app.querySelector(s), input = $('#guess'), list = $('#list'), send = $('#send');
    const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); };
    const paint = () => {
      list.innerHTML = shown.map((o, k) => `<li role="option" id="o${k}" data-k="${k}" aria-selected="${k === at}">${esc(o.title)}</li>`).join('') || '<li class="none">No anime matches</li>';
      list.hidden = false; input.setAttribute('aria-expanded', 'true');
      input.setAttribute('aria-activedescendant', shown.length ? `o${at}` : '');
      list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    };
    const pick = (k) => { if (!shown[k]) return; chosen = shown[k]; input.value = chosen.title; send.disabled = false; close(); };
    input.addEventListener('input', () => { chosen = null; send.disabled = true; shown = search(input.value); at = 0; if (input.value.trim()) paint(); else close(); });
    input.addEventListener('keydown', (e) => {
      if (list.hidden) return;                       // Enter now submits the chosen title
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (shown.length) { at = (at + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length; paint(); } }
      else if (e.key === 'Enter') { e.preventDefault(); pick(at); }
      else if (e.key === 'Escape') close();
    });
    list.addEventListener('pointerdown', (e) => { const li = e.target.closest('[data-k]'); if (li) { e.preventDefault(); pick(+li.dataset.k); } });
    $('form').addEventListener('submit', (e) => { e.preventDefault(); if (chosen) onSend(chosen.id, 'answer'); });
    $('#skip').addEventListener('click', () => onSend(null, 'skip'));
    return {
      $, chosen: () => chosen,
      open() { input.disabled = false; $('#skip').disabled = false; input.focus(); $('#eq').classList.add('on'); },
      lock() { close(); input.disabled = send.disabled = $('#skip').disabled = true; $('#eq').classList.remove('on'); },
      unlock() { input.disabled = false; send.disabled = !chosen; $('#skip').disabled = false; },
      clock(left, span, text) { $('#phase').textContent = text; $('#left').textContent = left === null ? '' : Math.ceil(left); $('#fill').style.transform = `scaleX(${left === null ? 0 : left / span})`; },
      say(text, bad) { const v = $('.verdict'); v.className = `verdict${bad ? ' bad' : ''}`; v.textContent = text; },
    };
  }

  /* ---------- Event page: Solo or Room, sign-up, rules and the live leaderboard ---------- */
  async function intro(host, segment, boardHost, mode = 'solo') {
    let info;
    try { info = await call('/info'); } catch (e) { host.innerHTML = `<p class="hint err">${esc(e.message)}</p>`; return; }
    const { rules, pvp, tracks } = info, count = tracks[segment];
    const solo = mode === 'solo';
    host.innerHTML = `
      <nav class="mode-toggle" aria-label="How to play">
        <button type="button" data-mode="solo"${solo ? ' aria-current="true"' : ''}>Solo</button>
        <button type="button" data-mode="pvp"${solo ? '' : ' aria-current="true"'}>Room with friends</button>
      </nav>
      <h2 class="display">How it works</h2>
      <ul class="facts amq-rules">
        <li>${count ? `${Math.min(solo ? rules.rounds : pvp.rounds, count)} songs, ${rules.listen} seconds each` : 'No songs added yet'}. Name the anime before the song stops</li>
        ${solo ? `<li><span class="pts-row"><b>+${rules.right}</b> right <b>${rules.wrong}</b> wrong <b>0</b> skipped</span></li>`
          : `<li>Right answers score by who answers first</li><li><span class="pts-row"><b>+${pvp.points[0]}</b> first <b>+${pvp.points[1]}</b> second <b>+${pvp.points[2]}</b> after</span></li><li><span class="pts-row"><b>${pvp.wrong}</b> wrong <b>0</b> skipped</span></li>`}
      </ul>
      <div id="signup"></div>
      <p class="hint err" id="amq-error" hidden></p>
      ${solo ? `<div class="form-foot"><button class="btn" id="amq-go" ${count ? '' : 'disabled'}>${count ? 'Start' : 'Songs coming soon'}</button></div>`
        : `<div class="room-actions">
            <button class="btn" id="room-new" ${count ? '' : 'disabled'}>Open a room</button>
            <form class="join-row" id="room-join" novalidate><input class="code-input" id="room-code" maxlength="5" placeholder="Code" aria-label="Room code" autocapitalize="characters"><button class="btn btn-ghost" type="submit">Join</button></form>
          </div>`}`;
    signup(host.querySelector('#signup'), esc);
    if (boardHost) setCleanup(liveBoard(boardHost, esc, { event: 'amq', segment, mode, title: solo ? 'Live leaderboard' : 'Room games leaderboard' }));
    host.querySelectorAll('.mode-toggle button').forEach((b) => b.addEventListener('click', () => { if (b.dataset.mode !== mode) intro(host, segment, boardHost, b.dataset.mode); }));
    const err = host.querySelector('#amq-error');
    const go = async (btn, fn) => {
      btn.disabled = true; err.hidden = true; unlock();
      try { await ensurePlayer(host); } catch { btn.disabled = false; return; }
      try { await fn(); } catch (ex) {
        btn.disabled = false; err.textContent = ex.message; err.hidden = false;
        if (ex.status === 401) signup(host.querySelector('#signup'), esc);
      }
    };
    if (solo) host.querySelector('#amq-go').addEventListener('click', (e) => go(e.currentTarget, () => playSolo(segment, rules)));
    else {
      host.querySelector('#room-new').addEventListener('click', (e) => go(e.currentTarget, async () => room(await call('/rooms', { segment }))));
      host.querySelector('#room-join').addEventListener('submit', (e) => {
        e.preventDefault();
        const code = host.querySelector('#room-code').value.trim().toUpperCase();
        if (!/^[A-Z]{5}$/.test(code)) { err.textContent = 'Enter the 5-letter room code.'; err.hidden = false; return; }
        go(e.submitter || host.querySelector('#room-join button'), async () => room(await call(`/rooms/${code}/join`, {})));
      });
    }
  }

  /* ---------- Solo ---------- */
  async function playSolo(segment, rules) {
    const [search, game] = await Promise.all([answerIndex(segment), call('/games', { segment })]);
    let timer = null, alive = true;
    const stop = () => { alive = false; clearInterval(timer); audio.pause(); audio.removeAttribute('src'); };
    setCleanup(stop);
    stopMusic();
    document.body.dataset.screen = 'quiz';

    function round(n) {
      let sent = false, started = false;
      const ui = card({ title: `Music quiz, ${SIDE[segment]}`, n, total: game.total, segment, search, onSend: (id, why) => answer(id, why) });

      async function answer(id, why) {
        if (sent || !started) return;
        sent = true; clearInterval(timer); audio.pause(); ui.lock();
        let r;
        try { r = await call(`/games/${game.id}/answer`, { n, answerId: id, timeUp: why === 'time' }); }
        catch (ex) {
          if (ex.status === 409) r = { done: n + 1 >= game.total };
          else { sent = false; ui.unlock(); ui.say(`${ex.message} Try again.`, true); return; }
        }
        if (!alive) return;
        ui.clock(null, 1, 'Song over');
        ui.say(why === 'time' ? (id === null ? 'Time up' : 'Time up, your pick was saved') : id === null ? 'Skipped' : 'Answer saved');
        const finish = () => { stop(); thanks(app, esc, { event: 'amq', segment, label: `Music quiz, ${SIDE[segment]}`, score: r.score ?? 0, setCleanup, again: () => dispatchEvent(new HashChangeEvent('hashchange')) }); };
        ui.$('#next-slot').innerHTML = `<button class="btn btn-sm" id="next">${r.done ? 'Finish' : 'Next song'}</button>`;
        ui.$('#next').addEventListener('click', () => (r.done ? finish() : round(n + 1)));
        ui.$('#next').focus();
      }
      const broken = (msg) => {
        ui.say(msg, true);
        ui.$('#next-slot').innerHTML = `<button class="btn btn-sm" id="retry">Try again</button>`;
        ui.$('#retry').addEventListener('click', () => round(n));
      };
      async function begin() {
        let clock;
        try { await audio.play(); clock = await call(`/games/${game.id}/start`, { n }); }
        catch (ex) { audio.pause(); return broken(ex.message || 'The browser blocked the sound.'); }
        if (!alive) return;
        started = true;
        const t0 = performance.now() - clock.elapsed * 1000;
        ui.open();
        const tick = () => {
          const left = Math.max(0, rules.listen - (performance.now() - t0) / 1000);
          ui.clock(left, rules.listen, 'Name the anime before the song stops');
          // Time up: whatever is picked still counts, otherwise it is no answer.
          if (left <= 0) answer(ui.chosen() ? ui.chosen().id : null, 'time');
        };
        clearInterval(timer); timer = setInterval(tick, 100); tick();
      }
      audio.onerror = () => broken('This song could not be played. Tell the stall host.');
      audio.oncanplay = null;
      audio.src = `/api/amq/games/${game.id}/audio/${n}`;
      // play() loads the song itself; iPhones may not load it any earlier, so the clock starts once it plays.
      begin();
    }
    round(0);
  }

  /* ---------- Room (PvP) ---------- */
  async function room(first) {
    const code = first.code, segment = first.segment;
    const search = await answerIndex(segment);
    let lastLobby = '', view = first, alive = true, poll = 0, tickTimer = 0, offset = 0, loadedN = -1, ui = null, sent = false, shownN = -1, openedN = -1, trying = false;
    const stop = () => { alive = false; clearTimeout(poll); clearInterval(tickTimer); audio.pause(); audio.removeAttribute('src'); };
    setCleanup(stop);
    stopMusic();
    document.body.dataset.screen = 'quiz';
    const back = () => { const h = `#/event/amq/${segment}`; if (location.hash === h) dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = h; };
    const at = (v) => { offset = performance.now() + v.startsIn; };   // local clock time of the round start

    const players = (v) => `<ul class="room-players">${v.players.map((p) => `<li class="${p.you ? 'you' : ''}"><span>${esc(p.name)}${p.host ? ' <small>host</small>' : ''}${p.you ? ' <small>you</small>' : ''}</span>${v.phase === 'play' ? `<i class="${p.answered ? 'done' : ''}">${p.answered ? 'answered' : 'thinking'}</i>` : ''}</li>`).join('')}</ul>`;

    function lobby(v) {
      const key = JSON.stringify([v.players, v.isHost]);
      if (key === lastLobby) return;
      lastLobby = key;
      app.innerHTML = `
        <section class="panel register room-lobby screen">
          <p class="eyebrow-star">Music quiz room, ${SIDE[segment]}</p>
          <h1 class="display">Room <span class="room-code">${esc(code)}</span></h1>
          <p class="sub">Friends join from their own phone: Music quiz, Room with friends, then this code.</p>
          ${players(v)}
          <p class="hint err" id="room-error" hidden></p>
          <div class="form-foot room-foot">
            <button class="btn btn-ghost" id="room-leave">Leave</button>
            ${v.isHost ? `<button class="btn" id="room-start" ${v.players.length < 2 ? 'disabled' : ''}>${v.players.length < 2 ? 'Waiting for players' : `Start with ${v.players.length}`}</button>` : '<p class="hint">The host starts the game</p>'}
          </div>
        </section>`;
      app.querySelector('#room-leave').addEventListener('click', async () => { await call(`/rooms/${code}/leave`, {}).catch(() => {}); stop(); back(); });
      app.querySelector('#room-start')?.addEventListener('click', async (e) => {
        e.currentTarget.disabled = true; unlock();
        try { show(await call(`/rooms/${code}/start`, {})); } catch (ex) { const p = app.querySelector('#room-error'); p.textContent = ex.message; p.hidden = false; e.currentTarget.disabled = false; }
      });
    }

    function playing(v) {
      if (v.n !== shownN) {
        shownN = v.n; sent = v.answered;
        ui = card({ title: `Room ${code}`, n: v.n, total: v.total, segment, search, onSend: (id, why) => send(v.n, id, why) });
        // Load the song during the "get ready" pause, then start it on the server's clock.
        if (loadedN !== v.n) { loadedN = v.n; audio.pause(); audio.src = `/api/amq/rooms/${code}/audio/${v.n}`; audio.load(); }
        if (sent) { ui.lock(); ui.say('Answer saved'); }
      }
      ui.$('#room-strip').innerHTML = players(v);
      at(v);
    }

    async function send(n, id, why) {
      if (sent) return;
      sent = true; ui.lock(); audio.pause();
      try { show(await call(`/rooms/${code}/answer`, { n, answerId: id, timeUp: why === 'time' })); ui.say(id === null ? (why === 'time' ? 'Time up' : 'Skipped') : 'Answer saved. Waiting for the others'); }
      catch (ex) { if (ex.status === 409) { ui.say('Time up'); return; } sent = false; ui.unlock(); ui.say(`${ex.message} Try again.`, true); }
    }

    function tick() {
      if (!view || view.phase !== 'play' || !ui) return;
      const t = (performance.now() - offset) / 1000;
      if (t < 0) { ui.clock(view.listen, view.listen, `Get ready, song ${view.n + 1} in ${Math.ceil(-t)}`); return; }
      const left = Math.max(0, view.listen - t);
      // The answer box opens on time even if this phone has not loaded or allowed the sound yet.
      if (!sent && openedN !== view.n) { openedN = view.n; ui.open(); }
      if (!sent && audio.paused && !trying && left > 0) {
        trying = true;
        audio.currentTime = Math.min(t, 29);
        audio.play().then(() => { trying = false; }).catch(() => { ui.say('Tap here to hear the song', true); app.addEventListener('pointerdown', () => { audio.currentTime = Math.min((performance.now() - offset) / 1000, 29); audio.play().catch(() => {}).finally(() => { trying = false; }); }, { once: true }); });
      }
      if (sent && !audio.paused) audio.pause();
      ui.clock(left, view.listen, sent ? 'Waiting for the others' : 'Name the anime before the song stops');
      if (left <= 0 && !sent) send(view.n, ui.chosen() ? ui.chosen().id : null, 'time');
    }

    function finalScreen(v) {
      const me = v.players.find((p) => p.you);
      stop();
      thanks(app, esc, { event: 'amq', segment, mode: 'pvp', label: `Room ${code}, final standings`, score: me?.score ?? 0, setCleanup, again: back });
      app.querySelector('.thanks-card').insertAdjacentHTML('beforeend', `<ol class="live-board standings">${v.players.map((p, i) => `<li class="${p.you ? 'you' : ''}"><span class="rank">${i + 1}</span><span class="nm">${esc(p.name)}</span><span class="sc">${p.score}</span></li>`).join('')}</ol>`);
    }

    function show(v) {
      if (!alive) return;
      view = v;
      if (v.phase === 'lobby') lobby(v);
      else if (v.phase === 'play') playing(v);
      else finalScreen(v);
    }

    async function refresh() {
      if (!alive) return;
      try { show(await call(`/rooms/${code}`)); } catch (ex) { if (ex.status === 404) { stop(); app.innerHTML = `<section class="panel register screen"><p class="verdict bad">${esc(ex.message)}</p><a class="btn" href="#/event/amq/${segment}">Back</a></section>`; return; } }
      if (alive) poll = setTimeout(refresh, view?.phase === 'play' ? 700 : 1200);
    }
    show(first);
    tickTimer = setInterval(tick, 100);
    poll = setTimeout(refresh, 800);
  }

  return { intro };
}
