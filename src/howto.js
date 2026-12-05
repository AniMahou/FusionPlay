// "How it works" for an event page: the full written steps and a short demo that plays like a video, with subtitles.
// The demo is drawn from page elements on a timeline (no video file: sharp text on any phone, nothing to download on
// venue Wi-Fi, and easy to change). Its questions, pictures and names are made up, so no real question leaks.
// One event so far (Trivia); others get a script of the same shape.

const ICON = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>',
  replay: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5V2L7 6l5 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z" fill="currentColor"/></svg>',
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/**
 * A demo player. script: { title, length, scenes: [{ at, chapter, html, update(root, t) }], cues: [{ at, to, text }] }.
 * Times are seconds. Each scene's html is drawn when the playhead enters it; update gets the time inside the scene.
 */
export function demoPlayer(host, esc, script) {
  host.innerHTML = `
    <figure class="dv" aria-label="${esc(script.title)}, a short demo with subtitles">
      <div class="dv-frame">
        <div class="dv-stage" aria-hidden="true"></div>
        <button class="dv-cover" type="button">
          <span class="dv-big">${ICON.play}</span>
          <span class="dv-cover-t">${esc(script.title)}</span>
          <span class="dv-cover-s">${mmss(script.length)} · with subtitles · practice examples, not real questions</span>
        </button>
      </div>
      <p class="dv-sub" aria-live="off">Press play to watch</p>
      <div class="dv-bar">
        <button class="dv-btn" type="button" aria-label="Play">${ICON.play}</button>
        <div class="dv-track" role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0" aria-valuemax="${script.length}" aria-valuenow="0">
          <div class="dv-fill"></div>
          ${script.scenes.filter((s) => s.chapter && s.at > 0).map((s) => `<i class="dv-tick" style="left:${(s.at / script.length) * 100}%"></i>`).join('')}
        </div>
        <span class="dv-time">0:00 / ${mmss(script.length)}</span>
      </div>
      <ol class="dv-chapters">${script.scenes.filter((s) => s.chapter).map((s) => `<li><button type="button" data-at="${s.at}">${esc(s.chapter)}</button></li>`).join('')}</ol>
    </figure>`;
  const $ = (s) => host.querySelector(s);
  const stage = $('.dv-stage'), sub = $('.dv-sub'), btn = $('.dv-btn'), track = $('.dv-track'), fill = $('.dv-fill'), time = $('.dv-time'), cover = $('.dv-cover');
  let t = 0, playing = false, last = 0, sceneIdx = -1, raf = 0;

  const sceneAt = (x) => { let k = 0; script.scenes.forEach((s, i) => { if (s.at <= x) k = i; }); return k; };
  function draw() {
    const k = sceneAt(t), s = script.scenes[k];
    if (k !== sceneIdx) { sceneIdx = k; stage.innerHTML = s.html; stage.dataset.scene = k; }
    s.update?.(stage, t - s.at);
    const cue = script.cues.find((c) => t >= c.at && t < c.to);
    sub.textContent = cue ? cue.text : t >= script.length - 0.05 ? 'The end. Press the round arrow to watch again.' : '';
    fill.style.transform = `scaleX(${t / script.length})`;
    track.setAttribute('aria-valuenow', Math.round(t));
    time.textContent = `${mmss(t)} / ${mmss(script.length)}`;
    const chapter = script.scenes.filter((x) => x.chapter && x.at <= t).pop();
    host.querySelectorAll('.dv-chapters button').forEach((b) => b.toggleAttribute('aria-current', +b.dataset.at === chapter?.at));
  }
  function setPlaying(on) {
    playing = on;
    btn.innerHTML = on ? ICON.pause : t >= script.length ? ICON.replay : ICON.play;
    btn.setAttribute('aria-label', on ? 'Pause' : t >= script.length ? 'Play again' : 'Play');
    host.querySelector('.dv').classList.toggle('is-playing', on);
    cover.hidden = true;
    if (on) { last = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); }
  }
  function loop(now) {
    if (!host.isConnected) return;                    // the page moved on: stop quietly
    if (!playing) return;
    t = clamp(t + (now - last) / 1000, 0, script.length); last = now;
    draw();
    if (t >= script.length) { setPlaying(false); return; }
    raf = requestAnimationFrame(loop);
  }
  const seek = (x) => { t = clamp(x, 0, script.length - 0.01); sceneIdx = -1; draw(); cover.hidden = true; };
  const toggle = () => { if (t >= script.length) { t = 0; sceneIdx = -1; } setPlaying(!playing); };

  cover.addEventListener('click', () => { t = 0; sceneIdx = -1; draw(); setPlaying(true); });
  btn.addEventListener('click', toggle);
  stage.parentElement.addEventListener('click', (e) => { if (!e.target.closest('.dv-cover')) toggle(); });
  const fromPointer = (e) => { const r = track.getBoundingClientRect(); seek(((e.clientX - r.left) / r.width) * script.length); };
  track.addEventListener('pointerdown', (e) => { fromPointer(e); track.setPointerCapture(e.pointerId); });
  track.addEventListener('pointermove', (e) => { if (track.hasPointerCapture(e.pointerId)) fromPointer(e); });
  track.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); seek(t + (e.key === 'ArrowRight' ? 5 : -5)); }
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); }
  });
  host.querySelectorAll('.dv-chapters button').forEach((b) => b.addEventListener('click', () => { seek(+b.dataset.at); if (!playing) setPlaying(true); }));
  document.addEventListener('visibilitychange', () => { if (document.hidden && playing) setPlaying(false); });
  // The demo screen is drawn at 320 × 420 and scaled to the frame, so it looks the same on every phone.
  const frame = stage.parentElement;
  new ResizeObserver(() => { stage.style.transform = `scale(${frame.clientWidth / 320})`; }).observe(frame);
  draw();
  sub.textContent = 'Press play to watch';
}

