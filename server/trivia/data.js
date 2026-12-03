// Trivia Quiz questions on this computer. They come from a spreadsheet via scripts/import-trivia.mjs
// and stay out of git, like the music quiz songs: server/trivia/data/questions.json plus the pictures in img/.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const TRIVIA_DIR = (process.env.TRIVIA_DIR || fileURLToPath(new URL('./data/', import.meta.url))).replace(/\/$/, '');
export const QUESTIONS_FILE = `${TRIVIA_DIR}/questions.json`;
export const IMG_DIR = `${TRIVIA_DIR}/img`;

/**
 * [{ id, segment, set, kind, prompt, quote, image, answer, wrong: [3] }]
 * Read on each use, so an import needs no restart.
 */
export function questions() {
  if (!existsSync(QUESTIONS_FILE)) return [];
  try { return JSON.parse(readFileSync(QUESTIONS_FILE, 'utf8')).filter((q) => q.answer && q.wrong?.length >= 3); }
  catch (e) { console.warn('[trivia] questions.json is unreadable:', e.message); return []; }
}
