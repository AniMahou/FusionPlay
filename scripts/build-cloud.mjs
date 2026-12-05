// Builds everything the cloud Worker needs into cloud/:
//   cloud/site/    the website, 30-second song clips and data files (uploaded as static assets)
//   cloud/seed.sql the music quiz's answer keys and songs for the D1 database
// Usage: node scripts/build-cloud.mjs
// Songs come from server/amq/data/ when this computer has them. Otherwise (a fresh clone) the clips and their
// answers are downloaded from the live site and its database, so a deploy never removes the songs.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { animeList, keysOf, tracks, AMQ_DIR } from '../server/amq/data.js';
import { questions as triviaQuestions, IMG_DIR as TRIVIA_IMG } from '../server/trivia/data.js';
import { memes as memeItems, IMG_DIR as MEME_IMG } from '../server/meme/data.js';
import { bingoCells } from '../server/bingo/sets.js';

const SITE = 'cloud/site', CLIP_SECONDS = 30, LIVE = 'https://animahou-stall.archons-gambit.workers.dev';
rmSync('cloud', { recursive: true, force: true });
mkdirSync(`${SITE}/clips`, { recursive: true });
mkdirSync(`${SITE}/data`, { recursive: true });

execFileSync('npx', ['vite', 'build'], { stdio: 'inherit' });
// Videos stay out (too heavy for phones on venue Wi-Fi), as does the admin, which needs the local server.
cpSync('dist', SITE, { recursive: true, filter: (p) => !/\.mp4$/.test(p) && !/admin/.test(p) && !(/\/media\/.*\.mp3$/.test(p) && !/shiritori\.mp3$/.test(p)) });

// Pictures and wallpapers are kept out of git (public/media). Deploying without them blanks the live site, so stop.
if (!existsSync(`${SITE}/media/anime/opening.jpg`) || !existsSync(`${SITE}/media/hoyoverse/liyue.jpg`)) {
  throw new Error('public/media is missing on this computer (it is not in git). Copy it from the stall laptop before deploying, or the live site loses its pictures.');
}

const anime = animeList();
writeFileSync(`${SITE}/data/anime.json`, JSON.stringify(anime.map((a) => [a.id, a.title, a.alt])));
cpSync('server/seed/shiritori.json', `${SITE}/data/shiritori.json`);

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const sql = ['DELETE FROM amq_tracks;', 'DELETE FROM amq_anime;'];
for (let i = 0; i < anime.length; i += 200) {
  sql.push(`INSERT INTO amq_anime (id, keys) VALUES ${anime.slice(i, i + 200).map((a) => `(${a.id}, ${q(JSON.stringify([...keysOf(a)]))})`).join(',')};`);
}
const byId = new Map(anime.map((a) => [a.id, a]));
let id = 0, bytes = 0;
const local = Object.values(tracks()).flat().length > 0;
if (local) {
  for (const [segment, list] of Object.entries(tracks())) for (const t of list) {
    const clip = `${t.file.replace(/\.[^.]+$/, '')}.m4a`;
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-ss', String(t.start || 0), '-t', String(CLIP_SECONDS), '-i', `${AMQ_DIR}/${t.file}`, '-vn', '-ac', '2', '-c:a', 'aac', '-b:a', '96k', `${SITE}/clips/${clip}`]);
    bytes += statSync(`${SITE}/clips/${clip}`).size;
    const keys = t.animeId && byId.has(t.animeId) ? [...keysOf(byId.get(t.animeId))] : [];
    sql.push(`INSERT INTO amq_tracks (id, segment, clip, answer, anime_id, keys) VALUES (${++id}, ${q(segment)}, ${q(clip)}, ${q(t.answer)}, ${t.animeId ?? 'NULL'}, ${q(JSON.stringify(keys))});`);
  }
} else {
  console.log('No songs on this computer: downloading the clips and answers from the live site.');
  const out = execFileSync('npx', ['--yes', 'wrangler', 'd1', 'execute', 'animahou-stall', '--remote', '--json', '--command', 'SELECT * FROM amq_tracks ORDER BY id'], { maxBuffer: 1 << 26 }).toString();
  const rows = JSON.parse(out.slice(out.indexOf('[')))[0].results;
  for (const r of rows) {
    let data = null;
    for (let k = 0; k < 4 && !data; k++) {
      const res = await fetch(`${LIVE}/clips/${r.clip}`).catch(() => null);
      if (res?.ok && (res.headers.get('content-type') || '').startsWith('audio')) data = Buffer.from(await res.arrayBuffer());
    }
    if (!data) throw new Error(`Could not download the clip ${r.clip}. Nothing was changed; try again.`);
    writeFileSync(`${SITE}/clips/${r.clip}`, data);
    bytes += data.length;
    sql.push(`INSERT INTO amq_tracks (id, segment, clip, answer, anime_id, keys) VALUES (${r.id}, ${q(r.segment)}, ${q(r.clip)}, ${q(r.answer)}, ${r.anime_id ?? 'NULL'}, ${q(r.keys)});`);
    id++;
  }
}
// A site without songs would replace the live clips with nothing on deploy, so stop here instead.
if (!id) throw new Error('No songs found, locally or online. Not building, so the live quiz keeps its songs.');

