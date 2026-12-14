#!/usr/bin/env node
// Self-test for the question-selection algorithm in js/select.js.
// Run from the repo root:   node tools/selftest.mjs
// Optionally test against a real bank too:   node tools/selftest.mjs tests/science7-plants/questions.json
import { readFileSync } from 'node:fs';
import { selectQuestions, displayedAnswer, scaleMix } from '../js/select.js';

let failures = 0;
let checks = 0;
function ok(cond, msg) {
  checks++;
  if (!cond) {
    failures++;
    if (failures <= 25) console.error('  FAIL:', msg);
  }
}

// Deterministic RNG (mulberry32) so failures are reproducible.
function rngFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeBank(counts, rng) {
  const bank = [];
  let n = 0;
  for (const [difficulty, count] of Object.entries(counts)) {
    for (let i = 0; i < count; i++) {
      n++;
      const tf = rng() < 0.12;
      const nChoices = tf ? 2 : 3 + Math.floor(rng() * 3); // 3–5
      const choices = tf ? ['True', 'False'] : Array.from({ length: nChoices }, (_, k) => `q${n} choice ${k}`);
      const q = {
        id: `syn-${String(n).padStart(3, '0')}`,
        section: `Section ${n % 13}`,
        difficulty,
        type: tf ? 'tf' : 'mc',
        question: `Question ${n}?`,
        choices,
        answer: Math.floor(rng() * nChoices),
        explanation: 'Because.',
      };
      if (tf || rng() < 0.08) q.shuffle = false;
      bank.push(q);
    }
  }
  return bank;
}

