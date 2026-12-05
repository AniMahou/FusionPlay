// Trivia Quiz, solo: 25 multiple-choice questions, 13 seconds each. +10 right, −5 wrong, 0 for a skip or no answer.
// Players pick Anime or Genshin (no mixed round). The server keeps the clock and the answers, and says nothing
// about right or wrong during the game: a picked answer is only "saved". The score shows on the thank-you screen.
import { api, approval, doneTicket, ensurePlayer, liveBoard, signup, thanks } from './players.js';
import { demoPlayer, triviaDemo, triviaGuide } from './howto.js';

const LETTERS = ['A', 'B', 'C', 'D'];
const SIDE = { anime: 'Anime', genshin: 'Genshin' };
const NEXT_MS = 1200;   // pause after an answer or time-up before the next question shows by itself

export function createTrivia({ app, esc, icon, stopMusic, setCleanup }) {
  const call = (url, body) => api(`/api/trivia${url}`, body);

  /** Play card (sign-up, rules, Start) and the live leaderboard, inside the event page. */
  async function intro(host, segment, boardHost) {
    let info;
    try { info = await call('/info'); } catch (e) { host.innerHTML = `<p class="hint err">${esc(e.message)}</p>`; return; }
    const { rules, counts } = info, count = counts[segment] || 0;
    host.innerHTML = `
      <h2 class="display">How it works</h2>
      <div id="tv-demo"></div>
      ${triviaGuide(esc, segment, rules, count)}
      <div id="signup"></div>
      <p class="hint err" id="tv-error" hidden></p>
      <div class="form-foot"><button class="btn" id="tv-go" ${count ? '' : 'disabled'}>${count ? 'Start' : 'Questions coming soon'}</button></div>`;
    demoPlayer(host.querySelector('#tv-demo'), esc, triviaDemo(segment));
    signup(host.querySelector('#signup'), esc);
    if (boardHost) setCleanup(liveBoard(boardHost, esc, { event: 'trivia', segment }));
    host.querySelector('#tv-go').addEventListener('click', async (e) => {
      const btn = e.currentTarget, err = host.querySelector('#tv-error');
      btn.disabled = true; err.hidden = true;
      try { await ensurePlayer(host, esc); } catch { btn.disabled = false; return; }
      try {
        // Paid at the desk: the stall team approves this game first, then it starts with that approval.
        const ticket = await approval(esc, { event: 'trivia', segment, mode: 'solo', label: `Trivia, ${SIDE[segment]}` });
        await play(segment, rules, ticket);
      } catch (ex) {
        if (ex.status === 403) doneTicket('trivia', 'solo');
        btn.disabled = false; if (ex.quiet) return; err.textContent = ex.message; err.hidden = false;
        if (ex.status === 401) signup(host.querySelector('#signup'), esc);
      }
    });
  }

  async function play(segment, rules, ticket) {
    const game = await call('/games', { segment, ticket });
    doneTicket('trivia', 'solo');
    let timer = null, alive = true, onKey = null;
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
          <div class="quiz-top"><span class="who">Trivia, ${SIDE[segment]}</span><span class="count">${n + 1} / ${q.total}</span></div>
          <div class="amq-clock" role="timer" aria-live="off"><span id="phase">${esc(q.prompt)}</span><b id="left">${rules.time}</b></div>
          <div class="timer-track"><div class="timer-fill" id="fill"></div></div>
          ${q.image ? `<figure class="tv-pic"><img src="${esc(q.image)}" alt="Picture for this question"></figure>` : ''}
          ${q.quote ? `<blockquote class="tv-quote">“${esc(q.quote)}”</blockquote>` : ''}
          <ul class="options">${q.options.map((o, k) => `<li><button class="opt" data-k="${k}" disabled><span class="key">${LETTERS[k]}</span><span>${esc(o)}</span></button></li>`).join('')}</ul>
          <div class="quiz-foot"><p class="verdict" aria-live="polite"></p><span id="next-slot"><button class="btn btn-ghost btn-sm" id="skip" disabled>Skip</button></span></div>
        </section>`;
      // The Start / Next button may sit low on the page; once laid out, show the question from the top.
      window.scrollTo(0, 0); requestAnimationFrame(() => window.scrollTo(0, 0));
      const $ = (s) => app.querySelector(s), opts = [...app.querySelectorAll('.opt')], verdict = $('.verdict');
      // The next question loads while this one is answered, so the next picture shows at once.
      let upcoming = null;

      // choice: an option index, or null for a skip or the clock running out.
      async function answer(choice, why) {
        if (sent || !started) return;
        sent = true; clearInterval(timer);
        opts.forEach((b) => { b.disabled = true; });
        $('#skip').disabled = true;
        if (choice !== null) opts[choice].classList.add('picked');
        let r;
        try { r = await call(`/games/${game.id}/answer`, { n, choice, timeUp: why === 'time' }); }
        catch (ex) {
          if (ex.status === 409) { verdict.className = 'verdict'; verdict.textContent = 'Time up'; r = { done: n + 1 >= q.total }; }
          else { sent = false; opts.forEach((b) => { b.disabled = false; }); $('#skip').disabled = false; verdict.className = 'verdict bad'; verdict.textContent = `${ex.message} Pick again.`; return; }
        }
        if (!alive) return;
        $('#left').textContent = '';
        if (!verdict.textContent) verdict.textContent = why === 'time' ? 'Time up' : choice === null ? 'Skipped' : 'Answer saved';
        if (!r.done) upcoming = fetchQuestion(n + 1);
        const finish = () => thanks(app, esc, { event: 'trivia', segment, label: `Trivia, ${SIDE[segment]}`, score: r.score ?? 0, setCleanup, again: () => dispatchEvent(new HashChangeEvent('hashchange')) });
        // The next question follows by itself after a moment; no Next button to press.
        setTimeout(() => { if (alive) (r.done ? (stop(), finish()) : round(n + 1, upcoming)); }, NEXT_MS);
      }

      opts.forEach((b) => b.addEventListener('click', () => answer(+b.dataset.k)));
      $('#skip').addEventListener('click', () => answer(null, 'skip'));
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
      $('#skip').disabled = false;
      const t0 = performance.now() - clock.elapsed * 1000;
      const tick = () => {
        const left = Math.max(0, rules.time - (performance.now() - t0) / 1000);
        $('#left').textContent = Math.ceil(left);
        $('#fill').style.transform = `scaleX(${left / rules.time})`;
        $('.trivia').classList.toggle('low', left <= 5);
        if (left <= 0) answer(null, 'time');
      };
      clearInterval(timer); timer = setInterval(tick, 100); tick();
    }

    function broken(n, msg) {
      app.innerHTML = `<section class="panel quiz trivia screen"><p class="verdict bad">${esc(msg)}</p>
        <div class="quiz-foot"><a class="btn btn-ghost btn-sm" href="#/">All events</a><button class="btn btn-sm" id="retry">Try again</button></div></section>`;
      app.querySelector('#retry').addEventListener('click', () => round(n));
    }

    round(0);
  }

  return { intro };
}
