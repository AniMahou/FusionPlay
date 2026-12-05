// Anime Bingo, one against one. A poster at the stall shows a grid of numbered anime (set 1 or set 2). Both phones
// show the same number at the same moment; each player finds it on the poster and picks the anime within 12 seconds.
// Right +10, or +5 if the other player was right first; wrong −5; no answer 0. Scores show at the end.
// The server keeps the clock, the answers and the answer key; this page only ever learns the number.
import { api, approval, doneTicket, ensurePlayer, liveBoard, signup, thanks } from './players.js';

// Lowercase, no accents or punctuation, so "rezero" and "Re:ZERO" meet (same as the music quiz list).
const plain = (s) => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
let animeIndex = null;
async function animeSearch() {
  animeIndex ||= fetch('/data/anime.json').then((r) => r.json()).then((list) => list.map(([id, title, alt]) => ({ id, title, keys: [title, ...alt].map(plain) })));
  const index = await animeIndex;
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

export function createBingo({ app, esc, stopMusic, setCleanup }) {
  const call = (url, body) => api(`/api/bingo${url}`, body);

  /* ---------- Event page: set, rules, open or join a room, leaderboard ---------- */
  async function intro(host, boardHost, set = 1) {
    let info;
    try { info = await call('/info'); } catch (e) { host.innerHTML = `<p class="hint err">${esc(e.message)}</p>`; return; }
    const { rules, sets } = info, count = sets[set];
    host.innerHTML = `
      <h2 class="display">How it works</h2>
      <ul class="facts">
        <li>Each number on the poster comes up once. Pick its anime within ${rules.time} seconds</li>
        <li><span class="pts-row"><b>+${rules.first}</b> right first <b>+${rules.second}</b> right second</span></li>
        <li><span class="pts-row"><b>${rules.wrong}</b> wrong <b>0</b> no answer</span></li>
      </ul>
      <p class="field-label">Poster</p>
      <nav class="mode-toggle" aria-label="Poster set">
        ${[1, 2].map((s) => `<button type="button" data-set="${s}"${s === set ? ' aria-current="true"' : ''}>Set ${s}</button>`).join('')}
      </nav>
      <p class="hint">${count ? `Set ${set} has ${count} numbers. The player who opens the room picks the set.` : `Set ${set} has not been added yet.`}</p>
      <div id="signup"></div>
      <p class="hint err" id="bingo-error" hidden></p>
      <div class="room-actions">
        <button class="btn" id="room-new" ${count ? '' : 'disabled'}>${count ? 'Open a room' : 'Coming soon'}</button>
        <form class="join-row" id="room-join" novalidate><input class="code-input" id="room-code" maxlength="5" placeholder="Code" aria-label="Room code" autocapitalize="characters"><button class="btn btn-ghost" type="submit">Join</button></form>
      </div>`;
    signup(host.querySelector('#signup'), esc);
    if (boardHost) setCleanup(liveBoard(boardHost, esc, { event: 'bingo', segment: 'anime', mode: 'pvp', title: 'Bingo leaderboard' }));
    host.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', () => { if (+b.dataset.set !== set) intro(host, boardHost, +b.dataset.set); }));
    const err = host.querySelector('#bingo-error');
    // Every game is paid at the desk: log in, wait for the stall team's approval, then open or join with it.
    // free: a join tried first without a ticket, so a player already in the room (after a reload) is let back in
    // without paying again. Only when the server asks for a ticket does the approval start.
    const go = async (btn, fn, free) => {
      btn.disabled = true; err.hidden = true;
      try { await ensurePlayer(host, esc); } catch { btn.disabled = false; return; }
      if (free) { try { room(await free()); return; } catch (ex) { if (ex.status !== 403) { btn.disabled = false; err.textContent = ex.message; err.hidden = false; return; } } }
      try {
        const ticket = await approval(esc, { event: 'bingo', mode: 'pvp', label: 'Bingo, one against one' });
        const first = await fn(ticket);
        doneTicket('bingo', 'pvp');
        room(first);
      } catch (ex) {
        if (ex.status === 403) doneTicket('bingo', 'pvp');
        btn.disabled = false; if (ex.quiet) return; err.textContent = ex.message; err.hidden = false;
        if (ex.status === 401) signup(host.querySelector('#signup'), esc);
      }
    };
    host.querySelector('#room-new').addEventListener('click', (e) => go(e.currentTarget, (ticket) => call('/rooms', { set, ticket })));
    host.querySelector('#room-join').addEventListener('submit', (e) => {
      e.preventDefault();
      const code = host.querySelector('#room-code').value.trim().toUpperCase();
      if (!/^[A-Z]{5}$/.test(code)) { err.textContent = 'Enter the 5-letter room code.'; err.hidden = false; return; }
      go(e.submitter || host.querySelector('#room-join button'), (ticket) => call(`/rooms/${code}/join`, { ticket }), () => call(`/rooms/${code}/join`, {}));
    });
  }

  /** The playing card: the number, the clock, the anime box with its dropdown, Answer and Skip. */
  function card({ code, set, i, total, number, search, onSend }) {
    let chosen = null, shown = [], at = 0;
    app.innerHTML = `
      <section class="panel quiz amq bingo screen">
        <div class="quiz-top"><span class="who">Bingo room ${esc(code)}, set ${set}</span><span class="count">${i + 1} / ${total}</span></div>
        <div class="bingo-number" aria-live="polite"><span>Find number</span><b>${number}</b><span>on poster ${set}</span></div>
        <div class="amq-clock" role="timer" aria-live="off"><span id="phase">Get ready</span><b id="left">–</b></div>
        <div class="timer-track"><div class="timer-fill" id="fill"></div></div>
        <form class="amq-answer" autocomplete="off">
          <div class="combo">
            <input id="guess" role="combobox" aria-expanded="false" aria-controls="list" aria-autocomplete="list" placeholder="Type the anime name" autocomplete="off" spellcheck="false" disabled>
            <ul id="list" role="listbox" hidden></ul>
          </div>
          <button class="btn" type="submit" id="send" disabled>Answer</button>
        </form>
        <div class="quiz-foot"><p class="verdict" aria-live="polite"></p><button class="btn btn-ghost btn-sm" type="button" id="skip" disabled>Skip</button></div>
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
      if (list.hidden) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (shown.length) { at = (at + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length; paint(); } }
      else if (e.key === 'Enter') { e.preventDefault(); pick(at); }
      else if (e.key === 'Escape') close();
    });
    list.addEventListener('pointerdown', (e) => { const li = e.target.closest('[data-k]'); if (li) { e.preventDefault(); pick(+li.dataset.k); } });
    $('form').addEventListener('submit', (e) => { e.preventDefault(); if (chosen) onSend(chosen.id, 'answer'); });
    $('#skip').addEventListener('click', () => onSend(null, 'skip'));
    return {
      $, chosen: () => chosen,
      open() { input.disabled = false; $('#skip').disabled = false; input.focus(); },
      lock() { close(); input.disabled = send.disabled = $('#skip').disabled = true; },
      unlock() { input.disabled = false; send.disabled = !chosen; $('#skip').disabled = false; },
      clock(left, span, text) { $('#phase').textContent = text; $('#left').textContent = left === null ? '' : Math.ceil(left); $('#fill').style.transform = `scaleX(${left === null ? 0 : left / span})`; },
      say(text, bad) { const v = $('.verdict'); v.className = `verdict${bad ? ' bad' : ''}`; v.textContent = text; },
    };
  }

  /* ---------- The room ---------- */
  async function room(first) {
    const code = first.code;
    const search = await animeSearch();
    let view = first, alive = true, poll = 0, tickTimer = 0, offset = 0, ui = null, sent = false, shownI = -1, openedI = -1, lastLobby = '';
    const stop = () => { alive = false; clearTimeout(poll); clearInterval(tickTimer); };
    setCleanup(stop);
    stopMusic();
    document.body.dataset.screen = 'quiz';
    const back = () => { const h = '#/event/bingo/anime'; if (location.hash === h) dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = h; };
    const players = (v) => `<ul class="room-players">${v.players.map((p) => `<li class="${p.you ? 'you' : ''}"><span>${esc(p.name)}${p.host ? ' <small>host</small>' : ''}${p.you ? ' <small>you</small>' : ''}</span>${v.phase === 'play' ? `<i class="${p.answered ? 'done' : ''}">${p.answered ? 'answered' : 'searching'}</i>` : ''}</li>`).join('')}</ul>`;

    function lobby(v) {
      const key = JSON.stringify([v.players, v.isHost]);
      if (key === lastLobby) return;
      lastLobby = key;
      const two = v.players.length >= 2;
      app.innerHTML = `
        <section class="panel register room-lobby screen">
          <p class="eyebrow-star">Bingo room, poster set ${v.set}</p>
          <h1 class="display">Room <span class="room-code">${esc(code)}</span></h1>
          <p class="sub">${two ? 'Both players are in. Stand where you can see poster ' + v.set + '.' : 'Your opponent joins from their own phone: Anime Bingo, then this code.'}</p>
          ${players(v)}
          <p class="hint err" id="room-error" hidden></p>
          <div class="form-foot room-foot">
            <button class="btn btn-ghost" id="room-leave">Leave</button>
            ${v.isHost ? `<button class="btn" id="room-start" ${two ? '' : 'disabled'}>${two ? 'Start' : 'Waiting'}</button>` : '<p class="hint">The player who opened the room starts</p>'}
          </div>
        </section>`;
      window.scrollTo(0, 0);
      app.querySelector('#room-leave').addEventListener('click', async () => { await call(`/rooms/${code}/leave`, {}).catch(() => {}); stop(); back(); });
      app.querySelector('#room-start')?.addEventListener('click', async (e) => {
        e.currentTarget.disabled = true;
        try { show(await call(`/rooms/${code}/start`, {})); } catch (ex) { const p = app.querySelector('#room-error'); p.textContent = ex.message; p.hidden = false; e.currentTarget.disabled = false; }
      });
    }

    function playing(v) {
      if (v.i !== shownI) {
        shownI = v.i; sent = v.answered;
        ui = card({ code, set: v.set, i: v.i, total: v.total, number: v.number, search, onSend: (id, why) => answer(v.i, id, why) });
        if (sent) { ui.lock(); ui.say('Answer saved'); }
      }
      ui.$('#room-strip').innerHTML = players(v);
      offset = performance.now() + v.startsIn;
    }

    async function answer(i, id, why) {
      if (sent) return;
      sent = true; ui.lock();
      try { show(await call(`/rooms/${code}/answer`, { i, answerId: id, timeUp: why === 'time' })); ui.say(id === null ? (why === 'time' ? 'Time up' : 'Skipped') : 'Answer saved. Waiting for your opponent'); }
      catch (ex) { if (ex.status === 409) { ui.say('Time up'); return; } sent = false; ui.unlock(); ui.say(`${ex.message} Try again.`, true); }
    }

    function tick() {
      if (!view || view.phase !== 'play' || !ui) return;
      const t = (performance.now() - offset) / 1000;
      if (t < 0) { ui.clock(view.time, view.time, `Next number in ${Math.ceil(-t)}`); return; }
      const left = Math.max(0, view.time - t);
      if (!sent && openedI !== view.i) { openedI = view.i; ui.open(); }
      ui.clock(left, view.time, sent ? 'Waiting for your opponent' : 'Find it on the poster and pick the anime');
      // Time up: whatever is picked still counts, otherwise it is no answer.
      if (left <= 0 && !sent) answer(view.i, ui.chosen() ? ui.chosen().id : null, 'time');
    }

    function finalScreen(v) {
      const me = v.players.find((p) => p.you);
      stop();
      thanks(app, esc, { event: 'bingo', segment: 'anime', mode: 'pvp', label: `Bingo room ${code}, final score`, score: me?.score ?? 0, setCleanup, again: back });
      app.querySelector('.thanks-card').insertAdjacentHTML('beforeend', `<ol class="live-board standings">${v.players.map((p, i) => `<li class="${p.you ? 'you' : ''}"><span class="rank">${i + 1}</span><span class="nm">${esc(p.name)} <small>${p.right} right</small></span><span class="sc">${p.score}</span></li>`).join('')}</ol>`);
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
      try { show(await call(`/rooms/${code}`)); } catch (ex) { if (ex.status === 404) { stop(); app.innerHTML = `<section class="panel register screen"><p class="verdict bad">${esc(ex.message)}</p><a class="btn" href="#/event/bingo/anime">Back</a></section>`; return; } }
      if (alive) poll = setTimeout(refresh, view?.phase === 'play' ? 700 : 1200);
    }
    show(first);
    tickTimer = setInterval(tick, 100);
    poll = setTimeout(refresh, 800);
  }

  return { intro };
}
