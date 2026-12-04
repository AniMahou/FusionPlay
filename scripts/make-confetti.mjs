// Writes src/confetti.json: a small Lottie confetti burst for the thank-you screen, in the site's colors.
// Made here instead of downloaded, so it has no licence questions. Run: node scripts/make-confetti.mjs
import { writeFileSync } from 'node:fs';

const W = 400, H = 300, FR = 60, END = 150;
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).concat(1);
const COLORS = ['#EF5C79', '#CC3A58', '#F59B8B', '#1D2B2A', '#F2C14E', '#1FA971'].map(hex);
const st = (k) => ({ a: 0, k });
const ease = { i: { x: [0.4], y: [1] }, o: { x: [0.2], y: [0.6] } };

const layers = [];
for (let n = 0; n < 46; n++) {
  const angle = -Math.PI / 2 + (rnd() - 0.5) * Math.PI * 1.3, speed = 90 + rnd() * 150;
  const x0 = W / 2 + (rnd() - 0.5) * 30, y0 = H * 0.62;
  const peak = [x0 + Math.cos(angle) * speed, y0 + Math.sin(angle) * speed];
  const land = [peak[0] + (rnd() - 0.5) * 60, H + 30];
  const t1 = 30 + rnd() * 14, t2 = END - rnd() * 20, start = rnd() * 6;
  const round = rnd() < 0.35, size = round ? [7, 7] : [6 + rnd() * 5, 10 + rnd() * 8];
  const color = COLORS[Math.floor(rnd() * COLORS.length)];
  const spin = (rnd() < 0.5 ? -1 : 1) * (180 + rnd() * 540);
  layers.push({
    ddd: 0, ind: n + 1, ty: 4, nm: `bit ${n}`, sr: 1, ip: 0, op: END, st: 0, bm: 0,
    ks: {
      o: { a: 1, k: [{ t: start, s: [0], ...ease }, { t: start + 6, s: [100], ...ease }, { t: t2 - 25, s: [100], ...ease }, { t: t2, s: [0] }] },
      r: { a: 1, k: [{ t: start, s: [rnd() * 90], ...ease }, { t: t2, s: [spin] }] },
      p: { a: 1, k: [{ t: start, s: [x0, y0], ...ease }, { t: t1, s: peak, i: { x: [0.5], y: [1] }, o: { x: [0.4], y: [0] } }, { t: t2, s: land }] },
      a: st([0, 0, 0]), s: st([100, 100, 100]),
    },
    shapes: [{ ty: 'gr', nm: 'g', it: [
      round ? { ty: 'el', nm: 'e', s: st(size), p: st([0, 0]), d: 1 } : { ty: 'rc', nm: 'r', s: st(size), p: st([0, 0]), r: st(1.5), d: 1 },
      { ty: 'fl', nm: 'f', c: st(color), o: st(100), r: 1 },
      { ty: 'tr', p: st([0, 0]), a: st([0, 0]), s: st([100, 100]), r: st(0), o: st(100) },
    ] }],
  });
}
writeFileSync('src/confetti.json', JSON.stringify({ v: '5.7.4', fr: FR, ip: 0, op: END, w: W, h: H, nm: 'confetti', ddd: 0, assets: [], layers }));
console.log('src/confetti.json', layers.length, 'pieces');
