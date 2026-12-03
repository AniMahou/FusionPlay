// Trivia Quiz, solo: 25 multiple-choice questions, 20 seconds each. +10 right, −5 wrong, 0 for no answer.
// The server keeps the clock and the answers; this file shows one question at a time.

const LETTERS = ['A', 'B', 'C', 'D'];
const SIDE = { anime: 'Anime', genshin: 'Genshin', mixed: 'Mixed' };

export function createTrivia({ app, esc, icon, stopMusic, setCleanup }) {
  async function call(url, body) {
    const res = await fetch(`/api/trivia${url}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'The quiz server did not respond. Tell the stall host.');
    return data;
  }

  /** Intro panel inside the event page. */
  async function intro(host, segment) {
    let info;
    try { info = await call('/info'); } catch (e) { host.innerHTML = `<p class="hint err">${esc(e.message)}</p>`; return; }
    const { rules, counts } = info, count = counts[segment] || 0;
    host.innerHTML = `
      <h2 class="display gold-text">How it works</h2>
      <ul class="facts amq-rules">
        <li>${icon('compass')} ${count ? `${Math.min(rules.rounds, count)} questions` : 'No questions added yet'}${segment === 'mixed' ? ', Anime and Genshin' : ''}</li>
        <li>${icon('scroll')} ${rules.time} seconds each. Pick one of four answers</li>
        <li>${icon('star')} Right: +${rules.right}. Wrong: ${rules.wrong}. No answer: 0</li>
      </ul>
      <p class="hint err" id="tv-error" hidden></p>
      <div class="form-foot"><button class="btn" id="tv-go" ${count ? '' : 'disabled'}><span class="badge">${icon('play')}</span>${count ? 'Start' : 'Questions coming soon'}</button></div>`;
    host.querySelector('#tv-go').addEventListener('click', async (e) => {
      const btn = e.currentTarget; btn.disabled = true;
      try { await play(segment, rules); } catch (ex) { btn.disabled = false; const p = host.querySelector('#tv-error'); p.textContent = ex.message; p.hidden = false; }
    });
  }

  async function play(segment, rules) {
    const game = await call('/games', { segment });
    let timer = null, alive = true, score = 0, right = 0, onKey = null;
    const stop = () => { alive = false; clearInterval(timer); if (onKey) removeEventListener('keydown', onKey); };
    setCleanup(stop);
    stopMusic();
    document.body.dataset.screen = 'quiz';

    // Fetch the next question and load its picture before its clock starts.
    const fetchQuestion = async (n) => {
      const q = await call(`/games/${game.id}/question`, { n });
      if (q.image) await new Promise((ok) => { const im = new Image(); im.onload = im.onerror = ok; im.src = q.image; });
      return q;
    };

    async function round(n, ready) {
      let q;
      try { q = await (ready || fetchQuestion(n)); } catch (ex) { return broken(n, ex.message); }
      if (!alive) return;
      let sent = false, started = false;
      app.innerHTML = `
        <section class="panel quiz trivia screen">
          <div class="quiz-top"><span class="who">Trivia, ${SIDE[segment]}</span><span class="count">${n + 1} / ${q.total}</span><span class="pts">${score} pts</span></div>
          <div class="amq-clock" role="timer" aria-live="off"><span id="phase">${esc(q.prompt)}</span><b id="left">${rules.time}</b></div>
          <div class="timer-track"><div class="timer-fill" id="fill"></div></div>
          ${q.image ? `<figure class="tv-pic"><img src="${esc(q.image)}" alt="Picture for this question"></figure>` : ''}
          ${q.quote ? `<blockquote class="tv-quote">“${esc(q.quote)}”</blockquote>` : ''}
          <ul class="options">${q.options.map((o, k) => `<li><button class="opt" data-k="${k}" disabled><span class="key">${LETTERS[k]}</span><span>${esc(o)}</span></button></li>`).join('')}</ul>
          <div class="quiz-foot"><p class="verdict" aria-live="polite"></p><span id="next-slot"></span></div>
        </section>`;
      // The Start / Next button may sit low on the page; once laid out, show the question from the top.
      window.scrollTo(0, 0); requestAnimationFrame(() => window.scrollTo(0, 0));
      const $ = (s) => app.querySelector(s), opts = [...app.querySelectorAll('.opt')], verdict = $('.verdict');
      // The next question loads while this one is answered, so the next picture shows at once.
      let upcoming = null;

      async function answer(choice) {
        if (sent || !started) return;
        sent = true; clearInterval(timer);
        opts.forEach((b) => { b.disabled = true; });
        if (choice !== null) opts[choice].classList.add('picked');
        let r;
        try { r = await call(`/games/${game.id}/answer`, { n, choice }); }
        catch (ex) { sent = false; opts.forEach((b) => { b.disabled = false; }); verdict.className = 'verdict bad'; verdict.textContent = `${ex.message} Pick again.`; return; }
        if (!alive) return;
        score = r.score; right = r.right;
        $('.pts').textContent = `${score} pts`;
        opts[r.correct].classList.add('right');
        if (choice !== null && choice !== r.correct) opts[choice].classList.add('wrong');
        $('#left').textContent = '';
        verdict.className = `verdict ${r.outcome === 'right' ? 'good' : 'bad'}`;
        verdict.textContent = r.outcome === 'right' ? `Correct, +${r.points}` : r.outcome === 'wrong' ? `Wrong, ${r.points}` : 'Time up, 0';
        if (!r.done) upcoming = fetchQuestion(n + 1);
        $('#next-slot').innerHTML = `<button class="btn btn-sm" id="next"><span class="badge">${icon(r.done ? 'trophy' : 'play')}</span>${r.done ? 'See score' : 'Next question'}</button>`;
        $('#next').addEventListener('click', () => (r.done ? result(q.total) : round(n + 1, upcoming)));
        $('#next').focus();
      }

      opts.forEach((b) => b.addEventListener('click', () => answer(+b.dataset.k)));
      if (onKey) removeEventListener('keydown', onKey);
      onKey = (e) => {
        if (e.target.closest?.('input, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
        const k = '1234'.indexOf(e.key) >= 0 ? '1234'.indexOf(e.key) : 'abcd'.indexOf(e.key.toLowerCase());
        if (k >= 0 && k < opts.length && !sent) { e.preventDefault(); answer(k); }
      };
      addEventListener('keydown', onKey);

      let clock;
      try { clock = await call(`/games/${game.id}/start`, { n }); } catch (ex) { return broken(n, ex.message); }
      if (!alive) return;
      started = true;
      opts.forEach((b) => { b.disabled = false; });
      const t0 = performance.now() - clock.elapsed * 1000;
      const tick = () => {
        const left = Math.max(0, rules.time - (performance.now() - t0) / 1000);
        $('#left').textContent = Math.ceil(left);
        $('#fill').style.transform = `scaleX(${left / rules.time})`;
        $('.trivia').classList.toggle('low', left <= 5);
        if (left <= 0) answer(null);
      };
      clearInterval(timer); timer = setInterval(tick, 100); tick();
    }

    function broken(n, msg) {
      app.innerHTML = `<section class="panel quiz trivia screen"><p class="verdict bad">${esc(msg)}</p>
        <div class="quiz-foot"><a class="btn btn-ghost btn-sm" href="#/">All events</a><button class="btn btn-sm" id="retry"><span class="badge">${icon('play')}</span>Try again</button></div></section>`;
      app.querySelector('#retry').addEventListener('click', () => round(n));
    }

    function result(total) {
      stop();
      app.innerHTML = `
        <section class="panel result screen">
          <span class="eyebrow-star">${icon('compass')} Trivia complete</span>
          <p class="score gold-text">${score}</p>
          <h1 class="display">${score >= total * rules.right * 0.7 ? 'Outstanding' : score > 0 ? 'Well played' : 'Good try'}</h1>
          <p class="muted">${right} of ${total} right. Best possible ${total * rules.right}.</p>
          <hr class="rule" style="width:100%">
          <div class="form-foot" style="gap:12px"><a class="btn btn-ghost" href="#/">All events</a><button class="btn" id="again"><span class="badge">${icon('wish')}</span>Next player</button></div>
        </section>`;
      app.querySelector('#again').addEventListener('click', () => { dispatchEvent(new HashChangeEvent('hashchange')); });
    }

    round(0);
  }

  return { intro };
}
