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
 *   count   – questions per test (default 10)
 *   mix     – { easy, medium, hard } target counts (optional)
 *   seen    – { [id]: [timesSeen, lastSeenTimestamp] }
 *   prevIds – ids used in the previous test
 *   rng     – random function (default Math.random)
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
  const picked = [];
  const used = new Set();
  // Questions sharing a `group` (e.g. two questions on the same data table) give each
  // other away, so at most one question per group goes into a test.
  const groups = new Set();
  const groupTaken = (q) => q.group && groups.has(q.group);
  const take = (q) => {
    picked.push(q);
    used.add(q.id);
    if (q.group) groups.add(q.group);
  };

  // 1. Fill each difficulty bucket up to its target.
  for (const d of DIFFICULTIES) {
    const want = Math.max(0, Math.floor(Number(mix[d]) || 0));
    const ranked = rank(pool.filter((q) => q.difficulty === d), seen, prevSet, rng);
    for (const q of ranked) {
      if (picked.length >= count || picked.filter((p) => p.difficulty === d).length >= want) break;
      if (groupTaken(q)) continue;
      take(q);
    }
  }
  // 2. If a bucket ran short (or the mix doesn't add up to `count`), fill from what's left
  //    (first respecting groups, then — only if still short — ignoring them).
  for (const ignoreGroups of [false, true]) {
    if (picked.length >= count) break;
    const rest = rank(pool.filter((q) => !used.has(q.id)), seen, prevSet, rng);
    for (const q of rest) {
      if (picked.length >= count) break;
      if (!ignoreGroups && groupTaken(q)) continue;
      take(q);
    }
  }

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
