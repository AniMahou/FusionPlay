// Builds everything the cloud Worker needs into cloud/:
//   cloud/site/    the website, 30-second song clips and data files (uploaded as static assets)
//   cloud/seed.sql the music quiz's answer keys and songs for the D1 database
// Usage: node scripts/build-cloud.mjs
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { animeList, keysOf, tracks, AMQ_DIR } from '../server/amq/data.js';

const SITE = 'cloud/site', CLIP_SECONDS = 30;
rmSync('cloud', { recursive: true, force: true });
mkdirSync(`${SITE}/clips`, { recursive: true });
mkdirSync(`${SITE}/data`, { recursive: true });

execFileSync('npx', ['vite', 'build'], { stdio: 'inherit' });
// Videos stay out (too heavy for phones on venue Wi-Fi), as does the admin, which needs the local server.
cpSync('dist', SITE, { recursive: true, filter: (p) => !/\.mp4$/.test(p) && !/admin/.test(p) && !(/\/media\/.*\.mp3$/.test(p) && !/shiritori\.mp3$/.test(p)) });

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
for (const [segment, list] of Object.entries(tracks())) for (const t of list) {
  const clip = `${t.file.replace(/\.[^.]+$/, '')}.m4a`;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-ss', String(t.start || 0), '-t', String(CLIP_SECONDS), '-i', `${AMQ_DIR}/${t.file}`, '-vn', '-ac', '2', '-c:a', 'aac', '-b:a', '96k', `${SITE}/clips/${clip}`]);
  bytes += statSync(`${SITE}/clips/${clip}`).size;
  const keys = t.animeId && byId.has(t.animeId) ? [...keysOf(byId.get(t.animeId))] : [];
  sql.push(`INSERT INTO amq_tracks (id, segment, clip, answer, anime_id, keys) VALUES (${++id}, ${q(segment)}, ${q(clip)}, ${q(t.answer)}, ${t.animeId ?? 'NULL'}, ${q(JSON.stringify(keys))});`);
}
writeFileSync('cloud/seed.sql', sql.join('\n'));
console.log(`${id} song clips (${(bytes / 1e6).toFixed(1)} MB), ${anime.length} anime keys. Upload size: see cloud/site.`);