// Mirrors what the app does: questions are marked seen when answered.
function simulate(bank, test, runs, seed, label) {
  console.log(`\n${label}: ${bank.length} questions, ${runs} tests`);
  const rng = rngFrom(seed);
  const byId = new Map(bank.map((q) => [q.id, q]));
  const seen = {};
  let prevIds = [];
  let clock = 1_000_000;
  const answerPos = {}; // displayed answer position counts for shuffled 4-choice questions
  const want = test.mix || {};
  const pool = (d) => bank.filter((q) => q.difficulty === d);

  for (let run = 0; run < runs; run++) {
    // Strict-order checks below assume no topic/diagram spreading (tested separately in section 2b).
    const items = selectQuestions(bank, { count: test.questionsPerTest, mix: test.mix, seen, prevIds, rng, maxPerSection: 99, maxImages: 99 });
    const ids = items.map((x) => x.id);
    const qs = ids.map((id) => byId.get(id));
    const expectN = Math.min(test.questionsPerTest, bank.length);

    ok(items.length === expectN, `run ${run}: got ${items.length} questions, expected ${expectN}`);
    ok(new Set(ids).size === ids.length, `run ${run}: duplicate question in one test`);
    ok(qs.every(Boolean), `run ${run}: unknown id returned`);

    // Correct difficulty mix (when the bank has enough of each).
    for (const d of ['easy', 'medium', 'hard']) {
      const got = qs.filter((q) => q.difficulty === d).length;
      if (pool(d).length >= (want[d] || 0)) ok(got === (want[d] || 0) || expectN !== sumMix(want), `run ${run}: ${d}=${got}, expected ${want[d]}`);
    }

    // Unseen preferred: within each difficulty, as many unseen questions as possible were chosen.
    for (const d of ['easy', 'medium', 'hard']) {
      // (an unseen question whose group is already in the test can't be used — groups win)
      const testGroups = new Set(qs.map((q) => q.group).filter(Boolean));
      const unseenAvail = pool(d).filter((q) => !seen[q.id] && (ids.includes(q.id) || !q.group || !testGroups.has(q.group))).length;
      const chosen = qs.filter((q) => q.difficulty === d);
      const chosenUnseen = chosen.filter((q) => !seen[q.id]).length;
      ok(chosenUnseen === Math.min(unseenAvail, chosen.length), `run ${run}: ${d} picked ${chosenUnseen} unseen of ${unseenAvail} available`);

      // Once everything is seen: avoid the previous test, then least-recently seen first.
      if (unseenAvail === 0 && chosen.length) {
        const prev = new Set(prevIds);
        // Questions whose `group` is already in this test are skipped on purpose, so leave them out.
        const takenGroups = new Set(qs.map((q) => q.group).filter(Boolean));
        const notChosen = pool(d).filter((q) => !ids.includes(q.id) && !(q.group && takenGroups.has(q.group)));
        const nonPrevLeft = notChosen.filter((q) => !prev.has(q.id)).length;
        const chosenPrev = chosen.filter((q) => prev.has(q.id)).length;
        if (chosenPrev > 0) ok(nonPrevLeft === 0, `run ${run}: reused ${chosenPrev} ${d} question(s) from previous test although others were available`);
        const maxChosenT = Math.max(...chosen.filter((q) => !prev.has(q.id)).map((q) => seen[q.id][1]), 0);
        const minLeftT = Math.min(...notChosen.filter((q) => !prev.has(q.id)).map((q) => seen[q.id][1]), Infinity);
        ok(maxChosenT <= minLeftT, `run ${run}: ${d} picked a more recently seen question over an older one`);
      }
    }

    // Answer mapping after shuffling.
    for (const it of items) {
      const q = byId.get(it.id);
      ok(it.order.length === q.choices.length, `${q.id}: order has wrong length`);
      ok([...it.order].sort((a, b) => a - b).every((v, i) => v === i), `${q.id}: order is not a permutation`);
      const k = displayedAnswer(q, it.order);
      ok(k >= 0 && q.choices[it.order[k]] === q.choices[q.answer], `${q.id}: displayed answer maps to wrong choice`);
      if (q.shuffle === false) ok(it.order.every((v, i) => v === i), `${q.id}: shuffle:false question was shuffled`);
      else if (q.choices.length === 4) answerPos[k] = (answerPos[k] || 0) + 1;
    }

    // "Answer" every question.
    clock += 60_000;
    for (const id of ids) seen[id] = [(seen[id]?.[0] || 0) + 1, clock];
    prevIds = ids;
  }

  // Rotation fairness: within a difficulty, seen counts differ by at most 1.
  for (const d of ['easy', 'medium', 'hard']) {
    const counts = pool(d).map((q) => seen[q.id]?.[0] || 0);
    if (!counts.length) continue;
    const spread = Math.max(...counts) - Math.min(...counts);
    ok(spread <= 1, `${d}: seen counts spread ${spread} (min ${Math.min(...counts)}, max ${Math.max(...counts)})`);
    console.log(`  ${d.padEnd(6)} ${String(counts.length).padStart(3)} questions, each seen ${Math.min(...counts)}–${Math.max(...counts)} times`);
  }
  const pos = Object.values(answerPos);
  if (pos.length) {
    const total = pos.reduce((a, b) => a + b, 0);
    console.log(`  correct-answer position for shuffled 4-choice questions: ${[0, 1, 2, 3].map((k) => `${'ABCD'[k]} ${Math.round((100 * (answerPos[k] || 0)) / total)}%`).join('  ')}`);
    if (total > 400) ok(Math.min(...[0, 1, 2, 3].map((k) => answerPos[k] || 0)) > total * 0.15, 'answer positions look unshuffled');
  }
}

const sumMix = (m) => (m.easy || 0) + (m.medium || 0) + (m.hard || 0);

// --- 1. Main run: ~300-question synthetic bank, 200 tests --------------------
const test = { questionsPerTest: 10, mix: { easy: 3, medium: 4, hard: 3 } };
simulate(makeBank({ easy: 100, medium: 120, hard: 80 }, rngFrom(42)), test, 200, 7, 'Synthetic bank');

