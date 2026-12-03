// Add songs to the Anime Music Quiz from a .zip or a folder:
//   node scripts/import-amq.mjs songs.zip [--segment anime|genshin] [--replace]
// The answer comes from answers.csv inside the zip (columns: file,answer,start) or else from the file name,
// e.g. "Attack on Titan - Opening 1.mp3". Songs it cannot match are listed in unmatched.csv to fill in.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { AMQ_DIR, TRACKS_FILE, SEGMENTS, animeList, franchise, tracks } from '../server/amq/data.js';
import { normalize } from '../server/shiritori/matcher.js';

const args = process.argv.slice(2);
const at = args.indexOf('--segment');
const segment = at >= 0 ? args[at + 1] : 'anime';
const source = args.find((a, k) => !a.startsWith('--') && (at < 0 || k !== at + 1));
if (!source || !SEGMENTS.includes(segment)) { console.error('Usage: node scripts/import-amq.mjs <zip or folder> [--segment anime|genshin] [--replace]'); process.exit(1); }

let root = resolve(source), temp = null;
if (statSync(root).isFile()) {
  temp = mkdtempSync(join(tmpdir(), 'amq-'));
  execFileSync('unzip', ['-q', '-o', root, '-d', temp]);
  root = temp;
}
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name.startsWith('.') || e.name === '__MACOSX' ? [] : e.isDirectory() ? walk(join(dir, e.name)) : e.isFile() ? [join(dir, e.name)] : []));
const files = walk(root);

const cells = (line) => [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)].slice(0, 3).map((m) => m[1].replace(/^"|"$/g, '').replace(/""/g, '"').trim());
const given = new Map();
const csv = files.find((f) => basename(f).toLowerCase() === 'answers.csv');
if (csv) for (const line of readFileSync(csv, 'utf8').replace(/^﻿/, '').split(/\r?\n/).slice(1)) {
  if (!line.trim()) continue;
  const [file, answer, start] = cells(line);
  if (file && answer) given.set(file.toLowerCase(), { answer, start: Number(start) || 0 });
}

// Exact title first (any spelling or season), then the longest known title found inside the text.
const exact = new Map(), families = new Map();
for (const a of animeList()) {
  for (const t of [a.title, a.romaji, ...a.alt]) { const k = normalize(t); if (k && !exact.has(k)) exact.set(k, a); }
  for (const t of [a.title, a.romaji]) { const k = franchise(t || ''); if (k && !families.has(k)) families.set(k, a); }
}
// "Demon Slayer" for "Demon Slayer: Kimetsu no Yaiba": the part before the colon, most popular show first.
for (const a of animeList()) for (const t of [a.title, a.romaji]) {
  if (!t?.includes(':')) continue;
  const k = franchise(t.split(':')[0]);
  if (k.length >= 4 && !families.has(k)) families.set(k, a);
}
const findExact = (text) => exact.get(normalize(text)) || families.get(franchise(text));
function findInName(name) {
  const noise = /\b(opening|ending|original|soundtrack|full|official|ost|op|ed|theme|song|insert|version|ver|tv|size)\b ?\d*/g;
  const clean = name.replace(/[_]+/g, ' ').replace(/^\s*\d+\s*[-.)]\s*/, '').replace(/[[(][^\])]*[\])]/g, ' ');
  const parts = [clean, ...clean.split(/ - | – | — |\|/), ...clean.split(/ from /i).slice(1)];
  for (const p of parts) { const hit = findExact(p) || findExact(normalize(p).replace(noise, ' ').replace(/\s+/g, ' ').trim()); if (hit) return hit; }
  const text = ` ${normalize(clean)} `;
  let best = null, len = 0;
  for (const [k, a] of families) if (k.length >= 6 && k.length > len && text.includes(` ${k} `)) { best = a; len = k.length; }
  return best;
}

mkdirSync(AMQ_DIR, { recursive: true });
const all = tracks();
if (args.includes('--replace')) { for (const t of all[segment]) rmSync(join(AMQ_DIR, t.file), { force: true }); all[segment] = []; }
const added = [], missed = [];
for (const path of files.filter((f) => /\.(mp3|m4a|ogg|wav)$/i.test(f))) {
  const name = basename(path), stem = basename(path, extname(path)), row = given.get(name.toLowerCase());
  let entry = null;
  if (segment === 'genshin') entry = { answer: row?.answer || stem.replace(/^\s*\d+\s*[-.)]\s*/, '').trim() };
  else {
    const hit = row ? findExact(row.answer) || findInName(row.answer) : findInName(stem);
    if (hit) entry = { answer: hit.title, animeId: hit.id };
  }
  if (!entry) { missed.push(name); continue; }
  if (all[segment].some((t) => t.source === name)) continue;
  const file = `${randomBytes(8).toString('hex')}${extname(path).toLowerCase()}`;
  copyFileSync(path, join(AMQ_DIR, file));
  all[segment].push({ file, source: name, start: row?.start || 0, ...entry });
  added.push(`${name}  →  ${entry.answer}`);
}
writeFileSync(TRACKS_FILE, JSON.stringify(all, null, 1));
if (temp) rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
console.log(`Added ${added.length} song(s) to "${segment}". Check these answers:\n  ${added.join('\n  ') || '(none)'}`);
if (missed.length) {
  writeFileSync('unmatched.csv', `file,answer,start\n${missed.map((n) => `"${n.replace(/"/g, '""')}",,0`).join('\n')}\n`);
  console.log(`\n${missed.length} song(s) not matched. Fill the answers in unmatched.csv, save it as answers.csv inside the zip or folder, and run this again:\n  ${missed.join('\n  ')}`);
}
