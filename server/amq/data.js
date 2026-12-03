// Anime Music Quiz data: the answer list (AniList titles, already stored for Shiritori) and the imported tracks.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { normalize } from '../shiritori/matcher.js';

export const AMQ_DIR = process.env.AMQ_DIR || fileURLToPath(new URL('./data/', import.meta.url));
export const TRACKS_FILE = `${AMQ_DIR.replace(/\/$/, '')}/tracks.json`;
export const SEGMENTS = ['anime', 'genshin'];

let list = null;
/** Anime titles, most popular first. Ids are AniList ids. */
export function animeList() {
  if (list) return list;
  const seed = fileURLToPath(new URL('../seed/shiritori.json', import.meta.url));
  list = JSON.parse(readFileSync(seed, 'utf8')).anime.sort((a, b) => b.pop - a.pop).map((a) => {
    const title = a.english || a.romaji;
    // Latin-script spellings only: nobody types the others at the stall.
    const alt = [...new Set([a.romaji, a.english, ...a.synonyms].filter((s) => s && s !== title && /^[\x20-ɏ’“”–—★☆♪]+$/.test(s)))];
    return { id: a.id, title, alt, romaji: a.romaji };
  });
  return list;
}

/** Seasons and parts of one show count as the same answer: "X Season 2" and "X" share a key. */
export function franchise(title) {
  let t = normalize(title), before;
  do {
    before = t;
    t = t.replace(/ (the )?final (season|chapters?)\b.*$/, '').replace(/ (season|part|cour) (\d+|ii|iii|iv)\b.*$/, '')
      .replace(/ \d+(st|nd|rd|th) season\b.*$/, '').replace(/ (ii|iii|iv|2|3|4|5)$/, '').trim();
  } while (t !== before && t);
  return t || before;
}
// "Fullmetal Alchemist: Brotherhood" also answers to "Fullmetal Alchemist": the part before the colon counts as well.
export const keysOf = (a) => new Set([a.title, a.romaji].filter(Boolean).flatMap((t) => {
  const head = franchise(t.split(':')[0]);
  return [franchise(t), ...(t.includes(':') && head.length >= 4 ? [head] : [])];
}));
export function sameShow(a, b) {
  if (a.id === b.id) return true;
  const kb = keysOf(b);
  return [...keysOf(a)].some((k) => kb.has(k));
}

/** { anime: [{ file, answer, animeId, start }], genshin: [...] }. Read on each use so an import needs no restart. */
export function tracks() {
  const empty = { anime: [], genshin: [] };
  if (!existsSync(TRACKS_FILE)) return empty;
  try { return { ...empty, ...JSON.parse(readFileSync(TRACKS_FILE, 'utf8')) }; } catch (e) { console.warn('[amq] tracks.json is unreadable:', e.message); return empty; }
}
