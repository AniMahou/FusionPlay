// Stall team page for the online site: sign in with the stall password, then see players (with phone numbers),
// finished games and every answer with the seconds it took. Data comes from /api/admin/* on the Worker.
const root = document.getElementById('staff');
const KEY = 'animahou-staff';
let pass = sessionStorage.getItem(KEY) || '';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function get(path, raw) {
  const res = await fetch(`/api/admin${path}`, { headers: { 'x-admin': pass } });
  if (res.status === 401) { sessionStorage.removeItem(KEY); pass = ''; throw new Error('Wrong password.'); }
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'The server did not respond.');
  return raw ? res.blob() : res.json();
}

function login(message = '') {
  root.innerHTML = `<form class="card login" id="login"><h1>Stall team</h1><p class="sub">Players, scores and answer times.</p>
    <input type="password" id="pw" placeholder="Stall password" autocomplete="current-password" required>
    <button>Sign in</button><p class="err" id="err">${esc(message)}</p></form>`;
  root.querySelector('#login').addEventListener('submit', async (e) => {
    e.preventDefault(); pass = root.querySelector('#pw').value;
    try { await get('/summary'); sessionStorage.setItem(KEY, pass); show('results'); } catch (ex) { login(ex.message); }
  });
  root.querySelector('#pw').focus();
}

const TABS = { results: 'Finished games', answers: 'Every answer', players: 'Players' };
const NUM = new Set(['score', 'answered', 'answer_seconds', 'seconds', 'points', 'question', 'games', 'best_trivia', 'best_music_solo', 'best_music_pvp']);
const HIDE = new Set(['player_id', 'game_id', 'item']);
const label = (c) => c.replace(/_/g, ' ').replace(/^./, (m) => m.toUpperCase());

async function show(tab, player = '') {
  let summary, rows;
  try { [summary, rows] = await Promise.all([get('/summary'), get(`/${tab}${player ? `?player=${encodeURIComponent(player)}` : ''}`)]); }
  catch (ex) { return login(ex.message); }
  const cols = rows.length ? Object.keys(rows[0]).filter((c) => !HIDE.has(c)) : [];
  root.innerHTML = `
    <h1>Stall team</h1><p class="sub">Answer times count from the moment a question or song starts. Skips and time-outs have no time.</p>
    <div class="stats">
      <div><b>${summary.players}</b><span>Players</span></div><div><b>${summary.games}</b><span>Finished games</span></div>
      <div><b>${summary.answers}</b><span>Answers</span></div><div><b>${summary.avgSeconds ?? '–'} s</b><span>Average answer time</span></div>
    </div>
    <div class="bar">
      <nav class="bar tabs">${Object.entries(TABS).map(([k, v]) => `<button data-tab="${k}"${k === tab ? ' aria-current="true"' : ''}>${v}</button>`).join('')}</nav>
      <span class="grow"></span>
      ${player ? '<button class="ghost" id="all">All players</button>' : ''}
      <button class="ghost" id="csv">Download CSV</button><button class="ghost" id="reload">Refresh</button>
    </div>
    <div class="table-wrap">${rows.length ? `<table><thead><tr>${cols.map((c) => `<th class="${NUM.has(c) ? 'num' : ''}">${label(c)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr class="${tab === 'players' ? 'pick' : ''}" data-player="${esc(r.player_id || '')}">${cols.map((c) => `<td class="${NUM.has(c) ? 'num' : ''}">${esc(r[c])}</td>`).join('')}</tr>`).join('')}</tbody></table>`
      : '<p class="empty">Nothing yet.</p>'}</div>
    ${tab === 'players' ? '<p class="sub" style="margin-top:12px">Click a player to see every answer they gave.</p>' : ''}`;
  root.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => show(b.dataset.tab)));
  root.querySelector('#reload').addEventListener('click', () => show(tab, player));
  root.querySelector('#all')?.addEventListener('click', () => show('answers'));
  if (tab === 'players') root.querySelectorAll('tr.pick').forEach((tr) => tr.addEventListener('click', () => show('answers', tr.dataset.player)));
  root.querySelector('#csv').addEventListener('click', async () => {
    const blob = await get(`/${tab}.csv`, true), a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `stall-${tab}.csv` });
    a.click(); URL.revokeObjectURL(a.href);
  });
}

if (pass) show('results'); else login();
