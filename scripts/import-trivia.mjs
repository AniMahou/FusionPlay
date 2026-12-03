// Load the Trivia Quiz questions from a spreadsheet (saved as CSV) and its pictures:
//   node scripts/import-trivia.mjs trivia/questions.csv [--images trivia/images] [--fill-missing]
//
// Columns (first row is the header): set, number, segment, type, prompt, quote, image, answer, wrong1, wrong2, wrong3
//   segment  anime or genshin
//   prompt   the question shown above the picture, e.g. "Which anime is this?"
//   quote    text for quote questions (leave empty otherwise)
//   image    a file name in the images folder (leave empty for text-only questions)
//   answer   the right answer; wrong1..wrong3 are the three wrong options
// Every import replaces all questions with the spreadsheet's rows. Rows without three wrong options are skipped,
// unless --fill-missing is given: then the blanks are filled with right answers of other questions of the same type
// (fine for trying the game out; the real wrong options should come from the question writers).
// Pictures are shrunk to WebP with ffmpeg when it is installed, and saved under random names that give nothing away.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { randomBytes, randomInt } from 'node:crypto';
import { IMG_DIR, QUESTIONS_FILE, TRIVIA_DIR } from '../server/trivia/data.js';

const args = process.argv.slice(2);
const flag = (name) => { const k = args.indexOf(name); return k >= 0 ? args[k + 1] : null; };
const csvPath = args.find((a, k) => !a.startsWith('--') && args[k - 1] !== '--images');
if (!csvPath) { console.error('Usage: node scripts/import-trivia.mjs <questions.csv> [--images <folder>] [--fill-missing]'); process.exit(1); }
const imgFrom = resolve(flag('--images') || join(dirname(resolve(csvPath)), 'images'));
const fillMissing = args.includes('--fill-missing');

/** RFC 4180 CSV: quoted cells may hold commas, quotes ("") and line breaks. */
function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

const [head, ...body] = parseCsv(readFileSync(csvPath, 'utf8').replace(/^﻿/, ''));
const cols = head.map((h) => h.trim().toLowerCase());
const need = ['segment', 'prompt', 'answer', 'wrong1', 'wrong2', 'wrong3'];
const missingCols = need.filter((c) => !cols.includes(c));
if (missingCols.length) { console.error(`The spreadsheet is missing these columns: ${missingCols.join(', ')}`); process.exit(1); }
const rows = body.map((r, k) => ({ line: k + 2, ...Object.fromEntries(cols.map((c, i) => [c, (r[i] || '').trim()])) }));

const problems = [], skipped = [], filled = [];
const label = (r) => `line ${r.line}${r.set ? ` (${r.set}${r.number ? ` #${r.number}` : ''})` : ''}`;
const usable = rows.filter((r) => {
  const segment = r.segment.toLowerCase();
  if (!['anime', 'genshin'].includes(segment)) { problems.push(`${label(r)}: segment must be anime or genshin, not "${r.segment}"`); return false; }
  if (!r.answer) { problems.push(`${label(r)}: no answer`); return false; }
  if (!r.prompt) { problems.push(`${label(r)}: no prompt`); return false; }
  if (r.image && !existsSync(join(imgFrom, r.image))) { problems.push(`${label(r)}: picture "${r.image}" not found in ${imgFrom}`); return false; }
  r.segment = segment;
  return true;
});

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
for (const r of usable) {
  let wrong = [r.wrong1, r.wrong2, r.wrong3].filter(Boolean);
  if (wrong.length < 3 && fillMissing) {
    // Right answers of other questions of the same type, so the options at least look alike.
    const pool = [...new Set(usable.filter((x) => x !== r && x.segment === r.segment && (x.type || '') === (r.type || '')).map((x) => x.answer))]
      .filter((a) => norm(a) !== norm(r.answer) && !wrong.some((w) => norm(w) === norm(a)));
    while (wrong.length < 3 && pool.length) wrong.push(pool.splice(randomInt(pool.length), 1)[0]);
    if (wrong.length === 3) filled.push(label(r));
  }
  if (wrong.length < 3) { skipped.push(label(r)); r.skip = true; continue; }
  if (new Set([r.answer, ...wrong].map(norm)).size < 4) { problems.push(`${label(r)}: two options are the same`); r.skip = true; continue; }
  r.wrong = wrong;
}

// Replace the previous import: new questions, new picture names.
rmSync(IMG_DIR, { recursive: true, force: true });
mkdirSync(IMG_DIR, { recursive: true });
// Shrink with sharp (npm, installed with the dev dependencies), else ffmpeg, else copy as is.
const sharp = await import('sharp').then((m) => m.default).catch(() => null);
let ffmpeg = !sharp;
if (ffmpeg) try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { ffmpeg = false; }
if (!sharp && !ffmpeg) console.warn('Neither sharp nor ffmpeg is available, so pictures are copied as they are. Keep them small (under about 300 KB) so they load fast on phones, or install ffmpeg or sharp (npm install sharp) to shrink them here.');
const converted = new Map();
async function savePicture(name) {
  if (converted.has(name)) return converted.get(name);
  const from = join(imgFrom, name), id = randomBytes(8).toString('hex');
  let file = `${id}.webp`;
  try {
    if (/\.gif$/i.test(name)) throw new Error('copy');
    // At most 1280 wide and 960 tall; transparent silhouettes keep their transparency.
    if (sharp) await sharp(from).rotate().resize({ width: 1280, height: 960, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toFile(join(IMG_DIR, file));
    else if (ffmpeg) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', from, '-vf', "scale='min(1280,iw)':'min(960,ih)':force_original_aspect_ratio=decrease", '-c:v', 'libwebp', '-quality', '82', join(IMG_DIR, file)]);
    else throw new Error('copy');
  } catch {
    file = `${id}${extname(name).toLowerCase()}`;
    copyFileSync(from, join(IMG_DIR, file));
  }
  converted.set(name, file);
  return file;
}

const out = [];
for (const r of usable.filter((x) => !x.skip)) {
  out.push({ id: out.length + 1, segment: r.segment, set: r.set || '', kind: r.type || '', prompt: r.prompt, quote: r.quote || '',
    image: r.image ? await savePicture(r.image) : '', answer: r.answer, wrong: r.wrong });
}
mkdirSync(TRIVIA_DIR, { recursive: true });
writeFileSync(QUESTIONS_FILE, JSON.stringify(out, null, 1));

const by = (s) => out.filter((q) => q.segment === s).length;
console.log(`Imported ${out.length} questions: ${by('anime')} anime, ${by('genshin')} genshin, ${converted.size} pictures.`);
if (filled.length) console.log(`\n${filled.length} question(s) got wrong options filled in from other answers (--fill-missing). Replace them before the event.`);
if (skipped.length) console.log(`\n${skipped.length} question(s) skipped because they have fewer than three wrong options:\n  ${skipped.join('\n  ')}`);
if (problems.length) console.log(`\n${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
