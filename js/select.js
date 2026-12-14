// Pure question-selection logic (no DOM, no storage) so it can be unit-tested with node.
// See tools/selftest.mjs.

export const DIFFICULTIES = ['easy', 'medium', 'hard'];

/** Fisher–Yates shuffle (returns a new array). `rng` returns a float in [0, 1). */
export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Order candidates from "most wanted" to "least wanted":
 *   1. never seen before
 *   2. not in the immediately previous test
 *   3. least recently seen (oldest timestamp first)
 *   4. fewest times seen
 *   5. random (candidates are shuffled first and the sort is stable)
 */
function rank(questions, seen, prevSet, rng) {
  const info = (q) => {
    const s = seen[q.id];
    const n = s ? s[0] || 0 : 0;
    const t = s ? s[1] || 0 : 0;
    return { q, unseen: n === 0 ? 0 : 1, prev: prevSet.has(q.id) ? 1 : 0, t, n };
  };
  return shuffle(questions, rng)
    .map(info)
    .sort((a, b) => a.unseen - b.unseen || a.prev - b.prev || a.t - b.t || a.n - b.n)
    .map((x) => x.q);
}

/**
 * Pick the questions for one practice test.
 *
 * @param {Array}  bank   all question objects of the test
 * @param {Object} opts
 *   count      – questions per test (default 10)
 *   mix        – { easy, medium, hard } target counts for the whole test (optional)
 *   seen       – { [id]: [timesSeen, lastSeenTimestamp] }
 *   prevIds    – ids used in the previous test
 *   core       – { sources: ['practice-test', ...], perTest: 5 } (optional): this many questions in
 *                every test come from the given sources (e.g. the teacher's own questions). Unseen
 *                ones are used first, so they cycle through the whole set before repeating.
 *   maxPerSection – soft cap on questions from one section (default 2)
 *   maxImages  – soft cap on diagram questions (default 2)
 *   rng        – random function (default Math.random)
 * @returns {Array<{id:string, order:number[]}>} test items in display order.
 *   `order[k]` is the ORIGINAL choice index displayed at position k.
 */
export function selectQuestions(bank, opts = {}) {
  const rng = opts.rng || Math.random;
  const seen = opts.seen || {};
  const prevSet = new Set(opts.prevIds || []);
  const valid = bank.filter((q) => q && q.id && Array.isArray(q.choices) && q.choices.length > 0);
  // De-duplicate ids defensively (first occurrence wins).
  const byId = new Map();
  for (const q of valid) if (!byId.has(q.id)) byId.set(q.id, q);
  const pool = [...byId.values()];

  const count = Math.max(0, Math.min(opts.count || 10, pool.length));
  const mix = scaleMix(opts.mix || {}, opts.count || 10);
  const maxPerSection = opts.maxPerSection || 2;
  const maxImages = opts.maxImages || 2;

  const picked = [];
  const used = new Set();
  // Questions sharing a `group` (e.g. two questions on the same data table) give each
  // other away, so at most one question per group goes into a test.
  const groups = new Set();
  const perSection = {};
  const perDiff = {};
  let images = 0;
  const take = (q) => {
    picked.push(q);
    used.add(q.id);
    if (q.group) groups.add(q.group);
    perSection[q.section] = (perSection[q.section] || 0) + 1;
    perDiff[q.difficulty] = (perDiff[q.difficulty] || 0) + 1;
    if (q.image) images++;
  };
  // Constraint levels, relaxed one at a time only when a test can't otherwise be filled:
  //   0: difficulty mix + topic spread + diagram cap + groups
  //   1: difficulty mix + groups
  //   2: groups only
  //   3: anything not already used
  const allowed = (q, level) => {
    if (used.has(q.id)) return false;
    if (level <= 2 && q.group && groups.has(q.group)) return false;
    if (level <= 1 && (perDiff[q.difficulty] || 0) >= (mix[q.difficulty] ?? Infinity)) return false;
    if (level === 0 && (perSection[q.section] || 0) >= maxPerSection) return false;
    if (level === 0 && q.image && images >= maxImages) return false;
    return true;
  };
  const fill = (candidates, target) => {
    const ranked = rank(candidates, seen, prevSet, rng);
    for (let level = 0; level <= 3 && picked.length < target; level++) {
      for (const q of ranked) {
        if (picked.length >= target) break;
        if (allowed(q, level)) take(q);
      }
    }
  };

  // 1. Priority ("core") questions first, e.g. the teacher's own questions.
  const core = opts.core && Array.isArray(opts.core.sources) ? opts.core : null;
  const isCore = (q) => core && core.sources.includes(q.source);
  if (core) {
    const corePool = pool.filter(isCore);
    fill(corePool, Math.min(count, Math.max(0, Math.floor(core.perTest || 0)), corePool.length));
  }
  // 2. The rest from the other questions (falling back to any question if the bank is small).
  fill(pool.filter((q) => !isCore(q)), count);
  fill(pool, count);

  // 3. Shuffle question order and (unless shuffle === false) each question's choices.
  return shuffle(picked, rng).map((q) => {
    const idx = q.choices.map((_, i) => i);
    return { id: q.id, order: q.shuffle === false ? idx : shuffle(idx, rng) };
  });
}

/**
 * If a test's mix adds up to MORE than the questions per test (e.g. 5/5/5 for 10), scale it down in
 * proportion (largest remainders first) so every difficulty still gets its share — otherwise the last
 * difficulty would never be picked. A mix that adds up to the count or less is returned unchanged.
 */
export function scaleMix(mix, count) {
  const want = {};
  for (const d of DIFFICULTIES) want[d] = Math.max(0, Math.floor(Number(mix && mix[d]) || 0));
  const total = DIFFICULTIES.reduce((s, d) => s + want[d], 0);
  if (total <= count || count <= 0) return want;
  const exact = DIFFICULTIES.map((d) => ({ d, x: (want[d] * count) / total }));
  const out = {};
  exact.forEach((e) => (out[e.d] = Math.floor(e.x)));
  let left = count - DIFFICULTIES.reduce((s, d) => s + out[d], 0);
  exact
    .slice()
    .sort((a, b) => (b.x - Math.floor(b.x)) - (a.x - Math.floor(a.x)))
    .forEach((e) => {
      if (left > 0) {
        out[e.d]++;
        left--;
      }
    });
  return out;
}

/** Index (in display order) of the correct answer for an item. */
export function displayedAnswer(question, order) {
  return order.indexOf(question.answer);
}
