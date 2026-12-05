// Anime Music Quiz: each song plays for 20 seconds and the guess must come in that time.
// Solo: 20 songs, +10 right, −5 wrong, 0 for a skip. Room (PvP): a host opens a room, others join with its code;
// right answers score +10, +8, then +6 in the order they arrive, wrong −5. Nobody is told during the game whether an
// answer was right; scores show at the end. The server keeps the clock and the answers.
import { api, approval, doneTicket, ensurePlayer, liveBoard, player, signup, thanks } from './players.js';

// Lowercase, no accents or punctuation, so "rezero" and "Re:ZERO" meet.
const plain = (s) => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
// A short WAV made here: silence (played on a tap, so the phone allows the songs to start later without another
// tap) or a beep for the room's sound test. The old empty WAV had no samples, which some phones treat as an error.
function wav(tone) {
  const rate = 8000, n = 2000, b = new Uint8Array(44 + n), v = new DataView(b.buffer);
  const put = (o, t) => [...t].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
  put(0, 'RIFF'); v.setUint32(4, 36 + n, true); put(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); put(36, 'data'); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) b[44 + i] = tone ? 128 + Math.round(40 * Math.sin((2 * Math.PI * 880 * i) / rate) * Math.min(1, (n - i) / 400)) : 128;
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
}
let SILENCE = '', BEEP = '';
// ?debug in the address shows a line with the song's state under the clock, for checking a phone at the stall.
const DEBUG = /[?&]debug\b/.test(location.search);
const SIDE = { anime: 'Anime', genshin: 'Genshin' };
const NEXT_MS = 1200;   // pause after an answer or time-up before the next song starts by itself