/* ---------- Trivia ---------- */

// Made-up practice questions. The real ones are never shown before a game.
const PIC = {
  scene: `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Practice picture"><defs><linearGradient id="dvs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2B4C7E"/><stop offset=".6" stop-color="#E9A07A"/><stop offset="1" stop-color="#F6D3A8"/></linearGradient></defs>
    <rect width="320" height="180" fill="url(#dvs)"/><circle cx="232" cy="92" r="26" fill="#FFE7B8"/><path d="M0 140 Q60 100 120 130 T240 120 T320 128 V180 H0Z" fill="#3E5B4A"/>
    <path d="M0 158 Q80 132 160 152 T320 146 V180 H0Z" fill="#2A3F33"/><rect x="66" y="96" width="10" height="44" fill="#1E2B25"/><path d="M60 98 L71 80 L82 98Z" fill="#1E2B25"/>
    <g fill="#fff" opacity=".8"><circle cx="40" cy="30" r="1.6"/><circle cx="96" cy="18" r="1.2"/><circle cx="150" cy="40" r="1.4"/><circle cx="280" cy="24" r="1.2"/></g></svg>`,
  silhouette: `<svg viewBox="0 0 320 180" role="img" aria-label="Practice silhouette"><rect width="320" height="180" fill="#F4F3F1"/>
    <path d="M160 34 l-14 10 l-12 -8 l4 16 l-14 2 l12 10 c-2 14 6 26 24 28 c18 -2 26 -14 24 -28 l12 -10 l-14 -2 l4 -16 l-12 8z" fill="#1D2B2A"/>
    <path d="M118 180 c4 -44 18 -66 42 -70 c24 4 38 26 42 70z" fill="#1D2B2A"/><path d="M128 120 L92 176 L124 168z M192 120 L228 176 L196 168z" fill="#1D2B2A"/></svg>`,
  symbol: `<svg viewBox="0 0 320 180" role="img" aria-label="Practice symbol"><rect width="320" height="180" fill="#F4F3F1"/>
    <circle cx="160" cy="90" r="58" fill="none" stroke="#CC3A58" stroke-width="8"/><path d="M160 46 L171 78 L205 78 L178 98 L188 130 L160 111 L132 130 L142 98 L115 78 L149 78Z" fill="#1D2B2A"/></svg>`,
  gem: `<svg viewBox="0 0 320 180" role="img" aria-label="Practice item"><rect width="320" height="180" fill="#F4F3F1"/>
    <path d="M160 36 L206 76 L160 148 L114 76Z" fill="#5B8FD1"/><path d="M160 36 L206 76 H114Z" fill="#9CC2F0"/><path d="M160 148 L183 76 H137Z" fill="#3F6FB0"/></svg>`,
  creature: `<svg viewBox="0 0 320 180" role="img" aria-label="Practice creature"><rect width="320" height="180" fill="#F4F3F1"/>
    <path d="M100 150 C96 90 130 50 160 50 C190 50 224 90 220 150 Z" fill="#6E8F5A"/><circle cx="142" cy="96" r="9" fill="#fff"/><circle cx="178" cy="96" r="9" fill="#fff"/>
    <circle cx="144" cy="98" r="4" fill="#1D2B2A"/><circle cx="180" cy="98" r="4" fill="#1D2B2A"/><path d="M146 124 Q160 134 174 124" stroke="#1D2B2A" stroke-width="4" fill="none"/></svg>`,
};
const PRACTICE = {
  anime: [
    { prompt: 'Which anime is this?', media: PIC.scene, options: ['Paper Comet', 'Lanterns of Aoyama', 'Iron Koi', 'Cloud Bakery'] },
    { prompt: 'Who said this?', quote: 'I never lose the same fight twice.', options: ['Rin Hayase', 'Doctor Kuro', 'Mika Tsukishiro', 'Old Teppei'] },
    { prompt: 'Whose silhouette is this?', media: PIC.silhouette, options: ['Sora Kageyama', 'Captain Ibuki', 'Noa Shirane', 'The Ash Prince'] },
    { prompt: 'Which anime is this symbol from?', media: PIC.symbol, options: ['Star Guild Academy', 'Red Orbit', 'Moonlit Forge', 'Seven Lamps'] },
  ],
  genshin: [
    { prompt: 'Name this location.', media: PIC.scene, options: ['Windward Cliffs', 'Amber Harbor', 'Lumen Steps', 'Glass Dunes'] },
    { prompt: 'Name this item.', media: PIC.gem, options: ['Tidewater Prism', 'Frost Lantern', 'Skyward Pebble', 'Dawn Shard'] },
    { prompt: 'Whose silhouette is this?', media: PIC.silhouette, options: ['Sora Kageyama', 'Captain Ibuki', 'Noa Shirane', 'The Ash Prince'] },
    { prompt: 'Name this boss or creature.', media: PIC.creature, options: ['Mossback Slime', 'Stone Warden', 'Gale Hound', 'Mire Lord'] },
  ],
};
const L = ['A', 'B', 'C', 'D'];

