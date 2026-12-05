// Link the Meme, solo. 20 meme pictures and 15 captions: each caption belongs to one picture, 5 pictures have none.
// Drag a caption onto a picture (or tap the caption, then tap the picture), then submit. Five minutes, then the page
// submits by itself. +10 for each caption on its own meme, −5 for one on the wrong meme or a dummy, 0 if left over.
// The server keeps the answers; the player only sees the final score on the thank-you screen.
import { api, approval, doneTicket, ensurePlayer, liveBoard, signup, thanks } from './players.js';

const SIDE = { anime: 'Anime', genshin: 'Genshin' };
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function createMeme({ app, esc, stopMusic, setCleanup }) {
  const call = (url, body) => api(`/api/meme${url}`, body);

  /** Play card (sign-up, rules, Start) and the live leaderboard, inside the event page. */
  async function intro(host, segment, boardHost) {
    let info;
    try { info = await call('/info'); } catch (e) { host.innerHTML = `<p class="hint err">${esc(e.message)}</p>`; return; }
    const { rules } = info, c = info.counts[segment] || { clues: 0 }, ready = c.clues >= 2;
    const clues = Math.min(rules.clues, c.clues), pics = clues + Math.min(rules.dummies, c.dummies);
    host.innerHTML = `
      <h2 class="display">How it works</h2>
      <ul class="facts amq-rules">
        <li>${ready ? `${pics} memes and ${clues} captions, ${rules.time / 60} minutes` : 'No memes added yet'}</li>
        <li>Drag each caption onto its meme, or tap a caption, then the meme</li>
        <li>${pics - clues} memes have no caption</li>
        <li><span class="pts-row"><b>+${rules.right}</b> right <b>${rules.wrong}</b> wrong <b>0</b> left over</span></li>
      </ul>
      <div id="signup"></div>
      <p class="hint err" id="mm-error" hidden></p>
      <div class="form-foot"><button class="btn" id="mm-go" ${ready ? '' : 'disabled'}>${ready ? 'Start' : 'Memes coming soon'}</button></div>`;
    signup(host.querySelector('#signup'), esc);
    if (boardHost) setCleanup(liveBoard(boardHost, esc, { event: 'meme', segment }));
    host.querySelector('#mm-go').addEventListener('click', async (e) => {
      const btn = e.currentTarget, err = host.querySelector('#mm-error');
      btn.disabled = true; err.hidden = true;
      try { await ensurePlayer(host, esc); } catch { btn.disabled = false; return; }
      try {
        // Paid at the desk: the stall team approves this game first, then it starts with that approval.
        const ticket = await approval(esc, { event: 'meme', segment, mode: 'solo', label: `Link the Meme, ${segment === 'genshin' ? 'Genshin' : 'Anime'}` });
        await play(segment, ticket);
      } catch (ex) {
        if (ex.status === 403) doneTicket('meme', 'solo');
        btn.disabled = false; if (ex.quiet) return; err.textContent = ex.message; err.hidden = false;
        if (ex.status === 401) signup(host.querySelector('#signup'), esc);
      }
    });
  }

  async function play(segment, ticket) {
    const game = await call('/games', { segment, ticket });
    doneTicket('meme', 'solo');
    stopMusic();
    document.body.dataset.screen = 'quiz';
    const t0 = performance.now(), total = game.time;
    const at = new Array(game.clues.length).fill(-1);    // clue -> picture index, or -1 while in the tray
    const times = {};                                     // clue -> ms since the start when it was last dropped
    let selected = -1, timer = 0, sending = false, alive = true, confirmLeft = false;

    app.innerHTML = `
      <section class="panel quiz meme screen">
        <div class="quiz-top"><span class="who">Link the Meme, ${SIDE[segment]}</span><span class="count" id="placed"></span></div>
        <div class="amq-clock" role="timer" aria-live="off"><span>Drag each caption onto its meme</span><b id="left">${mmss(total)}</b></div>
        <div class="timer-track"><div class="timer-fill" id="fill"></div></div>
        <div class="meme-tray" id="tray" aria-label="Captions"></div>
        <ol class="meme-grid">${game.images.map((src, s) => `
          <li class="meme-card" data-slot="${s}">
            <button class="meme-pic" type="button" aria-label="Meme ${s + 1}, enlarge"><img src="${esc(src)}" alt="Meme ${s + 1}" draggable="false" loading="${s < 6 ? 'eager' : 'lazy'}"><span class="meme-n">${s + 1}</span></button>
            <div class="meme-drop" data-slot="${s}"><span class="meme-hint">Drop a caption here</span></div>
          </li>`).join('')}
        </ol>
        <div class="quiz-foot"><p class="verdict" aria-live="polite"></p><button class="btn btn-sm" id="submit">Submit</button></div>
      </section>
      <dialog class="meme-zoom" id="zoom"><img alt=""><button class="btn btn-sm btn-ghost" type="button" id="zoom-close">Close</button></dialog>`;
    window.scrollTo(0, 0);
    // The "now tap the meme" bar is pinned to the screen, so it lives on <body>, outside the animated card.
    const bar = document.createElement('div');
    bar.className = 'meme-placing'; bar.hidden = true;
    bar.innerHTML = '<span></span><button type="button" class="btn btn-ghost btn-sm">Cancel</button>';
    document.body.appendChild(bar);
    bar.querySelector('button').addEventListener('click', () => { selected = -1; render(); });
    const $ = (s) => app.querySelector(s), tray = $('#tray'), verdict = $('.verdict'), zoom = $('#zoom');

    const chip = (c) => `<button type="button" class="clue${selected === c ? ' selected' : ''}" data-clue="${c}">${esc(game.clues[c])}</button>`;
    function render() {
      const left = at.map((s, c) => (s < 0 ? c : -1)).filter((c) => c >= 0);
      tray.innerHTML = left.length ? left.map(chip).join('') : '<p class="meme-empty">All captions placed. Check them, then submit.</p>';
      app.querySelectorAll('.meme-drop').forEach((d) => {
        const c = at.indexOf(+d.dataset.slot);
        d.classList.toggle('filled', c >= 0);
        d.innerHTML = c >= 0 ? chip(c) : '<span class="meme-hint">Drop a caption here</span>';
      });
      app.querySelectorAll('.meme-card').forEach((card) => card.classList.toggle('target', selected >= 0));
      bar.hidden = selected < 0;
      if (selected >= 0) bar.querySelector('span').textContent = `Now tap the meme for: ${game.clues[selected]}`;
      $('#placed').textContent = `${at.filter((s) => s >= 0).length} / ${at.length} placed`;
      if (confirmLeft) { confirmLeft = false; $('#submit').textContent = 'Submit'; verdict.textContent = ''; }
    }

    /** Put clue c on picture s (s = -1: back to the tray). A caption already there goes where c came from. */
    function place(c, s) {
      const from = at[c];
      if (s >= 0) {
        const other = at.indexOf(s);
        if (other >= 0 && other !== c) at[other] = from;
        times[c] = Math.round(performance.now() - t0);
      }
      at[c] = s;
      selected = -1;
      render();
    }

    // Tap: pick a caption, then tap a meme (or the tray) to put it there. Tapping a meme with nothing picked enlarges it.
    app.querySelector('.meme').addEventListener('click', (e) => {
      if (dragged) { dragged = false; return; }
      const clue = e.target.closest('.clue');
      if (clue) { const c = +clue.dataset.clue; selected = selected === c ? -1 : c; render(); return; }
      const card = e.target.closest('.meme-card');
      if (card && selected >= 0) { place(selected, +card.dataset.slot); return; }
      if (e.target.closest('.meme-tray') && selected >= 0) { place(selected, -1); return; }
      const pic = e.target.closest('.meme-pic');
      if (pic) { zoom.querySelector('img').src = pic.querySelector('img').src; zoom.showModal(); }
    });
    zoom.addEventListener('click', (e) => { if (e.target === zoom || e.target.id === 'zoom-close') zoom.close(); });

    // Drag with a finger or the mouse. The caption follows the pointer; the page scrolls near the top and bottom edges.
    let drag = null, dragged = false, scrollV = 0, raf = 0;
    const edgeScroll = () => { if (!drag) { raf = 0; return; } if (scrollV) scrollBy(0, scrollV); raf = requestAnimationFrame(edgeScroll); };
    // The meme (its index) or the tray (-1) under the pointer, or null. The ghost has pointer-events: none.
    const hit = (x, y) => {
      const el = document.elementFromPoint(x, y);
      const card = el?.closest('.meme-card');
      return card ? +card.dataset.slot : el?.closest('.meme-tray') ? -1 : null;
    };
    app.addEventListener('pointerdown', (e) => {
      const clue = e.target.closest('.clue');
      if (!clue || e.button > 0) return;
      // On a touch screen a quick swipe scrolls the page; holding the caption for a moment picks it up.
      const touch = e.pointerType === 'touch';
      drag = { c: +clue.dataset.clue, el: clue, x: e.clientX, y: e.clientY, moving: false, ghost: null, over: null, id: e.pointerId, armed: !touch };
      if (touch) drag.hold = setTimeout(() => { if (drag) { drag.armed = true; clue.classList.add('armed'); navigator.vibrate?.(15); } }, 220);
    });
    // Once a caption is picked up, the finger moves it instead of scrolling.
    const onTouchMove = (e) => { if (drag?.armed) e.preventDefault(); };
    addEventListener('touchmove', onTouchMove, { passive: false });
    const onMove = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moving) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
        if (!drag.armed) { clearTimeout(drag.hold); drag = null; return; }   // a scroll, not a drag
        drag.moving = true;
        const r = drag.el.getBoundingClientRect();
        drag.dx = drag.x - r.left; drag.dy = drag.y - r.top;
        drag.ghost = drag.el.cloneNode(true);
        drag.ghost.className = 'clue ghost';
        drag.ghost.style.width = `${Math.min(r.width, 300)}px`;
        document.body.appendChild(drag.ghost);
        drag.el.classList.add('lifted');
        document.body.classList.add('dragging');
        if (!raf) raf = requestAnimationFrame(edgeScroll);
      }
      e.preventDefault();
      drag.ghost.style.transform = `translate(${e.clientX - drag.dx}px, ${e.clientY - drag.dy}px)`;
      scrollV = e.clientY < 90 ? -14 : e.clientY > innerHeight - 90 ? 14 : 0;
      const over = hit(e.clientX, e.clientY);
      if (over !== drag.over) {
        app.querySelectorAll('.meme-card.over, .meme-tray.over').forEach((n) => n.classList.remove('over'));
        if (over >= 0) app.querySelector(`.meme-card[data-slot="${over}"]`)?.classList.add('over');
        else if (over === -1) tray.classList.add('over');
        drag.over = over;
      }
    };
    const onUp = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag; drag = null; scrollV = 0;
      clearTimeout(d.hold); d.el.classList.remove('armed');
      if (!d.moving) return;   // a tap: the click handler picks the caption
      dragged = true; setTimeout(() => { dragged = false; }, 0);
      d.ghost.remove(); document.body.classList.remove('dragging');
      app.querySelectorAll('.over').forEach((n) => n.classList.remove('over'));
      const to = e.type === 'pointercancel' ? null : hit(e.clientX, e.clientY);
      if (to === null) { d.el.classList.remove('lifted'); return; }
      place(d.c, to);
    };
    addEventListener('pointermove', onMove, { passive: false });
    addEventListener('pointerup', onUp);
    addEventListener('pointercancel', onUp);

    const stop = () => {
      alive = false; clearInterval(timer); bar.remove(); cancelAnimationFrame(raf); drag?.ghost?.remove(); document.body.classList.remove('dragging');
      removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); removeEventListener('pointercancel', onUp); removeEventListener('touchmove', onTouchMove);
    };
    setCleanup(stop);

    async function submit(auto) {
      if (sending) return;
      const left = at.filter((s) => s < 0).length;
      if (!auto && left && !confirmLeft) {
        confirmLeft = true;
        $('#submit').textContent = 'Submit anyway';
        verdict.textContent = `${left} caption${left > 1 ? 's' : ''} still in the tray. They score 0.`;
        return;
      }
      sending = true; clearInterval(timer);
      $('#submit').disabled = true;
      verdict.className = 'verdict'; verdict.textContent = auto ? 'Time up. Sending your answers' : 'Sending your answers';
      const pairs = at.map((s, c) => [s, c]).filter(([s]) => s >= 0);
      let r;
      for (let k = 0; k < 3 && !r; k++) {
        try { r = await call(`/games/${game.id}/submit`, { pairs, times }); }
        catch (ex) {
          if (ex.status && ex.status < 500) { r = { error: ex.message }; break; }
          await new Promise((ok) => setTimeout(ok, 800));
        }
      }
      if (!alive) return;
      if (!r || r.error) {
        sending = false; $('#submit').disabled = false;
        verdict.className = 'verdict bad'; verdict.textContent = r?.error || 'Could not send. Check the connection and press Submit again.';
        return;
      }
      stop();
      thanks(app, esc, { event: 'meme', segment, label: `Link the Meme, ${SIDE[segment]}`, score: r.score ?? 0, setCleanup, again: () => dispatchEvent(new HashChangeEvent('hashchange')) });
    }
    $('#submit').addEventListener('click', () => submit(false));

    const tick = () => {
      const left = Math.max(0, total - (performance.now() - t0) / 1000);
      $('#left').textContent = mmss(Math.ceil(left));
      $('#fill').style.transform = `scaleX(${left / total})`;
      $('.meme').classList.toggle('low', left <= 30);
      if (left <= 0) submit(true);
    };
    render();
    timer = setInterval(tick, 250); tick();
  }

  return { intro };
}
