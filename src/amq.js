// Anime Music Quiz, solo: hear 15 s of a song, then 10 s more to answer from the dropdown.
// The server keeps the clock and the answers; this file plays the sound and shows the round.

// Lowercase, no accents or punctuation, so "rezero" and "Re:ZERO" meet.
const plain = (s) => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

export function createAmq({ app, esc, icon, stopMusic, setCleanup }) {
  async function call(url, body) {
    const res = await fetch(`/api/amq${url}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'The quiz server did not respond. Tell the stall host.');
    return data;
  }

  /** Intro panel inside the event page. */
  async function intro(host, segment) {
    let info;
    try { info = await call('/info'); } catch (e) { host.innerHTML = `<p class="hint err">${esc(e.message)}</p>`; return; }
    const { rules, tracks } = info, count = tracks[segment];
    host.innerHTML = `
      <h2 class="display gold-text">How it works</h2>
      <ul class="facts amq-rules">
        <li>${icon('note')} The song plays for ${rules.listen} seconds. Right answer now: +${rules.fast}</li>
        <li>${icon('scroll')} Then ${rules.guess} seconds to guess. Right answer: +${rules.slow}</li>
        <li>${icon('close')} Wrong: ${rules.wrong}. No answer: 0</li>
        <li>${icon('star')} ${count ? `${Math.min(rules.rounds, count)} songs a game` : 'No songs added yet'}</li>
      </ul>
      <p class="hint err" id="amq-error" hidden></p>
      <div class="form-foot"><button class="btn" id="amq-go" ${count ? '' : 'disabled'}><span class="badge">${icon('play')}</span>${count ? 'Start' : 'Songs coming soon'}</button></div>`;
    host.querySelector('#amq-go').addEventListener('click', async (e) => {
      const btn = e.currentTarget; btn.disabled = true;
      try { await play(segment, rules); } catch (ex) { btn.disabled = false; const p = host.querySelector('#amq-error'); p.textContent = ex.message; p.hidden = false; }
    });
  }

  async function play(segment, rules) {
    // The anime list is one static file, so it works from the cloud's cache too.
    const [options, game] = await Promise.all([segment === 'anime' ? fetch('/data/anime.json').then((r) => r.json()) : call(`/options?segment=${segment}`), call('/games', { segment })]);
    const index = options.map(([id, title, alt]) => ({ id, title, keys: [title, ...alt].map(plain) }));
    const audio = new Audio();
    let timer = null, alive = true, score = 0;
    const stop = () => { alive = false; clearInterval(timer); audio.pause(); audio.removeAttribute('src'); };
    setCleanup(stop);
    stopMusic();
    document.body.dataset.screen = 'quiz';

    // Titles that start with what was typed come first, then word starts, then anywhere; popular shows lead.
    function search(text) {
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
    }

    function round(n) {
      let chosen = null, shown = [], at = 0, sent = false, started = false;
      app.innerHTML = `
        <section class="panel quiz amq screen">
          <div class="quiz-top"><span class="who">Music quiz, ${segment === 'anime' ? 'Anime' : 'Genshin'}</span><span class="count">${n + 1} / ${game.total}</span><span class="pts">${score} pts</span></div>
          <div class="amq-clock" role="timer" aria-live="off"><span id="phase">Loading the song</span><b id="left">–</b></div>
          <div class="timer-track"><div class="timer-fill" id="fill"></div></div>
          <div class="amq-eq" id="eq" aria-hidden="true">${'<i></i>'.repeat(24)}</div>
          <form class="amq-answer" autocomplete="off">
            <div class="combo">
              <input id="guess" role="combobox" aria-expanded="false" aria-controls="list" aria-autocomplete="list" placeholder="Type the ${segment === 'anime' ? 'anime' : 'answer'} name" autocomplete="off" spellcheck="false" disabled>
              <ul id="list" role="listbox" hidden></ul>
            </div>
            <button class="btn" type="submit" id="send" disabled><span class="badge">${icon('wish')}</span>Answer</button>
          </form>
          <div class="quiz-foot"><p class="verdict" aria-live="polite"></p><span id="next-slot"></span></div>
        </section>`;
      const $ = (s) => app.querySelector(s), input = $('#guess'), list = $('#list'), send = $('#send'), verdict = $('.verdict');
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
      $('form').addEventListener('submit', (e) => { e.preventDefault(); if (chosen) answer(chosen.id); });

      async function answer(id) {
        if (sent || !started) return;
        sent = true; clearInterval(timer); audio.pause(); close();
        input.disabled = send.disabled = true; $('#eq').classList.remove('on');
        let r;
        try { r = await call(`/games/${game.id}/answer`, { n, answerId: id }); }
        catch (ex) { sent = false; send.disabled = !chosen; input.disabled = false; verdict.className = 'verdict bad'; verdict.textContent = `${ex.message} Press Answer to try again.`; return; }
        if (!alive) return;
        score = r.score;
        $('.pts').textContent = `${score} pts`;
        $('#phase').textContent = 'The answer'; $('#left').textContent = '';
        verdict.className = `verdict ${r.outcome === 'right' ? 'good' : 'bad'}`;
        const head = r.outcome === 'right' ? `Correct, +${r.points}` : r.outcome === 'wrong' ? `Wrong, ${r.points}` : 'No answer, 0';
        verdict.innerHTML = `${esc(head)}<small>${esc(r.answer)}</small>`;
        $('#next-slot').innerHTML = `<button class="btn btn-sm" id="next"><span class="badge">${icon(r.done ? 'trophy' : 'play')}</span>${r.done ? 'See score' : 'Next song'}</button>`;
        $('#next').addEventListener('click', () => (r.done ? result() : round(n + 1)));
        $('#next').focus();
      }

      const broken = (msg) => {
        verdict.className = 'verdict bad'; verdict.textContent = msg;
        $('#next-slot').innerHTML = `<button class="btn btn-sm" id="retry"><span class="badge">${icon('play')}</span>Try again</button>`;
        $('#retry').addEventListener('click', () => round(n));
      };
      async function begin() {
        let clock;
        try { await audio.play(); clock = await call(`/games/${game.id}/start`, { n }); }
        catch (ex) { audio.pause(); return broken(ex.message || 'The browser blocked the sound.'); }
        if (!alive) return;
        started = true;
        if (clock.start) audio.currentTime = clock.start;
        const t0 = performance.now() - clock.elapsed * 1000;
        input.disabled = false; input.focus(); $('#eq').classList.add('on');
        const tick = () => {
          const t = (performance.now() - t0) / 1000, listening = t < rules.listen;
          const span = listening ? rules.listen : rules.guess, left = Math.max(0, (listening ? rules.listen : rules.listen + rules.guess) - t);
          $('#phase').textContent = listening ? `Listen, answer now for +${rules.fast}` : `Guess now for +${rules.slow}`;
          $('#left').textContent = Math.ceil(left);
          $('#fill').style.transform = `scaleX(${left / span})`;
          if (!listening && !audio.paused) { audio.pause(); $('#eq').classList.remove('on'); }
          // Time up: whatever is selected still counts, otherwise it is no answer.
          if (t >= rules.listen + rules.guess) answer(chosen ? chosen.id : null);
        };
        clearInterval(timer); timer = setInterval(tick, 100); tick();
      }
      audio.onerror = () => broken('This song could not be played. Tell the stall host.');
      audio.oncanplay = () => { audio.oncanplay = null; begin(); };
      audio.src = `/api/amq/games/${game.id}/audio/${n}`;
      audio.load();
    }

    function result() {
      stop();
      app.innerHTML = `
        <section class="panel result screen">
          <span class="eyebrow-star">${icon('note')} Music quiz complete</span>
          <p class="score gold-text">${score}</p>
          <h1 class="display">${score > 0 ? 'Well played' : 'Good try'}</h1>
          <p class="muted">${game.total} songs, best possible ${game.total * rules.fast}.</p>
          <hr class="rule" style="width:100%">
          <div class="form-foot" style="gap:12px"><a class="btn btn-ghost" href="#/">All events</a><button class="btn" id="again"><span class="badge">${icon('wish')}</span>Next player</button></div>
        </section>`;
      app.querySelector('#again').addEventListener('click', () => { dispatchEvent(new HashChangeEvent('hashchange')); });
    }

    round(0);
  }

  return { intro };
}