/** The question screen of the demo, close to the real one. */
const questionHtml = (side, n, q, note) => `
  <div class="dv-screen dv-q">
    <div class="dv-top"><span>Trivia, ${side}</span><span class="dv-pill">${n} / 25</span></div>
    <div class="dv-clock"><span>${q.prompt}</span><b class="dv-left">13</b></div>
    <div class="dv-timer"><i class="dv-tfill"></i></div>
    ${q.media ? `<div class="dv-media">${q.media}</div>` : ''}
    ${q.quote ? `<blockquote class="dv-quote">“${q.quote}”</blockquote>` : ''}
    <ul class="dv-opts">${q.options.map((o, k) => `<li class="dv-opt" data-k="${k}"><b>${L[k]}</b>${o}</li>`).join('')}</ul>
    <div class="dv-foot"><span class="dv-verdict"></span><span class="dv-skip">Skip</span></div>
    ${note ? `<p class="dv-note" hidden>${note}</p>` : ''}
  </div>`;

/** Runs a question: the clock counts from 13 (or from `from` at `speed`), a tap lands at `tapAt` on option k or 'skip'. */
function questionUpdate({ tapAt = null, k = null, from = 13, speed = 1, noteAt = null }) {
  return (root, t) => {
    const left = Math.max(0, from - t * speed), done = tapAt !== null && t >= tapAt;
    const timeUp = left <= 0 && !done;
    const shown = done ? Math.max(0, from - tapAt * speed) : left;
    root.querySelector('.dv-left').textContent = timeUp ? '' : Math.ceil(shown);
    root.querySelector('.dv-tfill').style.transform = `scaleX(${shown / 13})`;
    root.querySelector('.dv-q').classList.toggle('low', !done && left <= 5 && left > 0);
    root.querySelectorAll('.dv-opt').forEach((o) => {
      o.classList.toggle('picked', done && +o.dataset.k === k);
      o.classList.toggle('tap', tapAt !== null && k !== 'skip' && +o.dataset.k === k && t >= tapAt - 0.5 && t < tapAt + 0.3);
      o.classList.toggle('off', done || timeUp);
    });
    const skip = root.querySelector('.dv-skip');
    skip.classList.toggle('tap', k === 'skip' && t >= tapAt - 0.5 && t < tapAt + 0.3);
    skip.classList.toggle('off', done || timeUp);
    root.querySelector('.dv-verdict').textContent = timeUp ? 'Time up' : done ? (k === 'skip' ? 'Skipped' : 'Answer saved') : '';
    const note = root.querySelector('.dv-note');
    if (note) note.hidden = noteAt === null || t < noteAt;
  };
}

