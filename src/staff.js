// Stall team page for the online site: sign in with the stall password. Approvals comes first: every game is paid at
// the desk, and a player's Start waits here until the team accepts it. Then players (with phone numbers), finished games
// and every answer with the seconds it took. Data comes from /api/admin/* on the Worker.
const root = document.getElementById('staff');
const KEY = 'animahou-staff';
let pass = sessionStorage.getItem(KEY) || '';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function get(path, raw, method = 'GET') {
  const res = await fetch(`/api/admin${path}`, { method, headers: { 'x-admin': pass } });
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
    try { await get('/summary'); sessionStorage.setItem(KEY, pass); show('requests'); } catch (ex) { login(ex.message); }
  });
  root.querySelector('#pw').focus();
}

const TABS = { requests: 'Approvals', results: 'Finished games', answers: 'Every answer', players: 'Players' };
const GAME = { trivia: 'Trivia', amq: 'Music quiz', meme: 'Link the Meme', shiritori: 'Shiritori', bingo: 'Bingo' };
const what = (r) => `${GAME[r.event] || r.event}${r.event === 'shiritori' || r.event === 'bingo' ? '' : `, ${r.segment === 'genshin' ? 'Genshin' : 'Anime'}`}${r.mode === 'pvp' ? ', room' : ''}`;
const ago = (ms) => { const m = Math.floor(ms / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`; };
const STATUS = { approved: 'Approved, not started yet', used: 'Played', rejected: 'Rejected', cancelled: 'Cancelled by the player' };
let refresh = 0;

/** Approvals: waiting requests as cards with Accept and Reject, newest decisions below. Refreshes every 3 seconds. */
async function showRequests() {
  clearTimeout(refresh);
  let data;
  try { data = await get('/requests'); } catch (ex) { return login(ex.message); }
  const waiting = data.requests.filter((r) => r.status === 'pending'), rest = data.requests.filter((r) => r.status !== 'pending');
  document.title = waiting.length ? `(${waiting.length}) AniMahou stall team` : 'AniMahou stall team';
  // Keep the page still while someone is pressing a button: only redraw when the list changed.
  const key = JSON.stringify(data.requests.map((r) => [r.id, r.status]));
  if (root.dataset.key !== key || !root.querySelector('.approvals')) {
    root.dataset.key = key;
    root.innerHTML = `
      <h1>Stall team</h1><p class="sub">Accept a game once the player has paid at the desk. Each approval is good for one game.</p>
      ${tabs('requests')}
      <section class="approvals">
        <h2>Waiting <span class="count">${waiting.length}</span></h2>
        ${waiting.length ? `<ul class="req-list">${waiting.map((r) => `<li class="req card" data-id="${r.id}">
            <div class="req-who"><b>${esc(r.username)}</b><span>${esc(r.phone)}${r.email ? ` · ${esc(r.email)}` : ''}</span></div>
            <div class="req-what"><b>${esc(what(r))}</b><span class="ago" data-t="${r.created}">${ago(data.now - r.created)}</span></div>
            <div class="req-act"><button class="ghost" data-act="reject">Reject</button><button data-act="approve">Accept</button></div>
          </li>`).join('')}</ul>` : '<p class="empty card">No one is waiting. New requests show up here by themselves.</p>'}
        <h2>Last 12 hours</h2>
        ${rest.length ? `<div class="table-wrap"><table><thead><tr><th>Player</th><th>Phone</th><th>Game</th><th>Status</th><th>Asked</th></tr></thead><tbody>
          ${rest.map((r) => `<tr><td>${esc(r.username)}</td><td>${esc(r.phone)}</td><td>${esc(what(r))}</td><td class="st-${r.status}">${STATUS[r.status] || r.status}</td><td>${ago(data.now - r.created)}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="empty card">Nothing yet.</p>'}
      </section>`;
    wireTabs();
    root.querySelectorAll('.req [data-act]').forEach((b) => b.addEventListener('click', async () => {
      const li = b.closest('.req');
      li.querySelectorAll('button').forEach((x) => { x.disabled = true; });
      try { await get(`/requests/${li.dataset.id}/${b.dataset.act}`, false, 'POST'); }
      catch (ex) { alert(ex.message); }
      showRequests();
    }));
  } else {
    root.querySelectorAll('.ago').forEach((s) => { s.textContent = ago(data.now - Number(s.dataset.t)); });
  }
  refresh = setTimeout(showRequests, 3000);
}

const tabs = (tab) => `<div class="bar"><nav class="bar tabs">${Object.entries(TABS).map(([k, v]) => `<button data-tab="${k}"${k === tab ? ' aria-current="true"' : ''}>${v}</button>`).join('')}</nav></div>`;
function wireTabs() { root.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => show(b.dataset.tab))); }
const NUM = new Set(['score', 'answered', 'answer_seconds', 'seconds', 'points', 'question', 'games', 'best_trivia', 'best_music_solo', 'best_music_pvp', 'best_meme']);
const HIDE = new Set(['player_id', 'game_id', 'item']);
const label = (c) => c.replace(/_/g, ' ').replace(/^./, (m) => m.toUpperCase());

async function show(tab, player = '') {
  clearTimeout(refresh); delete root.dataset.key;
  if (tab === 'requests') return showRequests();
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

if (pass) show('requests'); else login();