// --- 2. Edge cases ---------------------------------------------------------
console.log('\nEdge cases');
{
  // A difficulty runs short: 1 hard question -> fill from the others.
  const bank = makeBank({ easy: 20, medium: 20, hard: 1 }, rngFrom(1));
  const items = selectQuestions(bank, { ...test, count: 10, rng: rngFrom(2) });
  const byId = new Map(bank.map((q) => [q.id, q]));
  ok(items.length === 10, 'short difficulty: still 10 questions');
  ok(items.filter((x) => byId.get(x.id).difficulty === 'hard').length === 1, 'short difficulty: the 1 hard question is used');
  ok(new Set(items.map((x) => x.id)).size === 10, 'short difficulty: no duplicates');
  console.log('  short difficulty bucket ............ ok');
}
{
  // Tiny bank: fewer questions than questionsPerTest.
  const bank = makeBank({ easy: 2, medium: 2, hard: 1 }, rngFrom(3));
  const items = selectQuestions(bank, { count: 10, mix: test.mix, rng: rngFrom(4) });
  ok(items.length === 5 && new Set(items.map((x) => x.id)).size === 5, 'tiny bank: uses all 5 questions once');
  console.log('  bank smaller than a test ........... ok');
}
{
  // No mix given, and a mix that doesn't add up to the count.
  const bank = makeBank({ easy: 30, medium: 30, hard: 30 }, rngFrom(5));
  ok(selectQuestions(bank, { count: 10, rng: rngFrom(6) }).length === 10, 'no mix: 10 questions');
  ok(selectQuestions(bank, { count: 10, mix: { easy: 2, medium: 2, hard: 2 }, rng: rngFrom(7) }).length === 10, 'mix < count: topped up to 10');
  ok(selectQuestions(bank, { count: 10, mix: { easy: 9, medium: 9, hard: 9 }, rng: rngFrom(8) }).length === 10, 'mix > count: capped at 10');
  ok(selectQuestions([], { count: 10 }).length === 0, 'empty bank: empty test');
  // A mix bigger than the count is scaled down in proportion, so every difficulty still appears.
  const byId = new Map(bank.map((q) => [q.id, q]));
  for (let run = 0; run < 20; run++) {
    const its = selectQuestions(bank, { count: 10, mix: { easy: 5, medium: 5, hard: 5 }, rng: rngFrom(300 + run) });
    const c = { easy: 0, medium: 0, hard: 0 };
    its.forEach((x) => c[byId.get(x.id).difficulty]++);
    ok(its.length === 10 && c.easy >= 3 && c.medium >= 3 && c.hard >= 3, `mix 5/5/5 of 10: got ${JSON.stringify(c)}`);
  }
  ok(JSON.stringify(scaleMix({ easy: 5, medium: 5, hard: 5 }, 10)) === '{"easy":4,"medium":3,"hard":3}', 'scaleMix 5/5/5 -> 4/3/3');
  ok(JSON.stringify(scaleMix({ easy: 3, medium: 4, hard: 3 }, 10)) === '{"easy":3,"medium":4,"hard":3}', 'scaleMix keeps an exact mix');
  console.log('  missing / odd mix, empty bank ...... ok');
}
{
  // Seen stats that mention questions no longer in the bank are ignored.
  const bank = makeBank({ easy: 10, medium: 10, hard: 10 }, rngFrom(9));
  const items = selectQuestions(bank, { count: 10, mix: test.mix, seen: { 'gone-001': [3, 5] }, prevIds: ['gone-002'], rng: rngFrom(10) });
  ok(items.length === 10, 'stale seen/prev ids: still works');
  console.log('  removed questions in stats ......... ok');
}