// Trivia Quiz: questions from server/trivia/data/ (scripts/import-trivia.mjs), or else from the live site, like the songs.
mkdirSync(`${SITE}/trivia-img`, { recursive: true });
sql.push('DELETE FROM trivia_questions;');
const tq = (r) => `INSERT INTO trivia_questions (id, segment, set_name, kind, prompt, quote, image, answer, wrong) VALUES (${Number(r.id)}, ${q(r.segment)}, ${q(r.set_name)}, ${q(r.kind)}, ${q(r.prompt)}, ${q(r.quote)}, ${q(r.image)}, ${q(r.answer)}, ${q(r.wrong)});`;
let tCount = 0;
const localTrivia = triviaQuestions();
if (localTrivia.length) {
  for (const t of localTrivia) {
    if (t.image) cpSync(`${TRIVIA_IMG}/${t.image}`, `${SITE}/trivia-img/${t.image}`);
    sql.push(tq({ ...t, set_name: t.set, wrong: JSON.stringify(t.wrong) }));
    tCount++;
  }
} else {
  console.log('No trivia questions on this computer: downloading them from the live site.');
  let rows = [];
  try {
    const out = execFileSync('npx', ['--yes', 'wrangler', 'd1', 'execute', 'animahou-stall', '--remote', '--json', '--command', 'SELECT * FROM trivia_questions ORDER BY id'], { maxBuffer: 1 << 26 }).toString();
    rows = JSON.parse(out.slice(out.indexOf('[')))[0].results;
  } catch { console.log('The live database has no trivia questions yet (run the migrations first).'); }
  for (const r of rows) {
    if (r.image) {
      let data = null;
      for (let k = 0; k < 4 && !data; k++) {
        const res = await fetch(`${LIVE}/trivia-img/${r.image}`).catch(() => null);
        if (res?.ok && (res.headers.get('content-type') || '').startsWith('image')) data = Buffer.from(await res.arrayBuffer());
      }
      if (!data) throw new Error(`Could not download the trivia picture ${r.image}. Nothing was changed; try again.`);
      writeFileSync(`${SITE}/trivia-img/${r.image}`, data);
    }
    sql.push(tq(r));
    tCount++;
  }
}
if (!tCount) console.log('No trivia questions found anywhere: the Trivia page will say "Questions coming soon".');

// Anime Bingo: the answer key goes only to the database (never to cloud/site). Without the file the live sets are
// left as they are. cloud/bingo-seed.sql loads just the sets: wrangler d1 execute animahou-stall --remote --file cloud/bingo-seed.sql
const bingo = bingoCells();
if (bingo) {
  const bsql = ['DELETE FROM bingo_cells;', ...bingo.map((c) => `INSERT INTO bingo_cells (set_no, n, anime_id, title) VALUES (${c.set_no}, ${c.n}, ${c.anime_id}, ${q(c.title)});`)];
  sql.push(...bsql);
  writeFileSync('cloud/bingo-seed.sql', bsql.join('\n') + '\n');
  console.log(`Bingo: set 1 has ${bingo.filter((c) => c.set_no === 1).length} numbers, set 2 has ${bingo.filter((c) => c.set_no === 2).length}.`);
} else console.log('No bingo sets on this computer (server/bingo/data/sets.json): the live sets stay as they are.');

// Link the Meme: pictures and captions from server/meme/data/ (scripts/import-memes.mjs), or else from the live site.
mkdirSync(`${SITE}/meme-img`, { recursive: true });
sql.push('DELETE FROM meme_items;');
const mq = (r) => `INSERT INTO meme_items (id, segment, image, caption) VALUES (${Number(r.id)}, ${q(r.segment)}, ${q(r.image)}, ${q(r.caption)});`;
let mRows = memeItems();
if (mRows.length) for (const r of mRows) cpSync(`${MEME_IMG}/${r.image}`, `${SITE}/meme-img/${r.image}`);
else {
  console.log('No memes on this computer: downloading them from the live site.');
  try {
    const out = execFileSync('npx', ['--yes', 'wrangler', 'd1', 'execute', 'animahou-stall', '--remote', '--json', '--command', 'SELECT * FROM meme_items ORDER BY id'], { maxBuffer: 1 << 26 }).toString();
    mRows = JSON.parse(out.slice(out.indexOf('[')))[0].results;
  } catch { console.log('The live database has no memes yet (run the migrations first).'); }
  for (const r of mRows) {
    let data = null;
    for (let k = 0; k < 4 && !data; k++) {
      const res = await fetch(`${LIVE}/meme-img/${r.image}`).catch(() => null);
      if (res?.ok && (res.headers.get('content-type') || '').startsWith('image')) data = Buffer.from(await res.arrayBuffer());
    }
    if (!data) throw new Error(`Could not download the meme picture ${r.image}. Nothing was changed; try again.`);
    writeFileSync(`${SITE}/meme-img/${r.image}`, data);
  }
}
for (const r of mRows) sql.push(mq(r));
if (!mRows.length) console.log('No memes found anywhere: the Link the Meme page will say "Memes coming soon".');

writeFileSync('cloud/seed.sql', sql.join('\n'));
console.log(`${id} song clips (${(bytes / 1e6).toFixed(1)} MB), ${anime.length} anime keys, ${tCount} trivia questions, ${mRows.length} memes. Upload size: see cloud/site.`);