export function triviaDemo(segment) {
  const side = segment === 'genshin' ? 'Genshin' : 'Anime', qs = PRACTICE[segment === 'genshin' ? 'genshin' : 'anime'];
  const type = (text, t, start, rate = 14) => text.slice(0, clamp(Math.floor((t - start) * rate), 0, text.length));
  const scenes = [
    { at: 0, chapter: 'Start', html: `
        <div class="dv-screen dv-title"><span class="dv-kicker">How it works</span><h3>Trivia Quiz</h3>
          <ul class="dv-facts"><li><b>25</b> questions</li><li><b>13</b> seconds each</li><li><b>+10</b> right · <b>−5</b> wrong · <b>0</b> skip</li></ul>
          <span class="dv-tag">Practice examples, not real questions</span></div>` },
    { at: 5, chapter: 'Log in', html: `
        <div class="dv-screen dv-login"><div class="dv-hud"><span>AniMahou</span><span class="dv-hbtn">Log in</span></div>
          <div class="dv-sheet"><h4>Your account</h4>
            <label>Username<span class="dv-in" data-f="u"></span></label>
            <label>Email<span class="dv-in" data-f="e"></span></label>
            <label>Phone number<span class="dv-in" data-f="p"></span></label>
            <span class="dv-cta">Sign up</span></div></div>`,
      update(root, t) {
        root.querySelector('.dv-hbtn').classList.toggle('tap', t > 0.4 && t < 1.3);
        root.querySelector('.dv-sheet').classList.toggle('on', t > 1.2);
        root.querySelector('[data-f=u]').textContent = type('hana_07', t, 1.8);
        root.querySelector('[data-f=e]').textContent = type('hana@example.com', t, 2.6, 18);
        root.querySelector('[data-f=p]').textContent = type('01712 345678', t, 3.7, 16);
        root.querySelector('.dv-cta').classList.toggle('tap', t > 5 && t < 5.8);
        root.querySelector('.dv-hbtn').textContent = t > 5.8 ? 'hana_07' : 'Log in';
        root.querySelector('.dv-sheet').classList.toggle('on', t > 1.2 && t < 5.9);
      } },
    { at: 12, chapter: 'Pay and start', html: `
        <div class="dv-screen dv-pay"><div class="dv-top"><span>Trivia, ${side}</span></div><span class="dv-cta dv-start">Start</span>
          <div class="dv-sheet dv-wait"><i class="dv-dot"></i><h4 class="dv-wt">Waiting for the stall team</h4><p class="dv-wp">Pay at the stall desk. Keep this page open.</p>
            <div class="dv-row"><span class="dv-ghost">Cancel</span><span class="dv-cta dv-now" hidden>Start now</span></div></div></div>`,
      update(root, t) {
        root.querySelector('.dv-start').classList.toggle('tap', t > 0.5 && t < 1.3);
        const wait = root.querySelector('.dv-wait'), ok = t > 4.6;
        wait.classList.toggle('on', t > 1.3);
        wait.classList.toggle('ok', ok);
        root.querySelector('.dv-wt').textContent = ok ? 'Approved' : 'Waiting for the stall team';
        root.querySelector('.dv-wp').textContent = ok ? 'You are good to go. Press Start now when you are ready.' : 'Pay at the stall desk. Keep this page open.';
        root.querySelector('.dv-now').hidden = !ok;
        root.querySelector('.dv-ghost').textContent = ok ? 'Not now' : 'Cancel';
        root.querySelector('.dv-now').classList.toggle('tap', t > 6.6 && t < 7.4);
      } },
    { at: 20, chapter: 'Answer', html: questionHtml(side, 1, qs[0], 'If B is right: <b>+10</b>'), update: questionUpdate({ tapAt: 3.6, k: 1, noteAt: 4.4 }) },
    { at: 29, html: questionHtml(side, 2, qs[1], 'If C is wrong: <b>−5</b>'), update: questionUpdate({ tapAt: 2.8, k: 2, noteAt: 3.6 }) },
    { at: 36, chapter: 'Skip and time-up', html: questionHtml(side, 3, qs[2], 'Skip: <b>0</b>'), update: questionUpdate({ tapAt: 2.6, k: 'skip', noteAt: 3.2 }) },
    { at: 42, html: questionHtml(side, 4, qs[3], 'No answer: <b>0</b>'), update: questionUpdate({ from: 5, speed: 1.1, noteAt: 4.8 }) },
    { at: 48, chapter: 'Score', html: `
        <div class="dv-screen dv-score"><span class="dv-kicker">Trivia, ${side}</span><h4>Thanks for playing, hana_07</h4><span class="dv-small">Your score</span><b class="dv-big-n">0</b>
          <ul class="dv-sum"><li><span>18 right × +10</span><b>+180</b></li><li><span>3 wrong × −5</span><b>−15</b></li><li><span>4 skipped or time up</span><b>0</b></li></ul></div>`,
      update(root, t) {
        root.querySelector('.dv-big-n').textContent = Math.round(165 * clamp(t / 1.6, 0, 1));
        root.querySelectorAll('.dv-sum li').forEach((li, i) => li.classList.toggle('on', t > 2 + i * 0.9));
      } },
    { at: 55, chapter: 'Leaderboard', html: `
        <div class="dv-screen dv-board"><h4>Live leaderboard</h4>
          <ol>${[['Kaede.s', 210, '31.4 s'], ['riku_09', 165, '48.2 s'], ['hana_07', 165, '52.9 s'], ['mochi', 140, '40.1 s'], ['tenma', 95, '61.0 s']]
            .map(([n, s, sec], i) => `<li class="${n === 'hana_07' ? 'you' : ''}${n === 'riku_09' || n === 'hana_07' ? ' tie' : ''}"><span>${i + 1}</span><span>${n}</span><small>${sec}</small><b>${s}</b></li>`).join('')}</ol>
          <p class="dv-note dv-tie" hidden>Same score: less total answer time ranks higher</p></div>`,
      update(root, t) {
        root.querySelectorAll('.dv-board li').forEach((li, i) => li.classList.toggle('on', t > i * 0.25));
        root.querySelector('.dv-board').classList.toggle('show-tie', t > 3);
        root.querySelector('.dv-tie').hidden = t < 3;
      } },
  ];
  const cues = [
    { at: 0.3, to: 5, text: 'This is how a Trivia game works. The questions here are only examples.' },
    { at: 5, to: 8.6, text: 'First, tap Log in at the top right. New here? Sign up once with a username, email and phone.' },
    { at: 8.6, to: 12, text: 'Next time, just log in with your username or email.' },
    { at: 12, to: 16.4, text: 'Press Start, then pay at the stall desk. Keep the page open while you wait.' },
    { at: 16.4, to: 20, text: 'When the team accepts it, press Start now. One payment is one game.' },
    { at: 20, to: 24.3, text: `Each question has 13 seconds. Tap one of the four answers.` },
    { at: 24.3, to: 29, text: 'You are not told if it was right. Every right answer is worth 10 points.' },
    { at: 29, to: 32.6, text: 'A wrong answer takes 5 points away.' },
    { at: 32.6, to: 36, text: 'So guess only if you are fairly sure.' },
    { at: 36, to: 42, text: 'Not sure? Tap Skip. A skip scores 0, and the next question comes by itself.' },
    { at: 42, to: 48, text: 'If the clock runs out, it counts as no answer (0), and the game moves on.' },
    { at: 48, to: 51.5, text: 'After 25 questions you see your score.' },
    { at: 51.5, to: 55, text: '18 right is 180, minus 15 for 3 wrong: 165 points.' },
    { at: 55, to: 58.2, text: 'Your best game goes on the live leaderboard for this side.' },
    { at: 58.2, to: 62, text: 'Same score? The player who took less time answering ranks higher.' },
  ];
  return { title: 'How Trivia works', length: 62, scenes, cues };
}

