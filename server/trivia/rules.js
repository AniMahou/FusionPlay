// Trivia Quiz rules and question picking, shared by the local server (routes.js) and the cloud Worker (worker/trivia.js).
// Pure code only: no files and no database, so both can import it.

export const RULES = { rounds: 25, time: 20, right: 10, wrong: -5 };
export const GRACE = 1.5;                    // seconds allowed for the answer to travel
export const SEGMENTS = ['anime', 'genshin', 'mixed'];
export const segmentOf = (v) => (SEGMENTS.includes(v) ? v : 'anime');

/** Fisher–Yates with the caller's random source: rand(n) returns an integer in [0, n). */
export function shuffled(list, rand) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const key = (q) => String(q.answer).toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * Up to RULES.rounds questions for one game. The same answer never comes up twice in a game
 * (some sets share an anime). Mixed takes the two sides in turn, so both show up about evenly.
 * pool: [{ id, segment, answer }]
 */
export function pickQuestions(pool, segment, rand) {
  const seen = new Set(), out = [];
  const take = (q) => { const k = key(q); if (seen.has(k)) return false; seen.add(k); out.push(q); return true; };
  if (segment !== 'mixed') {
    for (const q of shuffled(pool.filter((x) => x.segment === segment), rand)) { if (out.length >= RULES.rounds) break; take(q); }
    return out;
  }
  const sides = ['anime', 'genshin'].map((s) => shuffled(pool.filter((x) => x.segment === s), rand));
  let turn = rand(2);
  while (out.length < RULES.rounds && (sides[0].length || sides[1].length)) {
    const side = sides[turn].length ? sides[turn] : sides[1 - turn];
    while (side.length && !take(side.shift()));
    turn = 1 - turn;
  }
  return shuffled(out, rand);
}

/** How many questions a game of each kind can have. */
export function counts(pool) {
  const n = (s) => pool.filter((q) => q.segment === s).length;
  return { anime: n('anime'), genshin: n('genshin'), mixed: pool.length };
}

/** Points for one answer. choice: the index picked, or null when time ran out. */
export function grade(choice, correct, elapsed) {
  if (choice === null || choice === undefined || elapsed > RULES.time + GRACE) return { outcome: 'none', points: 0 };
  return choice === correct ? { outcome: 'right', points: RULES.right } : { outcome: 'wrong', points: RULES.wrong };
}
