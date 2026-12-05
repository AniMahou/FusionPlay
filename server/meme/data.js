// Link the Meme pictures and captions on this computer. They come from the question doc's "animeme" and
// "genshin meme" tabs via scripts/import-memes.mjs and stay out of git: server/meme/data/memes.json plus img/.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const MEME_DIR = (process.env.MEME_DIR || fileURLToPath(new URL('./data/', import.meta.url))).replace(/\/$/, '');
export const MEMES_FILE = `${MEME_DIR}/memes.json`;
export const IMG_DIR = `${MEME_DIR}/img`;

/** [{ id, segment, image, caption }]; caption is '' for a picture without context (a dummy). */
export function memes() {
  if (!existsSync(MEMES_FILE)) return [];
  try { return JSON.parse(readFileSync(MEMES_FILE, 'utf8')); }
  catch (e) { console.warn('[meme] memes.json is unreadable:', e.message); return []; }
}