/** The written steps for Trivia, beside the demo. */
export function triviaGuide(esc, segment, rules, count) {
  const kinds = segment === 'genshin'
    ? 'name a location, an item, a boss or creature, or whose silhouette or talent is shown'
    : 'name the anime from a picture or a symbol, or the character from a silhouette or a quote';
  const n = Math.min(rules.rounds, count || rules.rounds);
  return `
    <ol class="guide-steps">
      <li><b>Log in.</b> Tap <i>Log in</i> at the top right. The first time, sign up with a username, email and phone number. After that, log in with your username or email.</li>
      <li><b>Pay and start.</b> Press <i>Start</i>, then pay at the stall desk. Keep the page open; when the team accepts, press <i>Start now</i>. One payment is one game.</li>
      <li><b>Answer.</b> ${n} questions, one at a time: ${esc(kinds)}. Each has <b>${rules.time} seconds</b>. Tap one of four answers or <i>Skip</i>. When the clock runs out it counts as no answer, and the next question comes by itself.</li>
      <li><b>No hints during the game.</b> You are not told which answers were right. Your score shows at the end.</li>
    </ol>
    <h3 class="guide-h">Points</h3>
    <table class="guide-points">
      <tbody>
        <tr><td>Right answer</td><td><b>+${rules.right}</b></td></tr>
        <tr><td>Wrong answer</td><td><b>${rules.wrong}</b></td></tr>
        <tr><td>Skip or time up</td><td><b>0</b></td></tr>
      </tbody>
    </table>
    <p class="guide-eg">Example: 18 right, 3 wrong and 4 skipped is 180 − 15 = <b>165</b>. The best possible score is ${n * rules.right}.</p>
    <h3 class="guide-h">Leaderboard</h3>
    <p class="guide-p">Your best game on this side (${segment === 'genshin' ? 'Genshin' : 'Anime'}) counts. If two players have the same score, the one who took less time answering ranks higher. You can pay and play again to beat your score.</p>`;
}