export function createAmq({ app, esc, icon, stopMusic, setCleanup }) {
  const call = (url, body) => api(`/api/amq${url}`, body);
  const audio = new Audio();
  // Called inside a tap: playing anything on this one audio element lets it play songs later without a tap.
  const unlock = (beep = false) => {
    audio.onerror = null;
    audio.src = beep ? (BEEP ||= wav(true)) : (SILENCE ||= wav(false));
    return audio.play().catch(() => {});
  };
  let playErr = '', songInfo = '';
  const state = () => `song ${songInfo || '-'} · ${audio.paused ? 'paused' : 'playing'} ${audio.currentTime.toFixed(1)} s · ready ${audio.readyState} · error ${audio.error?.code || '-'} · play ${playErr || 'ok'}`;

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
        <button class="btn sound-btn" type="button" id="sound" hidden>Tap to hear the song</button>
        <p class="amq-debug" id="dbg" hidden></p>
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
      // A real button for when the phone blocks the song: tapping it is the gesture phones need for sound.
      needTap(fn) { const b = $('#sound'); b.hidden = false; b.onclick = () => { b.hidden = true; fn(); }; },
      tapDone() { $('#sound').hidden = true; },
      tapShown: () => !$('#sound').hidden,
      debug() { if (DEBUG) { const d = $('#dbg'); d.hidden = false; d.textContent = state(); } },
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
    // Every game is paid at the desk: log in, wait for the stall team's approval, then start with it (the ticket).
    const m = solo ? 'solo' : 'pvp', label = solo ? 'Music quiz, solo' : 'Music quiz, room with friends';
    // free: a room join tried first without a ticket, so someone already in the room (after a reload) gets back in
    // without paying again; only when the server asks for a ticket does the approval start.
    const go = async (btn, fn, free) => {
      btn.disabled = true; err.hidden = true; unlock();
      try { await ensurePlayer(host, esc); } catch { btn.disabled = false; return; }
      if (free) { try { await free(); return; } catch (ex) { if (ex.status !== 403) { btn.disabled = false; err.textContent = ex.message; err.hidden = false; return; } } }
      try {
        const ticket = await approval(esc, { event: 'amq', segment, mode: m, label, onTap: unlock });
        await fn(ticket);
      } catch (ex) {
        if (ex.status === 403) doneTicket('amq', m);
        btn.disabled = false; if (ex.quiet) return; err.textContent = ex.message; err.hidden = false;
        if (ex.status === 401) signup(host.querySelector('#signup'), esc);
      }
    };
    if (solo) host.querySelector('#amq-go').addEventListener('click', (e) => go(e.currentTarget, (ticket) => playSolo(segment, rules, ticket)));
    else {
      const enter = async (url, body) => { const first = await call(url, body); doneTicket('amq', 'pvp'); return room(first); };
      host.querySelector('#room-new').addEventListener('click', (e) => go(e.currentTarget, (ticket) => enter('/rooms', { segment, ticket })));
      host.querySelector('#room-join').addEventListener('submit', (e) => {
        e.preventDefault();
        const code = host.querySelector('#room-code').value.trim().toUpperCase();
        if (!/^[A-Z]{5}$/.test(code)) { err.textContent = 'Enter the 5-letter room code.'; err.hidden = false; return; }
        go(e.submitter || host.querySelector('#room-join button'), (ticket) => enter(`/rooms/${code}/join`, { ticket }), async () => room(await call(`/rooms/${code}/join`, {})));
      });
    }
  }

  /* ---------- Solo ---------- */
  async function playSolo(segment, rules, ticket) {
    const [search, game] = await Promise.all([answerIndex(segment), call('/games', { segment, ticket })]);
    doneTicket('amq', 'solo');
    let timer = null, alive = true, ui = null;
    const dbg = DEBUG ? setInterval(() => ui?.debug(), 400) : 0;
    const stop = () => { alive = false; clearInterval(timer); clearInterval(dbg); audio.onerror = null; audio.pause(); audio.removeAttribute('src'); };
    setCleanup(stop);
    stopMusic();
    document.body.dataset.screen = 'quiz';

    function round(n) {
      let sent = false, started = false;
      ui = card({ title: `Music quiz, ${SIDE[segment]}`, n, total: game.total, segment, search, onSend: (id, why) => answer(id, why) });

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
        // The next song follows by itself after a moment; no Next button to press.
        setTimeout(() => { if (alive) (r.done ? finish() : round(n + 1)); }, NEXT_MS);
      }
      const broken = (msg) => {
        ui.say(msg, true);
        ui.$('#next-slot').innerHTML = `<button class="btn btn-sm" id="retry">Try again</button>`;
        ui.$('#retry').addEventListener('click', () => round(n));
      };
      async function begin() {
        let clock;
        try { await audio.play(); playErr = ''; }
        catch (ex) {
          if (!alive) return;
          playErr = ex.name;
          // Blocked by the phone (no tap since the last song): the clock waits until the song really plays.
          if (ex.name === 'NotAllowedError') { ui.clock(null, 1, 'Tap the button to hear the song'); return ui.needTap(begin); }
          audio.pause(); return broken(ex.message || 'The browser blocked the sound.');
        }
        try { clock = await call(`/games/${game.id}/start`, { n }); }
        catch (ex) { audio.pause(); return broken(ex.message); }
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
      audio.onerror = () => { if (alive) broken('This song could not be played. Tell the stall host.'); };
      audio.oncanplay = null;
      songInfo = `solo ${n + 1}`;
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
    let lastT = -1, stuck = 0, soundOk = false;
    const stop = () => { alive = false; clearTimeout(poll); clearInterval(tickTimer); audio.onerror = null; audio.pause(); audio.removeAttribute('src'); };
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
          <button class="btn btn-ghost btn-sm sound-check" id="room-sound" type="button">${soundOk ? 'Sound is on. Tap to hear the beep again' : 'Tap to test the sound'}</button>
          <p class="hint err" id="room-error" hidden></p>
          <div class="form-foot room-foot">
            <button class="btn btn-ghost" id="room-leave">Leave</button>
            ${v.isHost ? `<button class="btn" id="room-start" ${v.players.length < 2 ? 'disabled' : ''}>${v.players.length < 2 ? 'Waiting for players' : `Start with ${v.players.length}`}</button>` : '<p class="hint">The host starts the game</p>'}
          </div>
        </section>`;
      // Every phone taps once in the lobby, so its songs may start on time without another tap.
      app.querySelector('#room-sound').addEventListener('click', (e) => { unlock(true); soundOk = true; e.currentTarget.textContent = 'Sound is on. Tap to hear the beep again'; });
      app.querySelector('#room-leave').addEventListener('click', async () => { await call(`/rooms/${code}/leave`, {}).catch(() => {}); stop(); back(); });
      app.querySelector('#room-start')?.addEventListener('click', async (e) => {
        e.currentTarget.disabled = true; unlock();
        try { show(await call(`/rooms/${code}/start`, {})); } catch (ex) { const p = app.querySelector('#room-error'); p.textContent = ex.message; p.hidden = false; e.currentTarget.disabled = false; }
      });
    }

    function playing(v) {
      if (v.n !== shownN) {
        shownN = v.n; sent = v.answered; trying = false; stuck = 0; lastT = -1;
        ui = card({ title: `Room ${code}`, n: v.n, total: v.total, segment, search, onSend: (id, why) => send(v.n, id, why) });
        // Load the song during the "get ready" pause, then start it on the server's clock. Room songs need the
        // x-player header, which an <audio> element cannot send, so the song is fetched here and played from memory.
        if (loadedN !== v.n) { loadedN = v.n; audio.pause(); loadSong(v.n); }
        if (sent) { ui.lock(); ui.say('Answer saved'); }
      }
      ui.$('#room-strip').innerHTML = players(v);
      at(v);
    }

    let songUrl = '', ready = false;
    async function loadSong(n, tries = 3) {
      ready = false;
      if (songUrl) { URL.revokeObjectURL(songUrl); songUrl = ''; }
      try {
        const id = player()?.id;
        songInfo = `room ${n + 1} loading`;
        const res = await fetch(`/api/amq/rooms/${code}/audio/${n}`, { headers: id ? { 'x-player': id } : {} });
        songInfo = `room ${n + 1} http ${res.status}`;
        if (!res.ok) throw new Error(res.status);
        const blob = await res.blob();
        if (!alive || loadedN !== n) return;
        songInfo = `room ${n + 1} ${Math.round(blob.size / 1024)} KB ${blob.type}`;
        songUrl = URL.createObjectURL(blob);
        audio.onerror = () => { if (alive && loadedN === n && ui) ui.say(`This phone could not play the song (error ${audio.error?.code}). Tell the stall host.`, true); };
        audio.src = songUrl; audio.load(); ready = true;
      } catch (ex) {
        if (alive && loadedN === n && tries > 1 && ex.message !== '409') setTimeout(() => loadSong(n, tries - 1), 600);
        else if (alive && loadedN === n && ui) ui.say('This song could not be loaded. Answer anyway, or tell the stall host.', true);
      }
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
      const seek = () => { try { audio.currentTime = Math.min((performance.now() - offset) / 1000, 29); } catch {} };
      // Tapping the button is the gesture a phone needs when it blocked the song; it joins the song where the room is.
      const tapToPlay = () => ui.needTap(() => { seek(); audio.play().then(() => { playErr = ''; ui.say(''); }).catch((e) => { playErr = e.name; }).finally(() => { trying = false; stuck = 0; }); });
      if (!sent && ready && audio.paused && !trying && left > 0) {
        trying = true;
        seek();
        audio.play().then(() => { trying = false; playErr = ''; ui.tapDone(); })
          .catch((e) => { playErr = e.name; if (!alive || sent) return; ui.say('Your phone blocked the sound', true); tapToPlay(); });
      }
      // Playing but the song does not move (some phones do this when sound was never allowed): offer the tap too.
      if (!sent && !audio.paused && left > 0) {
        stuck = audio.currentTime === lastT ? stuck + 0.1 : 0;
        lastT = audio.currentTime;
        if (stuck > 2.5 && !ui.tapShown()) { trying = true; ui.say('No sound? Tap the button', true); tapToPlay(); }
      }
      if (sent) ui.tapDone();
      ui.debug();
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
