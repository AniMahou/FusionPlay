// Load the Link the Meme pictures and captions from the question doc's two tabs, each exported from Google Docs
// as a web page (File > Download > Web page, .zip, current tab):
//   node scripts/import-memes.mjs --anime ~/Downloads/animeme.zip --genshin ~/Downloads/genshin-meme.zip
// In the doc every meme is a picture with its caption on the line below it. A picture with no caption under it
// has no context: it is a dummy that no clue belongs to. Every import replaces all memes.
// Pictures are shrunk to JPEG with ffmpeg and saved under random names that give nothing away.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { IMG_DIR, MEMES_FILE, MEME_DIR } from '../server/meme/data.js';

const args = process.argv.slice(2);
const flag = (name) => { const k = args.indexOf(name); return k >= 0 ? args[k + 1] : null; };
const sources = { anime: flag('--anime'), genshin: flag('--genshin') };
if (!sources.anime && !sources.genshin) { console.error('Usage: node scripts/import-memes.mjs --anime <animeme.zip> --genshin <genshin-meme.zip>'); process.exit(1); }

const ENTITIES = { nbsp: ' ', amp: '&', quot: '"', lt: '<', gt: '>', rsquo: '\u2019', lsquo: '\u2018', ldquo: '\u201C', rdquo: '\u201D',
  hellip: '\u2026', mdash: '\u2014', ndash: '\u2013', eacute: '\u00E9', apos: "'" };
const decode = (s) => s.replace(/<[^>]+>/g, '').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n] ?? m).replace(/\s+/g, ' ').trim();

/** Pictures and caption lines in document order: [{ img } | { text }]. */
function sequence(dir) {
  const page = readdirSync(dir).find((f) => f.endsWith('.html'));
  if (!page) throw new Error(`No web page found in ${dir}. Export the tab as "Web page (.html, zipped)".`);
  const html = readFileSync(join(dir, page), 'utf8'), body = html.slice(html.indexOf('<body'));
  const seq = [];
  for (const [, inner] of body.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)) {
    for (const [, src] of inner.matchAll(/<img[^>]*src="([^"]+)"/g)) seq.push({ img: join(dir, decodeURIComponent(src)) });
    const text = decode(inner);
    if (text) seq.push({ text });
  }
  return seq;
}

rmSync(IMG_DIR, { recursive: true, force: true });
mkdirSync(IMG_DIR, { recursive: true });
const out = [];
for (const [segment, src] of Object.entries(sources)) {
  if (!src) continue;
  let dir = resolve(src.replace(/^~/, process.env.HOME));
  if (dir.endsWith('.zip')) { const tmp = mkdtempSync(join(tmpdir(), 'memes-')); execFileSync('unzip', ['-q', dir, '-d', tmp]); dir = tmp; }
  const seq = sequence(dir);
  let withText = 0, dummies = 0;
  seq.forEach((s, k) => {
    if (!s.img) return;
    const next = seq[k + 1], caption = next && next.text ? next.text : '';
    const name = `${randomBytes(8).toString('hex')}.jpg`;
    // JPEG on a white backing, since this ffmpeg has no WebP encoder and some pictures have see-through parts.
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', s.img, '-filter_complex',
      "[0]scale='min(720,iw)':-2,format=rgba[f];[f]split[a][b];[a]drawbox=c=white:t=fill[bg];[bg][b]overlay,format=yuvj420p", '-q:v', '4', join(IMG_DIR, name)]);
    out.push({ id: out.length + 1, segment, image: name, caption });
    caption ? withText++ : dummies++;
  });
  console.log(`${segment}: ${withText} memes with a caption, ${dummies} without (dummies).`);
}
mkdirSync(MEME_DIR, { recursive: true });
writeFileSync(MEMES_FILE, JSON.stringify(out, null, 1));
console.log(`Saved ${out.length} pictures to ${IMG_DIR}.`);
