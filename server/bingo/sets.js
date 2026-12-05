// Anime Bingo answer key: the two poster sets, from server/bingo/data/sets.json (kept out of git, like the other
// answers). The file maps each number on a poster to the anime it shows:
//   { "1": { "1": "Naruto", "2": "Attack on Titan", ... }, "2": { "1": "One Piece", ... } }
// An anime can be its English or romaji title (or a known synonym), or its AniList id as a number when two shows
// share a name. Names are matched against the same anime list as the music quiz, so the dropdown offers them.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { animeList } from '../amq/data.js';
import { normalize } from '../shiritori/matcher.js';

export const SETS_FILE = fileURLToPath(new URL('./data/sets.json', import.meta.url));

/** Every cell as { set_no, n, anime_id, title }, or null when there is no file. Stops on any name it cannot place. */
export function bingoCells() {
  if (!existsSync(SETS_FILE)) return null;
  const sets = JSON.parse(readFileSync(SETS_FILE, 'utf8'));
  const anime = animeList(), byId = new Map(anime.map((a) => [a.id, a]));
  const byName = new Map();
  for (const a of anime) for (const name of new Set([a.title, a.romaji, ...a.alt].filter(Boolean).map(normalize))) {
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(a);
  }
  const cells = [], problems = [];
  for (const [setKey, grid] of Object.entries(sets)) {
    const set_no = Number(setKey);
    if (![1, 2].includes(set_no)) { problems.push(`Set "${setKey}": only sets 1 and 2 exist.`); continue; }
    for (const [numKey, value] of Object.entries(grid)) {
      const n = Number(numKey);
      if (!Number.isInteger(n) || n < 1 || n > 99) { problems.push(`Set ${set_no}, number "${numKey}": use 1 to 99.`); continue; }
      let a = null;
      if (typeof value === 'number') a = byId.get(value) || null;
      else {
        const found = byName.get(normalize(String(value))) || [];
        if (found.length > 1) { problems.push(`Set ${set_no}, number ${n}: "${value}" fits ${found.length} shows (${found.slice(0, 4).map((x) => `${x.id} ${x.title}`).join('; ')}). Put the AniList id instead.`); continue; }
        a = found[0] || null;
      }
      if (!a) { problems.push(`Set ${set_no}, number ${n}: "${value}" is not in the anime list. Check the spelling, or use its AniList id.`); continue; }
      cells.push({ set_no, n, anime_id: a.id, title: a.title });
    }
  }
  if (problems.length) throw new Error(`Bingo sets (${SETS_FILE}):\n${problems.join('\n')}`);
  return cells;
}