{
  // Questions that share a `group` never appear together (unless the bank is too small).
  const bank = makeBank({ easy: 20, medium: 20, hard: 20 }, rngFrom(12));
  for (let i = 0; i < bank.length; i += 2) bank[i].group = `g${i % 10}`; // 30 questions in 5 groups
  const byId = new Map(bank.map((q) => [q.id, q]));
  for (let run = 0; run < 200; run++) {
    const gs = selectQuestions(bank, { count: 10, mix: test.mix, rng: rngFrom(100 + run) })
      .map((x) => byId.get(x.id).group).filter(Boolean);
    ok(new Set(gs).size === gs.length, `groups: run ${run} has two questions from one group`);
  }
  const small = makeBank({ easy: 3, medium: 3, hard: 3 }, rngFrom(13));
  small.forEach((q) => { q.group = 'all'; });
  ok(selectQuestions(small, { count: 10, mix: test.mix, rng: rngFrom(14) }).length === 9, 'groups: tiny bank still uses every question');
  console.log('  one question per group ............. ok');
}

// --- 2b. Teacher ("core") questions, topic spread, diagram cap -----------------
{
  console.log('\nCore questions + spreading');
  const rng = rngFrom(21);
  const bank = makeBank({ easy: 110, medium: 120, hard: 70 }, rng);
  bank.forEach((q, i) => { if (i % 5 === 0) q.source = 'practice-test'; if (i % 9 === 0) q.image = 'x.png'; });
  const coreIds = new Set(bank.filter((q) => q.source === 'practice-test').map((q) => q.id));
  const byId = new Map(bank.map((q) => [q.id, q]));
  const seen = {};
  let clock = 1;
  const coreSeen = new Set();
  let maxSec = 0, maxImg = 0, coreMiss = 0, repeatBeforeAll = 0;
  for (let run = 0; run < 40; run++) {
    const items = selectQuestions(bank, { count: 10, mix: { easy: 3, medium: 4, hard: 3 }, seen, core: { sources: ['practice-test'], perTest: 5 }, rng });
    const qs = items.map((x) => byId.get(x.id));
    const core = qs.filter((q) => coreIds.has(q.id));
    if (core.length !== 5) coreMiss++;
    for (const q of core) { if (coreSeen.has(q.id) && coreSeen.size < coreIds.size) repeatBeforeAll++; coreSeen.add(q.id); }
    const sc = {}; qs.forEach((q) => (sc[q.section] = (sc[q.section] || 0) + 1));
    maxSec = Math.max(maxSec, ...Object.values(sc));
    maxImg = Math.max(maxImg, qs.filter((q) => q.image).length);
    ok(qs.length === 10, `core run ${run}: 10 questions`);
    for (const d of ['easy', 'medium', 'hard']) ok(qs.filter((q) => q.difficulty === d).length === { easy: 3, medium: 4, hard: 3 }[d], `core run ${run}: ${d} mix`);
    for (const q of qs) { seen[q.id] = [(seen[q.id]?.[0] || 0) + 1, clock++]; }
  }
  ok(coreMiss === 0, `core: ${coreMiss} tests without exactly 5 core questions`);
  ok(repeatBeforeAll === 0, `core: ${repeatBeforeAll} core repeats before all core questions were seen`);
  ok(maxSec <= 2, `spread: a test had ${maxSec} questions from one section`);
  ok(maxImg <= 2, `spread: a test had ${maxImg} image questions`);
  console.log(`  5 core per test, cycle all before repeat .. ${coreMiss || repeatBeforeAll ? 'FAIL' : 'ok'}`);
  console.log(`  max per section ${maxSec}, max diagrams ${maxImg} ........ ${maxSec <= 2 && maxImg <= 2 ? 'ok' : 'FAIL'}`);
}

// --- 3. Optional: a real bank -------------------------------------------------
const real = process.argv[2];
if (real) {
  const bank = JSON.parse(readFileSync(real, 'utf8'));
  simulate(bank, test, 60, 11, `Real bank ${real}`);
}

console.log(`\n${checks} checks, ${failures} failure(s)`);
process.exit(failures ? 1 : 0);
