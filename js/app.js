// Practice-test app: hash router + views. No frameworks, no build step.
import { selectQuestions, DIFFICULTIES } from './select.js';
import * as store from './store.js';
import {
  esc, inlineHtml, trusted, plain, LETTERS, pct, reducedMotion, formatDateTime, formatRelative, shortDate,
  testAsset, themeFor, themeStyle, choiceKind, answerLabel,
} from './util.js';

const app = document.getElementById('app');
const TESTS_URL = 'tests/tests.json';
const DAY = 86400000;

// ---------------------------------------------------------------------------
// Errors: a friendly sentence for her, technical details for a grown-up.
// ---------------------------------------------------------------------------
class AppError extends Error {
  /** kind: 'network' | 'http' | 'data' | 'missing' | 'empty' */
  constructor(kind, message, detail = '') {
    super(message);
    this.kind = kind;
    this.detail = detail;
  }
}

// ---------------------------------------------------------------------------
// Data loading (cached per page load; "no-cache" revalidates so updates show up)
// ---------------------------------------------------------------------------
let testsPromise = null;
const bankPromises = new Map();

/** `what` is 'tests' (the list of tests) or 'questions' (one test's bank) – only used for wording. */
async function fetchJson(url, what) {
  const thing = what === 'tests' ? 'the tests' : "this test's questions";
  let res;
  try {
    res = await fetch(url, { cache: 'no-cache' });
  } catch (e) {
    throw new AppError('network', `We couldn't reach the website to load ${thing}.`, `${url}: ${e && e.message ? e.message : e}`);
  }
  if (!res.ok) throw new AppError('http', `We couldn't load ${thing} right now.`, `${url} (error ${res.status})`);
  try {
    return await res.json();
  } catch {
    throw new AppError('data', problemMessage(what), `${url} isn't valid JSON.`);
  }
}

const problemMessage = (what) =>
  what === 'tests' ? 'The list of tests has a problem — please tell a parent.' : "This test's questions have a problem — please tell a parent.";

function loadTests() {
  if (!testsPromise) {
    testsPromise = fetchJson(TESTS_URL, 'tests').then((list) => {
      if (!Array.isArray(list)) throw new AppError('data', problemMessage('tests'), 'tests.json should be a list of tests.');
      return list.filter((t) => t && typeof t.id === 'string' && typeof t.path === 'string');
    });
    testsPromise.catch(() => (testsPromise = null)); // allow retry
  }
  return testsPromise;
}

const validQuestion = (q) =>
  q && typeof q.id === 'string' && Array.isArray(q.choices) && q.choices.length >= 2 &&
  Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.choices.length;

function loadBank(test) {
  if (!bankPromises.has(test.id)) {
    const p = fetchJson(test.path, 'questions').then((qs) => {
      if (!Array.isArray(qs)) throw new AppError('data', problemMessage('questions'), `${test.path} should be a list of questions.`);
      const ok = qs.filter(validQuestion);
      store.pruneSeen(test.id, new Set(ok.map((q) => q.id)));
      return ok;
    });
    p.catch(() => bankPromises.delete(test.id));
    bankPromises.set(test.id, p);
  }
  return bankPromises.get(test.id);
}

async function findTest(id) {
  const tests = await loadTests();
  return tests.find((t) => t.id === id) || null;
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------
let renderToken = 0;
let cleanup = null;
// A new test only starts when she asked for one: a Start/New test button, or opening the page on a
// #/test/… address. Arriving there through back/forward with nothing to resume goes Home instead.
let startIntent = false;
let firstRoute = true;
let startTopic = null; // section name for a one-topic practice test, set by goToTest()

/** Navigate to a test because she tapped a button that starts one (optionally a one-topic test). */
function goToTest(id, topic = null) {
  startIntent = true;
  startTopic = topic;
  const target = `#/test/${encodeURIComponent(id)}`;
  if (location.hash === target) route();
  else location.hash = target;
}

/** Full practice tests only (one-topic tests are kept out of best/average/chart). */
const fullTests = (h) => h.filter((a) => !a.topic);

/** Topic names of a test in unit order: tests.json "sections" first, then any others in the bank. */
function topicOrder(test, bank) {
  const inBank = [...new Set(bank.map((q) => q.section).filter(Boolean))];
  const listed = Array.isArray(test.sections) ? test.sections.filter((s) => inBank.includes(s)) : [];
  return [...listed, ...inBank.filter((s) => !listed.includes(s))];
}

function parseRoute() {
  const h = (location.hash || '#/').replace(/^#\/?/, '');
  const parts = h.split('/').filter(Boolean).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });
  return { name: parts[0] || 'home', arg: parts[1] || null };
}

async function route() {
  const token = ++renderToken;
  if (cleanup) {
    cleanup();
    cleanup = null;
  }
  closeOverlays();
  const r = parseRoute();
  const stale = () => token !== renderToken;
  const intent = { start: startIntent, first: firstRoute, topic: startTopic };
  startIntent = false;
  startTopic = null;
  firstRoute = false;
  try {
    if (r.name === 'home') await homeView(stale);
    else if (r.name === 'test' && r.arg) await quizView(r.arg, stale, intent);
    else if (r.name === 'results') await resultsView(stale);
    else if (r.name === 'history') await historyView(r.arg, stale);
    else if (r.name === 'topics' && r.arg) await topicsView(r.arg, stale);
    else location.replace('#/');
  } catch (err) {
    if (!stale()) errorView(err);
  }
}

function show(html, { title = 'Practice Tests', style = '', focus = true, scroll = true } = {}) {
  app.innerHTML = html;
  app.setAttribute('style', style);
  document.title = title;
  wrapTables(app);
  if (scroll) {
    // 'instant' also cancels a smooth scroll still running from the previous screen.
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    } catch {
      window.scrollTo(0, 0);
    }
  }
  if (focus) {
    const h = app.querySelector('[data-autofocus]');
    if (h) h.focus({ preventScroll: true });
  }
}

/** Wide tables scroll sideways inside their own box instead of breaking the layout. */
function wrapTables(root) {
  root.querySelectorAll('table').forEach((t) => {
    if (t.parentElement && t.parentElement.classList.contains('table-wrap')) return;
    const w = document.createElement('div');
    w.className = 'table-wrap';
    w.tabIndex = 0;
    w.setAttribute('role', 'region');
    w.setAttribute('aria-label', 'Table (scroll sideways if needed)');
    t.replaceWith(w);
    w.appendChild(t);
    // Number-only cells are centred; when a whole column is numbers, its header is centred too.
    const cols = new Map(); // column index -> { cells, nums, heads }
    t.querySelectorAll('tr').forEach((tr) => {
      let c = 0;
      for (const cell of tr.children) {
        const col = cols.get(c) || { cells: 0, nums: 0, heads: [] };
        if (cell.tagName === 'TH') col.heads.push(cell);
        else {
          col.cells++;
          const txt = cell.textContent.trim();
          if (/\d/.test(txt) && /^[\d.,%\s–-]+$/.test(txt)) {
            cell.classList.add('num');
            col.nums++;
          }
        }
        cols.set(c, col);
        c += Math.max(1, Number(cell.getAttribute('colspan')) || 1);
      }
    });
    cols.forEach((col) => {
      if (col.cells && col.nums === col.cells) col.heads.forEach((th) => th.classList.add('num'));
    });
  });
  requestAnimationFrame(markScrollableTables);
  // Layout can still change once pictures arrive and fonts settle; re-check then.
  root.querySelectorAll('img').forEach((img) => {
    if (!img.complete) img.addEventListener('load', () => requestAnimationFrame(markScrollableTables), { once: true });
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => requestAnimationFrame(markScrollableTables));
}

/** Show a "swipe sideways" hint ABOVE tables that are wider than their box (below could be out of view). */
function markScrollableTables() {
  app.querySelectorAll('.table-wrap').forEach((w) => {
    const wide = w.scrollWidth > w.clientWidth + 2;
    const prev = w.previousElementSibling;
    const hint = prev && prev.classList.contains('table-hint') ? prev : null;
    w.classList.toggle('is-wide', wide);
    if (wide && !hint) w.insertAdjacentHTML('beforebegin', '<p class="table-hint" aria-hidden="true">↔ Swipe the table sideways to see more</p>');
    else if (!wide && hint) hint.remove();
  });
}

function errorParts(err) {
  if (err instanceof AppError) return err;
  return { kind: 'other', message: 'Something went wrong.', detail: err && err.message ? err.message : String(err) };
}

function errorView(err) {
  console.warn(err);
  const e = errorParts(err);
  const network = e.kind === 'network';
  const onHome = parseRoute().name === 'home';
  const retry = e.kind !== 'missing';
  show(`
    <main class="page narrow page--error">
      <div class="topbar">
        <span class="brand"><span class="brand__logo" aria-hidden="true">✏️</span> Practice Tests</span>
      </div>
      <section class="card error-card" role="alert">
        <div class="error-card__icon" aria-hidden="true">${e.kind === 'missing' ? '🔎' : '🌧️'}</div>
        <h1 tabindex="-1" data-autofocus>${e.kind === 'missing' ? "We couldn't find that test" : 'Oops — something went wrong'}</h1>
        <p class="error-card__msg">${esc(e.message)}</p>
        ${network ? '<p class="muted">Check your internet connection and try again.</p>' : ''}
        <div class="btn-row btn-row--center">
          ${retry ? '<button class="btn btn-primary" type="button" data-action="reload">Try again</button>' : ''}
          ${onHome ? '' : `<a class="btn ${retry ? 'btn-secondary' : 'btn-primary'}" href="#/">Home</a>`}
        </div>
        ${e.detail ? `<details class="tech small muted"><summary>Details for a grown-up</summary><p>${esc(e.detail)}</p></details>` : ''}
      </section>
    </main>`);
}

function loadingView() {
  show(`<main class="page narrow"><p class="loading" role="status"><span class="spinner" aria-hidden="true"></span> Loading…</p></main>`, { focus: false });
}

// ---------------------------------------------------------------------------
// Shared stats helpers
// ---------------------------------------------------------------------------
function summarize(history) {
  if (!history.length) return null;
  const pcts = history.map((a) => pct(a.score, a.total));
  const best = history.reduce((b, a) => (pct(a.score, a.total) > pct(b.score, b.total) ? a : b));
  return {
    attempts: history.length,
    best,
    bestPct: Math.max(...pcts),
    last: history[history.length - 1],
    prev: history.length > 1 ? history[history.length - 2] : null,
    avg: Math.round(pcts.reduce((s, x) => s + x, 0) / pcts.length),
  };
}

const MIN_TOPIC_SAMPLE = 3; // fewer answers than this = "not enough yet"

/** Per-section accuracy across all attempts: [{ s, right, total, p }]. */
function sectionStats(history) {
  const sec = new Map();
  for (const a of history) {
    for (const row of Array.isArray(a.items) ? a.items : []) {
      if (!Array.isArray(row)) continue;
      const s = row[1] || 'Other';
      const e = sec.get(s) || { right: 0, total: 0 };
      e.total++;
      e.right += row[2] ? 1 : 0;
      sec.set(s, e);
    }
  }
  return [...sec.entries()].map(([s, e]) => ({ s, ...e, p: pct(e.right, e.total) }));
}

const band = (p) => (p >= 80 ? 'good' : p >= 60 ? 'ok' : 'weak');

// ---------------------------------------------------------------------------
// Home
// ---------------------------------------------------------------------------
async function homeView(stale) {
  loadingView();
  const tests = await loadTests();
  const banks = await Promise.all(tests.map((t) => loadBank(t).then((b) => ({ ok: true, b }), (e) => ({ ok: false, e }))));
  if (stale()) return;

  const cards = tests.map((t, i) => {
    const th = themeFor(t);
    const bank = banks[i];
    const h = store.getHistory(t.id);
    const sum = summarize(fullTests(h));
    // A stored in-progress test that is corrupt or stale is dropped rather than offered.
    const raw = store.getCurrent(t.id);
    const cur = validCurrent(raw);
    if (raw && !cur) store.clearCurrent(t.id);
    const per = t.questionsPerTest || 10;
    const done = cur ? cur.items.filter((x) => x.checked).length : 0;
    const n = bank.ok ? bank.b.length : 0;

    let info = '';
    if (bank.ok && n) {
      if (!sum) {
        // With a test in progress the resume strip below is the only banner.
        const topics = new Set(bank.b.map((q) => q.section).filter(Boolean)).size;
        if (!cur) info = `<p class="test-card__intro"><span aria-hidden="true">${th.emoji}</span> ${n} questions${topics ? ` across ${topics} ${topics === 1 ? 'topic' : 'topics'}` : ''}. Each test picks ${Math.min(per, n)}${t.core && t.core.perTest ? `, including ${t.core.perTest} from your teacher's review` : ''}, favouring ones you haven't seen yet.</p>`;
      } else {
        const ids = new Set(bank.b.map((q) => q.id));
        const explored = Object.keys(store.getSeen(t.id)).filter((id) => ids.has(id)).length;
        const lastP = pct(sum.last.score, sum.last.total);
        let trend = '';
        if (sum.prev) {
          const d = lastP - pct(sum.prev.score, sum.prev.total);
          if (d > 0) trend = `<span class="trend trend--up" title="Up from last time"><span aria-hidden="true">↑</span><span class="sr-only">up from the test before</span></span>`;
          else if (d < 0) trend = `<span class="trend trend--down" title="Down from last time"><span aria-hidden="true">↓</span><span class="sr-only">down from the test before</span></span>`;
        }
        const weakest = sectionStats(h)
          .filter((x) => x.total >= MIN_TOPIC_SAMPLE && x.p < 80)
          .sort((a, b) => a.p - b.p || b.total - a.total)[0];
        info = `
          <dl class="stats stats--3">
            <div class="stat"><dt>Best</dt><dd>${sum.bestPct}%<small>${sum.best.score}/${sum.best.total}</small></dd></div>
            <div class="stat"><dt>Last</dt><dd>${lastP}%${trend}<small>${sum.last.score}/${sum.last.total}</small></dd></div>
            <div class="stat stat--explored"><dt>Explored</dt><dd>${explored}<span class="stat__of"> / ${n}</span>
              <span class="mini-bar" aria-hidden="true"><span style="width:${Math.max(2, pct(explored, n))}%"></span></span></dd></div>
          </dl>
          <p class="test-card__meta">${sum.attempts} ${sum.attempts === 1 ? 'test' : 'tests'} taken${
            weakest
              ? ` · Weakest topic: <b>${esc(weakest.s)}</b> <button class="link-btn" type="button" data-action="practise-topic" data-id="${esc(t.id)}" data-section="${esc(weakest.s)}">practise it →</button>`
              : ''
          }</p>`;
      }
    }

    return `
      <article class="test-card" style="${themeStyle(t)}">
        <div class="test-card__head">
          <span class="test-card__emoji" aria-hidden="true">${th.emoji}</span>
          <div>
            <p class="subject-chip">${esc(t.subject || 'Practice')}</p>
            <h2 class="test-card__title">${esc(t.title || t.id)}</h2>
          </div>
        </div>
        ${t.description ? `<p class="test-card__desc">${esc(t.description)}</p>` : ''}
        ${info}
        ${
          !bank.ok
            ? `<p class="notice notice--error" role="alert">${esc(errorParts(bank.e).message)}</p>
               <button class="btn btn-secondary btn-block" type="button" data-action="reload">Try again</button>`
            : n === 0
              ? `<p class="notice">No questions yet — check back soon!</p>`
              : cur
                ? `<div class="resume">
                     <p class="resume__text"><span aria-hidden="true">📝</span> <b>${cur.topic ? `Topic practice: ${esc(cur.topic)}` : 'Test in progress'}</b> · ${done} of ${cur.items.length} answered</p>
                     <div class="progress progress--mini" aria-hidden="true"><span style="width:${(100 * done) / cur.items.length}%"></span></div>
                   </div>
                   <a class="btn btn-primary btn-big btn-block" href="#/test/${encodeURIComponent(t.id)}">Continue test</a>
                   <button class="btn btn-quiet btn-block" type="button" data-action="restart" data-id="${esc(t.id)}">Start a new test instead</button>`
                : `<a class="btn btn-primary btn-big btn-block" href="#/test/${encodeURIComponent(t.id)}">Start practice test <span aria-hidden="true">→</span></a>
                   <a class="btn btn-secondary btn-big btn-block" href="#/topics/${encodeURIComponent(t.id)}"><span aria-hidden="true">🎯</span> Practise one topic</a>
                   <p class="test-card__foot">${Math.min(per, n)} questions · no timer · learn as you go</p>`
        }
      </article>`;
  });

  show(`
    <main class="page">
      <header class="hero">
        <div class="topbar">
          <span class="brand"><span class="brand__logo" aria-hidden="true">✏️</span> Practice Tests</span>
          <a class="btn btn-quiet btn-small" href="#/history"><span aria-hidden="true">📊</span> History</a>
        </div>
        <h1 tabindex="-1" data-autofocus>Ready to practise? <span aria-hidden="true">✨</span></h1>
        <p class="hero__lead">Short tests, one question at a time. Check each answer, read why it's right, and watch your scores grow.</p>
      </header>
      ${tests.length ? `<section class="test-list" aria-label="Tests">${cards.join('')}</section>` : `<section class="card"><p>No tests have been added yet.</p></section>`}
      ${store.canSave() ? '' : `<p class="notice notice--save" role="note"><span aria-hidden="true">💾</span> This browser isn't letting the site save anything, so scores will be lost when the page closes. (Private Browsing or a Safari setting can cause this.)</p>`}
      <footer class="page-foot"><a href="#/history">See your history and weak topics →</a></footer>
    </main>`);
}

// ---------------------------------------------------------------------------
// Quiz
// ---------------------------------------------------------------------------
function newTest(test, bank, topic = null) {
  const pool = topic ? bank.filter((q) => q.section === topic) : bank;
  const items = selectQuestions(pool.length ? pool : bank, {
    count: test.questionsPerTest || 10,
    mix: test.mix,
    seen: store.getSeen(test.id),
    prevIds: store.getPrevIds(test.id),
    // A one-topic test uses every question of that topic: no teacher-question quota or topic spread.
    ...(topic && pool.length ? { maxPerSection: 99, maxImages: 3 } : { core: test.core }),
  });
  const byId = new Map(bank.map((q) => [q.id, q]));
  const cur = {
    testId: test.id,
    topic: topic && pool.length ? topic : null,
    startedAt: Date.now(),
    idx: 0,
    // Each item keeps a snapshot of its question so a resumed test is identical even if the bank changed.
    items: items.map((it) => ({ id: it.id, order: it.order, q: byId.get(it.id), picked: null, checked: false })),
  };
  store.setPrevIds(test.id, items.map((x) => x.id));
  store.setCurrent(test.id, cur);
  return cur;
}

/** Check a stored in-progress test; drop broken items. Returns null if nothing usable is left. */
function validCurrent(cur) {
  if (!cur || typeof cur !== 'object' || !Array.isArray(cur.items) || cur.finished) return null;
  cur.items = cur.items.filter(
    (it) =>
      it && validQuestion(it.q) && Array.isArray(it.order) &&
      it.order.length === it.q.choices.length &&
      [...it.order].sort((a, b) => a - b).every((v, i) => v === i),
  );
  if (!cur.items.length) return null;
  cur.items.forEach((it) => {
    if (it.picked != null && !(Number.isInteger(it.picked) && it.picked >= 0 && it.picked < it.q.choices.length)) it.picked = null;
    if (it.picked == null) it.checked = false;
  });
  cur.idx = Math.min(Math.max(0, cur.idx | 0), cur.items.length - 1);
  return cur;
}

/** Number of correct answers in a row ending at item `idx`. */
function streakAt(cur, idx) {
  let n = 0;
  for (let i = idx; i >= 0; i--) {
    const x = cur.items[i];
    if (x.checked && x.picked === x.q.answer) n++;
    else break;
  }
  return n;
}

async function quizView(testId, stale, intent = { start: true, first: false }) {
  loadingView();
  const test = await findTest(testId);
  if (stale()) return;
  if (!test) throw new AppError('missing', "That test isn't on the list any more. Pick one from the home page.", `No test with id "${testId}" in tests.json.`);
  const raw = store.getCurrent(test.id);
  let cur = validCurrent(raw);
  if (!cur && !intent.start && !intent.first) {
    // Reached #/test/… with the back/forward gesture and nothing to resume: don't start a test she
    // didn't ask for (it would also overwrite the "previous test" list). Home has the Start button.
    location.replace('#/');
    return;
  }
  if (!cur) {
    if (raw) store.clearCurrent(test.id);
    const bank = await loadBank(test);
    if (stale()) return;
    if (!bank.length) throw new AppError('empty', 'This test has no questions yet. Check back soon!', `${test.path} has no valid questions.`);
    cur = newTest(test, bank, intent.topic || null);
  }
  const th = themeFor(test);
  const save = () => store.setCurrent(test.id, cur);

  const setBarHeight = () => {
    const bar = app.querySelector('.quiz-bar');
    const act = app.querySelector('.action-bar');
    const quiz = app.querySelector('.quiz');
    if (bar && quiz) quiz.style.setProperty('--quizbar-h', `${bar.offsetHeight}px`);
    if (act && quiz) quiz.style.setProperty('--actionbar-h', `${act.offsetHeight}px`);
    // Where the landscape passage pane starts on the page (just under "Question 3 of 10").
    const meta = app.querySelector('.has-stimulus .q-meta');
    if (meta && quiz) {
      const top = meta.getBoundingClientRect().bottom + window.scrollY + (parseFloat(getComputedStyle(meta).marginBottom) || 0);
      quiz.style.setProperty('--stim-top', `${Math.round(top)}px`);
    }
  };

  // Landscape two-pane view: the passage/diagram pane scrolls inside itself. iPad hides scrollbars,
  // so fade the bottom edge and show a "Scroll for more" pill until she reaches the end.
  const updateStimulus = () => {
    const box = app.querySelector('.q-stimulus');
    const pill = app.querySelector('.more-hint');
    if (!box || !pill) return;
    const overflow = box.scrollHeight - box.clientHeight > 4;
    const more = overflow && box.scrollTop + box.clientHeight < box.scrollHeight - 4;
    box.classList.toggle('is-scrollable', more);
    box.tabIndex = overflow ? 0 : -1; // let a keyboard scroll it too
    pill.hidden = !more;
  };

  // Portrait: when the last answer is hidden under the action bar, the empty "Pick an answer" button
  // gets a ↓ so she knows to scroll and read every option first.
  let lastChoiceObserver = null;
  const watchLastChoice = () => {
    if (lastChoiceObserver) lastChoiceObserver.disconnect();
    lastChoiceObserver = null;
    const last = app.querySelector('.choice:last-child');
    const act = app.querySelector('.action-bar');
    if (!last || !act || !('IntersectionObserver' in window)) return;
    lastChoiceObserver = new IntersectionObserver(
      ([e]) => {
        const btn = app.querySelector('[data-action="check"][disabled]');
        if (btn) btn.classList.toggle('has-more', e.intersectionRatio < 0.98);
      },
      { rootMargin: `0px 0px -${act.offsetHeight}px 0px`, threshold: [0, 0.5, 0.98, 1] },
    );
    lastChoiceObserver.observe(last);
  };

  const render = () => {
    const it = cur.items[cur.idx];
    const q = it.q;
    const n = cur.items.length;
    const answered = cur.items.filter((x) => x.checked).length;
    const diff = DIFFICULTIES.includes(q.difficulty) ? q.difficulty : null;
    const kind = choiceKind(q);
    const stimulus =
      (q.passage
        ? `<section class="passage" aria-label="Read this first"><p class="passage__label"><span aria-hidden="true">📖</span> Read this first</p><div class="passage__body rich">${trusted(q.passage)}</div></section>`
        : '') +
      (q.image
        ? `<figure class="q-figure">
             <button class="q-figure__btn" type="button" data-action="zoom" aria-label="Enlarge picture">
               <img src="${esc(testAsset(test, q.image))}" alt="${esc(q.imageAlt || '')}" decoding="async">
               <span class="q-figure__hint" aria-hidden="true">🔍 Tap to zoom</span>
             </button>
           </figure>`
        : '');
    show(
      `
      <div class="quiz${stimulus ? ' quiz--split' : ''}">
        <header class="quiz-bar">
          <div class="quiz-bar__inner">
            <button class="btn btn-quiet btn-small" type="button" data-action="quit"><span aria-hidden="true">✕</span> Quit</button>
            <p class="quiz-bar__title"><span aria-hidden="true">${th.emoji}</span> ${cur.topic ? `Topic: ${esc(cur.topic)}` : esc(test.title || test.id)}</p>
            <span aria-hidden="true"></span>
          </div>
          <div class="progress" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="${n}" aria-valuenow="${answered}" aria-valuetext="${answered} of ${n} answered">
            <span style="width:${(100 * answered) / n}%"></span>
          </div>
        </header>
        <main class="page quiz-main${stimulus ? ' has-stimulus' : ''}">
          <div class="q-meta">
            <h1 class="q-num" tabindex="-1" data-autofocus>Question ${cur.idx + 1} <span>of ${n}</span></h1>
            ${diff ? `<span class="badge badge--${diff}">${diff[0].toUpperCase() + diff.slice(1)}</span>` : ''}
          </div>
          ${
            stimulus
              ? `<div class="q-stimulus-wrap">
                   <div class="q-stimulus${q.passage ? ' q-stimulus--passage' : ''}">${stimulus}</div>
                   <button class="more-hint" type="button" data-action="more" hidden><span aria-hidden="true">↓</span> Scroll for more</button>
                 </div>`
              : ''
          }
          <div class="q-work">
            <div class="q-text rich" id="q-text">${trusted(q.question)}</div>
            <div class="choices choices--${kind}" role="group" aria-labelledby="q-text">${choicesHtml(it)}</div>
            <div id="feedback">${it.checked ? feedbackHtml(it, streakAt(cur, cur.idx)) : ''}</div>
          </div>
        </main>
        <div class="action-bar"><div class="action-bar__inner">${actionHtml(it, cur.idx === n - 1)}</div></div>
      </div>`,
      { title: `Question ${cur.idx + 1} · ${test.title || 'Practice test'}`, style: themeStyle(test) },
    );
    setBarHeight();
    app.querySelectorAll('.q-figure img').forEach((img) => {
      img.addEventListener('error', () => {
        img.closest('.q-figure').innerHTML = `<p class="notice notice--error">The picture for this question couldn't be loaded.</p>`;
        updateStimulus();
      });
      if (!img.complete) img.addEventListener('load', () => updateStimulus(), { once: true });
    });
    const box = app.querySelector('.q-stimulus');
    if (box) box.addEventListener('scroll', updateStimulus, { passive: true });
    requestAnimationFrame(updateStimulus);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => requestAnimationFrame(updateStimulus));
    if (!it.checked && it.picked == null) requestAnimationFrame(watchLastChoice);
    else if (lastChoiceObserver) lastChoiceObserver.disconnect();
  };

  const refresh = () => {
    // Update choices/feedback/button in place (keeps scroll position and images).
    const it = cur.items[cur.idx];
    app.querySelector('.choices').innerHTML = choicesHtml(it);
    const fb = app.querySelector('#feedback');
    fb.innerHTML = it.checked ? feedbackHtml(it, streakAt(cur, cur.idx)) : '';
    wrapTables(fb);
    app.querySelector('.action-bar__inner').innerHTML = actionHtml(it, cur.idx === cur.items.length - 1);
    const answered = cur.items.filter((x) => x.checked).length;
    const bar = app.querySelector('.progress');
    bar.setAttribute('aria-valuenow', answered);
    bar.setAttribute('aria-valuetext', `${answered} of ${cur.items.length} answered`);
    bar.firstElementChild.style.width = `${(100 * answered) / cur.items.length}%`;
  };

  const pick = (k) => {
    const it = cur.items[cur.idx];
    if (cur.finished || it.checked || k < 0 || k >= it.order.length) return;
    it.picked = it.order[k];
    save();
    refresh();
    const btn = app.querySelector(`.choice[data-k="${k}"]`);
    if (btn) btn.focus({ preventScroll: true });
  };

  // A quick double tap on "Check answer" must not also press the "Next question" button that
  // replaces it, or she'd skip the feedback. Next is ignored for a moment after checking.
  const NEXT_GUARD_MS = 700;
  let checkedAt = -Infinity;

  const check = () => {
    const it = cur.items[cur.idx];
    if (cur.finished || it.checked || it.picked == null) return;
    checkedAt = performance.now();
    if (lastChoiceObserver) lastChoiceObserver.disconnect();
    it.checked = true;
    store.markSeen(test.id, it.id);
    save();
    refresh();
    const fb = app.querySelector('.feedback');
    if (fb) {
      // Scroll so the whole feedback panel sits above the sticky action bar.
      requestAnimationFrame(() => {
        const bar = app.querySelector('.action-bar');
        const top = app.querySelector('.quiz-bar');
        const r = fb.getBoundingClientRect();
        const bottomLimit = window.innerHeight - (bar ? bar.offsetHeight : 0) - 28; // clear of the bar's fade
        const topLimit = (top ? top.offsetHeight : 72) + 12;
        let dy = r.bottom - bottomLimit;
        if (r.top - dy < topLimit) dy = r.top - topLimit; // never push the top out of view
        if (dy > 0) dy = avoidSlicedLine(dy, (top ? top.offsetHeight : 72) + 2, r.top - topLimit);
        if (dy > 0) window.scrollBy({ top: dy, behavior: reducedMotion() ? 'auto' : 'smooth' });
      });
      const next = app.querySelector('[data-action="next"]');
      if (next) {
        next.focus({ preventScroll: true });
        // Visibly "arm" the button during the double-tap guard instead of silently ignoring taps.
        next.classList.add('is-cooling');
        next.setAttribute('aria-disabled', 'true');
        next.style.setProperty('--cool-ms', `${NEXT_GUARD_MS}ms`);
        setTimeout(() => {
          next.classList.remove('is-cooling');
          next.removeAttribute('aria-disabled');
        }, NEXT_GUARD_MS);
      }
    }
  };

  const next = () => {
    const it = cur.items[cur.idx];
    if (cur.finished || !it.checked) return;
    if (performance.now() - checkedAt < NEXT_GUARD_MS) return;
    if (cur.idx < cur.items.length - 1) {
      cur.idx++;
      save();
      render();
    } else {
      finish(test, cur);
    }
  };

  const onClick = async (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || !app.contains(el)) return;
    const a = el.dataset.action;
    if (a === 'pick') pick(Number(el.dataset.k));
    else if (a === 'check') check();
    else if (a === 'next') next();
    else if (a === 'zoom') openZoom(el.querySelector('img'));
    else if (a === 'more') {
      const box = app.querySelector('.q-stimulus');
      if (box) box.scrollBy({ top: Math.round(box.clientHeight * 0.7), behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
    else if (a === 'quit') {
      const done = cur.items.filter((x) => x.checked).length;
      const ok = await confirmDialog({
        title: 'Quit this test?',
        body: done
          ? `You've answered ${done} of ${cur.items.length}. If you quit now, this test won't count.`
          : "You haven't answered any questions yet. If you quit now, this test won't count.",
        ok: 'Quit test',
        cancel: 'Keep going',
        okClass: 'btn-danger-quiet',
        cancelClass: 'btn-primary',
      });
      if (ok) {
        store.clearCurrent(test.id);
        // replace(), not a new entry: a back swipe right after quitting must not land on
        // #/test/… again and quietly start a brand-new test.
        location.replace('#/');
      }
    }
  };
  const onKey = (e) => {
    if (document.querySelector('.overlay') || e.metaKey || e.ctrlKey || e.altKey) return;
    const it = cur.items[cur.idx];
    const k = e.key.length === 1 ? keyToChoice(it, e.key) : -1;
    if (k >= 0 && !it.checked) {
      e.preventDefault();
      pick(k);
    } else if (e.key === 'Enter' && !it.checked && it.picked != null && e.target.closest('.choice[aria-pressed="true"]')) {
      // Enter on the already-selected answer confirms it.
      e.preventDefault();
      check();
    } else if (e.key === 'Enter' && !e.target.closest('button, a, summary')) {
      e.preventDefault();
      if (it.checked) next();
      else check();
    }
  };
  const onResize = () => {
    setBarHeight();
    updateStimulus();
  };
  app.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  cleanup = () => {
    app.removeEventListener('click', onClick);
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    if (lastChoiceObserver) lastChoiceObserver.disconnect();
  };
  render();
}

/**
 * Scrolling by `dy` can leave a line of the question (or of a passage in the page flow) sliced in
 * half under the quiz bar. Nudge the scroll so the bar's edge falls between lines: scroll a little
 * further if that still keeps the feedback's top in view (`maxDy`), otherwise a little less.
 */
function avoidSlicedLine(dy, barBottom, maxDy) {
  const edge = barBottom + dy; // where the bar's bottom edge will be, in today's viewport coordinates
  for (const el of app.querySelectorAll('.q-stimulus .passage, .q-text')) {
    const pane = el.closest('.q-stimulus');
    if (pane && getComputedStyle(pane).overflowY !== 'visible') continue; // landscape pane scrolls by itself
    const box = el.getBoundingClientRect();
    if (box.bottom <= edge || box.top >= edge) continue;
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.nodeValue.trim()) continue;
      range.selectNodeContents(n);
      for (const line of range.getClientRects()) {
        if (line.top >= edge || line.bottom <= edge) continue;
        const further = line.bottom + 2 - barBottom; // hide the whole line
        const less = line.top - 2 - barBottom; // show the whole line
        return further <= maxDy ? further : Math.max(0, less);
      }
    }
  }
  return dy;
}

/**
 * Keyboard shortcut → displayed choice index. Normal questions use the A/B/C/D badges; diagram
 * questions use the label printed on the card (so "E" picks the card that says E); True/False use T/F.
 */
function keyToChoice(it, key) {
  const K = key.toUpperCase();
  const kind = choiceKind(it.q);
  if (kind === 'letters') return it.order.findIndex((orig) => plain(it.q.choices[orig]) === K);
  if (kind === 'tf') {
    if (K !== 'T' && K !== 'F') return -1;
    return it.order.findIndex((orig) => plain(it.q.choices[orig]).toUpperCase()[0] === K);
  }
  const k = LETTERS.indexOf(K);
  return k < it.order.length ? k : -1;
}

function choicesHtml(it) {
  const q = it.q;
  const kind = choiceKind(q);
  return it.order
    .map((orig, k) => {
      const selected = it.picked === orig;
      const isAnswer = orig === q.answer;
      let cls = 'choice';
      let mark = '';
      let sr = '';
      if (it.checked) {
        if (isAnswer) {
          cls += ' is-correct';
          mark = '✓';
          sr = selected ? ' (your answer, correct)' : ' (correct answer)';
        } else if (selected) {
          cls += ' is-wrong';
          mark = '✗';
          sr = ' (your answer, incorrect)';
        } else cls += ' is-dim';
      } else if (selected) cls += ' is-selected';
      const text = inlineHtml(q.choices[orig]);
      const body =
        kind === 'letters'
          ? `<span class="choice__letter" aria-hidden="true">${text}</span><span class="sr-only">${text}${sr}</span>`
          : kind === 'tf'
            ? `<span class="choice__text">${text}<span class="sr-only">${sr}</span></span>`
            : `<span class="choice__letter" aria-hidden="true">${LETTERS[k]}</span>
               <span class="choice__text"><span class="sr-only">${LETTERS[k]}. </span>${text}<span class="sr-only">${sr}</span></span>`;
      return `<button class="${cls}" type="button" data-action="pick" data-k="${k}" aria-pressed="${selected}"${it.checked ? ' aria-disabled="true"' : ''}>
          ${body}
          <span class="choice__mark" aria-hidden="true">${mark}</span>
        </button>`;
    })
    .join('');
}

function feedbackHtml(it, streak = 0) {
  const q = it.q;
  const ok = it.picked === q.answer;
  return `
    <section class="feedback ${ok ? 'feedback--ok' : 'feedback--bad'}" role="status" aria-live="polite">
      <h2 class="feedback__head"><span class="feedback__icon" aria-hidden="true">${ok ? '🎉' : '💡'}</span>${ok ? 'Correct!' : 'Not quite'}
        ${ok && streak >= 3 ? `<span class="feedback__streak"><span aria-hidden="true">🔥</span> ${streak} in a row!</span>` : ''}</h2>
      ${ok ? '' : `<p class="feedback__answer">The answer is <b>${answerLabel(q, it.order, q.answer)}</b></p>`}
      ${q.explanation ? `<div class="feedback__explain rich">${trusted(q.explanation)}</div>` : ''}
    </section>`;
}

function actionHtml(it, last) {
  if (!it.checked) {
    return `<button class="btn btn-primary btn-big btn-block" type="button" data-action="check"${it.picked == null ? ' disabled' : ''}>
      ${it.picked == null ? 'Pick an answer<span class="more-arrow" aria-hidden="true"> ↓</span>' : 'Check answer'}</button>`;
  }
  return `<button class="btn btn-primary btn-big btn-block" type="button" data-action="next">
    ${last ? 'See results <span aria-hidden="true">🏁</span>' : 'Next question <span aria-hidden="true">→</span>'}</button>`;
}

function finish(test, cur) {
  // Idempotent: a double tap on "See results" must not save the attempt twice.
  if (cur.finished) return;
  cur.finished = true;
  const btn = app.querySelector('[data-action="next"]');
  if (btn) btn.disabled = true;
  const items = cur.items.map((it) => ({
    q: it.q,
    order: it.order,
    picked: it.picked,
    correct: it.picked === it.q.answer,
  }));
  const score = items.filter((x) => x.correct).length;
  const missed = [...new Set(items.filter((x) => !x.correct).map((x) => x.q.section || 'Other'))];
  const at = Date.now();
  store.clearCurrent(test.id);
  store.addHistory(test.id, {
    at,
    ...(cur.topic ? { topic: cur.topic } : {}),
    score,
    total: items.length,
    missed,
    items: items.map((x) => [x.q.id, x.q.section || 'Other', x.correct ? 1 : 0]),
  });
  store.setLastResult({ testId: test.id, topic: cur.topic || null, at, score, total: items.length, items });
  // replace() so the back gesture from Results goes Home, not into a finished test.
  location.replace('#/results');
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------
function message(p) {
  if (p === 100) return ['Perfect score! 🌟', 'You got every single one. You really know this unit!'];
  if (p >= 90) return ['Amazing work! 🎉', 'Almost perfect — you clearly know your stuff.'];
  if (p >= 70) return ['Great job! 💪', 'You know most of this. Review the topics below to make it even stronger.'];
  if (p >= 50) return ['Good effort! 👍', "You're getting there. Read the explanations below, then try a new test."];
  return ['Keep going! 🌱', 'Every practice test helps you learn. Check the explanations below — the next one will feel easier.'];
}

/** Progress chips for the results screen, compared with her earlier attempts. */
function progressChips(testId, r) {
  // Compare like with like: full tests with full tests, a topic test with earlier tests on that topic.
  const h = store.getHistory(testId).filter((a) => (a.topic || null) === (r.topic || null));
  const before = h.filter((a) => a.at < r.at);
  const p = pct(r.score, r.total);
  const chips = [];
  let newBest = false;
  if (!before.length) {
    chips.push('<span aria-hidden="true">🌱</span> First test done!');
  } else {
    const prevBest = Math.max(...before.map((a) => pct(a.score, a.total)));
    if (p > prevBest) {
      newBest = true;
      chips.push('<span aria-hidden="true">🏆</span> New personal best!');
    }
    const last = before[before.length - 1];
    const diff = last.total === r.total ? r.score - last.score : p - pct(last.score, last.total);
    const unit = last.total === r.total ? '' : '%';
    if (diff > 0) chips.push(`<span aria-hidden="true">⬆️</span> +${diff}${unit} since last time`);
  }
  const week = h.filter((a) => a.at > r.at - 7 * DAY && a.at <= r.at).length;
  if (week >= 2) chips.push(`<span aria-hidden="true">🔥</span> ${week} tests this week`);
  return { html: chips.map((c) => `<li class="chip--win">${c}</li>`).join(''), newBest };
}

async function resultsView(stale) {
  const r = store.getLastResult();
  // Anything unexpected in the stored result (older format, partial write) just goes Home quietly.
  if (r && Array.isArray(r.items)) {
    r.items = r.items.filter((x) => x && x.q && Array.isArray(x.q.choices) && Array.isArray(x.order));
  }
  if (!r || typeof r !== 'object' || !Array.isArray(r.items) || !r.items.length || typeof r.testId !== 'string') {
    location.replace('#/');
    return;
  }
  if (!Number.isFinite(r.total) || r.total <= 0) r.total = r.items.length;
  if (!Number.isFinite(r.score)) r.score = r.items.filter((x) => x.correct).length;
  const tests = await loadTests().catch(() => []);
  if (stale()) return;
  const test = tests.find((t) => t.id === r.testId) || { id: r.testId, title: 'Practice test', path: `tests/${r.testId}/questions.json` };
  const p = pct(r.score, r.total);
  const [head, sub] = message(p);
  const missedBySection = new Map();
  r.items.filter((x) => !x.correct).forEach((x) => {
    const s = x.q.section || 'Other';
    missedBySection.set(s, (missedBySection.get(s) || 0) + 1);
  });
  const topics = [...missedBySection.entries()].sort((a, b) => b[1] - a[1]);
  const R = 52;
  const C = 2 * Math.PI * R;
  const ringBand = p >= 80 ? '' : p >= 50 ? ' score-ring--mid' : ' score-ring--low';
  const chips = progressChips(test.id, r);

  const review = r.items
    .map((x, i) => {
      const q = x.q;
      const ctx = q.passage ? plain(q.passage) : '';
      return `
      <details class="review-item ${x.correct ? 'is-ok' : 'is-bad'}" data-section="${esc(q.section || 'Other')}">
        <summary>
          <span class="review-item__icon" aria-hidden="true">${x.correct ? '✓' : '✗'}</span>
          <span class="review-item__num">${i + 1}</span>
          <span class="review-item__text">
            ${ctx ? `<span class="review-item__ctx"><span aria-hidden="true">📖</span> ${esc(ctx.length > 90 ? ctx.slice(0, 90) + '…' : ctx)}</span>` : ''}
            <span class="review-item__q">${esc(plain(q.question))}</span>
            <span class="review-item__open-label" aria-hidden="true">${x.correct ? 'Correct' : 'Missed'} · ${esc(q.section || 'Other')}</span>
          </span>
          <span class="sr-only">${x.correct ? 'correct' : 'incorrect'}</span>
          <span class="review-item__chev" aria-hidden="true"></span>
        </summary>
        <div class="review-item__body">
          ${q.passage ? `<div class="passage passage--small rich">${trusted(q.passage)}</div>` : ''}
          ${q.image ? `<img class="review-item__img" src="${esc(testAsset(test, q.image))}" alt="${esc(q.imageAlt || '')}" loading="lazy">` : ''}
          <div class="rich review-item__stem">${trusted(q.question)}</div>
          <dl class="answer-pair">
            <div class="${x.correct ? 'is-ok' : 'is-bad'}"><dt>Your answer</dt><dd>${answerLabel(q, x.order, x.picked)}</dd></div>
            ${x.correct ? '' : `<div class="is-ok"><dt>Correct answer</dt><dd>${answerLabel(q, x.order, q.answer)}</dd></div>`}
          </dl>
          ${q.explanation ? `<div class="explain rich"><b>Why:</b> ${trusted(q.explanation)}</div>` : ''}
        </div>
      </details>`;
    })
    .join('');

  show(
    `
    <main class="page results">
      <div class="topbar">
        <a class="btn btn-quiet btn-small" href="#/"><span aria-hidden="true">←</span> Home</a>
        <a class="btn btn-quiet btn-small" href="#/history/${encodeURIComponent(test.id)}"><span aria-hidden="true">📊</span> History</a>
      </div>
      <section class="card score-card ${p >= 90 ? 'score-card--great' : ''}">
        <p class="score-card__test">${r.topic ? `<span aria-hidden="true">🎯</span> Topic practice · ${esc(r.topic)}` : `${esc(test.subject ? test.subject + ' · ' : '')}${esc(test.title || '')}`}</p>
        <div class="score-ring${ringBand}" role="img" aria-label="Score ${r.score} out of ${r.total}, ${p} percent">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle class="score-ring__track" cx="60" cy="60" r="${R}"></circle>
            <circle class="score-ring__value" cx="60" cy="60" r="${R}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - p / 100)}" style="--c:${C}"></circle>
          </svg>
          <div class="score-ring__label" aria-hidden="true"><strong>${r.score}<small>/${r.total}</small></strong><span>${p}%</span></div>
        </div>
        <h1 tabindex="-1" data-autofocus>${head}</h1>
        <p class="score-card__msg">${sub}</p>
        ${chips.html ? `<ul class="win-chips">${chips.html}</ul>` : ''}
        <div class="btn-row btn-row--center">
          ${
            r.topic
              ? `<button class="btn btn-primary btn-big" type="button" data-action="practise-topic" data-id="${esc(test.id)}" data-section="${esc(r.topic)}">Practise ${esc(r.topic)} again</button>
                 <button class="btn btn-secondary btn-big" type="button" data-action="new-test">Full practice test</button>`
              : `<button class="btn btn-primary btn-big" type="button" data-action="new-test">New practice test</button>
                 <a class="btn btn-secondary btn-big" href="#/">Home</a>`
          }
        </div>
      </section>

      ${
        topics.length
          ? `<section class="card">
        <h2>Topics to review</h2>
        <p class="muted small">Tap a topic to jump to the question you missed.</p>
        <ul class="topics">${topics
          .map(
            ([s, n]) =>
              `<li><button class="topic-chip" type="button" data-action="topic" data-section="${esc(s)}">${esc(s)} <span class="topic-chip__count" aria-label="${n} missed">${n}</span></button></li>`,
          )
          .join('')}</ul>
        ${
          r.topic
            ? ''
            : `<div class="practise-more">
          <button class="btn btn-secondary" type="button" data-action="practise-topic" data-id="${esc(test.id)}" data-section="${esc(topics[0][0])}"><span aria-hidden="true">🎯</span> Practise ${esc(topics[0][0])}</button>
          <a class="btn btn-quiet" href="#/topics/${encodeURIComponent(test.id)}">Choose another topic →</a>
        </div>`
        }
      </section>`
          : ''
      }

      <section class="card">
        <div class="card__head">
          <h2>Your answers</h2>
          <button class="btn btn-quiet btn-small" type="button" data-action="toggle-all">Open all</button>
        </div>
        <p class="muted small">Tap a question to see the answer and explanation.</p>
        <div class="review-list">${review}</div>
      </section>

      <div class="btn-row btn-row--center">
        <button class="btn btn-primary btn-big" type="button" data-action="new-test">New practice test</button>
        <a class="btn btn-secondary btn-big" href="#/">Home</a>
      </div>
    </main>`,
    { title: `Results · ${r.score}/${r.total}`, style: themeStyle(test) },
  );
  if (p >= 90) confetti(70);
  else if (chips.newBest) confetti(40);

  const onClick = (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    if (el.dataset.action === 'new-test') {
      store.clearCurrent(test.id);
      goToTest(test.id);
    } else if (el.dataset.action === 'toggle-all') {
      const all = [...app.querySelectorAll('.review-item')];
      const open = !all.every((d) => d.open);
      all.forEach((d) => (d.open = open));
      el.textContent = open ? 'Close all' : 'Open all';
    } else if (el.dataset.action === 'topic') {
      const item = [...app.querySelectorAll('.review-item.is-bad')].find((d) => d.dataset.section === el.dataset.section);
      if (item) {
        item.open = true;
        item.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
        item.querySelector('summary').focus({ preventScroll: true });
      }
    }
  };
  app.addEventListener('click', onClick);
  cleanup = () => {
    app.removeEventListener('click', onClick);
    document.querySelectorAll('.confetti').forEach((c) => c.remove());
  };
}

function confetti(count = 70) {
  if (reducedMotion()) return;
  const box = document.createElement('div');
  box.className = 'confetti';
  box.setAttribute('aria-hidden', 'true');
  const colors = ['#0f9d78', '#ffc93c', '#ff6b6b', '#4f6bed', '#c56cf0', '#2ec4b6', '#ff9f43'];
  for (let i = 0; i < count; i++) {
    const s = document.createElement('i');
    // Most pieces fall down the sides so the score and message stay readable as they appear;
    // the rest start a little later and may cross the middle.
    const side = i < count * 0.6;
    const x = side ? (Math.random() < 0.5 ? Math.random() * 28 : 72 + Math.random() * 28) : Math.random() * 100;
    s.style.left = `${x}%`;
    s.style.background = colors[i % colors.length];
    s.style.animationDelay = `${side ? Math.random() * 0.9 : 0.9 + Math.random() * 0.8}s`;
    s.style.animationDuration = `${2.4 + Math.random() * 1.8}s`;
    s.style.setProperty('--drift', `${(Math.random() - 0.5) * 160}px`);
    s.style.setProperty('--spin', `${(Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 720)}deg`);
    if (i % 3 === 0) s.style.borderRadius = '50%';
    box.appendChild(s);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 6500);
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------
const CHART_SLOTS = 15;

async function historyView(testId, stale) {
  loadingView();
  const tests = await loadTests();
  if (stale()) return;
  if (!tests.length) throw new AppError('empty', 'No tests have been added yet.');
  let test = tests.find((t) => t.id === testId);
  if (!test) {
    // Default to the most recently taken test.
    const withTime = tests.map((t) => {
      const h = store.getHistory(t.id);
      return { t, at: h.length ? h[h.length - 1].at : 0 };
    });
    test = withTime.sort((a, b) => b.at - a.at)[0].t;
  }
  const h = store.getHistory(test.id);
  const full = fullTests(h); // the chart, best and average use full practice tests only
  const sum = summarize(full);
  const nTopic = h.length - full.length;
  const th = themeFor(test);

  const tabs =
    tests.length > 1
      ? `<nav class="tabs" aria-label="Choose a test">${tests
          .map(
            (t) =>
              `<a class="tab ${t.id === test.id ? 'is-active' : ''}" href="#/history/${encodeURIComponent(t.id)}"${t.id === test.id ? ' aria-current="page"' : ''}>${themeFor(t).emoji} ${esc(t.title || t.id)}</a>`,
          )
          .join('')}</nav>`
      : '';

  let body;
  if (!h.length) {
    body = `
      <section class="card empty">
        <div class="empty__icon" aria-hidden="true">📊</div>
        <h2>No scores yet</h2>
        <p class="muted">Finish a practice test and your scores and weak topics will show up here.</p>
        <a class="btn btn-primary btn-big" href="#/test/${encodeURIComponent(test.id)}">Start practice test</a>
      </section>`;
  } else {
    const first = Math.max(0, full.length - CHART_SLOTS);
    const recent = full.slice(first);
    const recentAvg = recent.length ? Math.round(recent.reduce((s, a) => s + pct(a.score, a.total), 0) / recent.length) : 0;
    let lastDay = '';
    const bars = recent
      .map((a, i) => {
        const p = pct(a.score, a.total);
        const day = shortDate(a.at);
        const showDay = day !== lastDay;
        lastDay = day;
        const isBest = sum && p === sum.bestPct;
        return `<li class="chart__col">
            <div class="chart__plot"><span class="chart__bar chart__bar--${band(p)}" style="height:${Math.max(p, 1)}%"><span class="chart__val" aria-hidden="true">${isBest ? '<span class="chart__star">★</span>' : ''}${p}</span></span></div>
            <span class="chart__label" aria-hidden="true">#${first + i + 1}${showDay ? `<span class="chart__date">${esc(day)}</span>` : ''}</span>
            <span class="sr-only">Test ${first + i + 1}, ${esc(formatDateTime(a.at))}: ${a.score} out of ${a.total}${isBest ? ', best score' : ''}</span>
          </li>`;
      })
      .join('');
    const free = CHART_SLOTS - recent.length;
    const empty = Array.from({ length: free }, () => '<li class="chart__col chart__col--empty" aria-hidden="true"><div class="chart__plot"></div><span class="chart__label"></span></li>').join('');

    // Per-section accuracy across all attempts. Topics with only 1–2 answers are "not enough yet".
    const secRows = sectionStats(h)
      .map((x) => ({ ...x, na: x.total < MIN_TOPIC_SAMPLE }))
      .sort((a, b) => a.na - b.na || a.p - b.p || b.total - a.total || a.s.localeCompare(b.s))
      .map((x) => {
        const level = x.na ? 'na' : band(x.p);
        const tag = { good: '✓ Strong', ok: '↗ Getting there', weak: '⚠ Needs review', na: 'Not enough yet' }[level];
        return `<li class="acc acc--${level}">
            <div class="acc__top"><span class="acc__name">${esc(x.s)} <span class="acc__tag">${tag}</span></span><span class="acc__num">${x.right} of ${x.total} right · <b>${x.p}%</b></span></div>
            <div class="acc__row"><div class="acc__track"><span style="width:${Math.max(x.p, 2)}%"></span></div>
              <button class="btn btn-quiet btn-small acc__go" type="button" data-action="practise-topic" data-id="${esc(test.id)}" data-section="${esc(x.s)}" aria-label="Practise ${esc(x.s)}">Practise <span aria-hidden="true">→</span></button></div>
          </li>`;
      })
      .join('');

    const attempts = h
      .slice()
      .reverse()
      .map((a) => {
        const p = pct(a.score, a.total);
        const missed = Array.isArray(a.missed) ? a.missed : [];
        return `<li class="attempt">
            <div class="attempt__score is-${band(p)}"><strong>${a.score}/${a.total}</strong><span>${p}%</span></div>
            <div class="attempt__info">
              <p class="attempt__date">${esc(formatRelative(a.at))}${a.topic ? ` · <span class="chip chip--topic"><span aria-hidden="true">🎯</span> ${esc(a.topic)}</span>` : ''}</p>
              ${missed.length ? `<p class="attempt__missed"><span class="muted">Missed:</span> ${missed.map((s) => `<span class="chip">${esc(s)}</span>`).join(' ')}</p>` : `<p class="attempt__missed muted">No mistakes 🌟</p>`}
            </div>
          </li>`;
      })
      .join('');

    body = `
      ${
        sum
          ? `<dl class="stats stats--big">
        <div class="stat"><dt>Tests taken</dt><dd>${sum.attempts}</dd></div>
        <div class="stat"><dt>Best</dt><dd>${sum.bestPct}%</dd></div>
        <div class="stat"><dt>${full.length > CHART_SLOTS ? 'Average (all)' : 'Average'}</dt><dd>${sum.avg}%</dd></div>
        <div class="stat"><dt>Last</dt><dd>${pct(sum.last.score, sum.last.total)}%</dd></div>
      </dl>
      ${nTopic ? `<p class="muted small history-note"><span aria-hidden="true">🎯</span> Plus ${nTopic} topic ${nTopic === 1 ? 'practice' : 'practices'} — counted in “Accuracy by topic” below, not in these scores.</p>` : ''}
      <section class="card">
        <h2>Recent scores <span class="muted small">(last ${recent.length}, %)</span></h2>
        <div class="chart" role="group" aria-label="Bar chart of the last ${recent.length} scores. Average ${recentAvg} percent.">
          <div class="chart__grid" aria-hidden="true">
            <span style="top:0"><b>100</b></span><span style="top:50%"><b>50</b></span><span style="top:100%"><b>0</b></span>
            ${recent.length > 1 ? `<span class="chart__avg" style="top:${100 - recentAvg}%"><i>avg<br>${recentAvg}</i></span>` : ''}
          </div>
          <ol class="chart__bars">${bars}${empty}</ol>
        </div>
        ${free > 0 ? `<p class="chart__caption muted small">Room for your next ${free} ${free === 1 ? 'test' : 'tests'} <span aria-hidden="true">🌱</span></p>` : ''}
      </section>`
          : `<p class="muted history-note">Scores from full practice tests will show here. Topic practices count in “Accuracy by topic”.</p>`
      }
      <section class="card">
        <h2>Accuracy by topic</h2>
        <p class="muted small">All questions answered in finished tests, weakest topics first. Topics with fewer than ${MIN_TOPIC_SAMPLE} answers are listed last. Tap <b>Practise</b> for a test on just that topic.</p>
        <ul class="acc-list">${secRows}</ul>
      </section>
      <section class="card">
        <h2>All tests <span class="muted small">(newest first)</span></h2>
        <ol class="attempts">${attempts}</ol>
      </section>
      <div class="btn-row btn-row--center">
        <button class="btn btn-danger-quiet" type="button" data-action="clear-history">Clear history…</button>
      </div>`;
  }

  show(
    `
    <main class="page history">
      <div class="topbar">
        <a class="btn btn-quiet btn-small" href="#/"><span aria-hidden="true">←</span> Home</a>
      </div>
      <header class="page-head">
        <h1 tabindex="-1" data-autofocus><span aria-hidden="true">📊</span> History</h1>
        <p class="muted">${th.emoji} ${esc(test.subject ? test.subject + ' · ' : '')}${esc(test.title || test.id)}</p>
      </header>
      ${tabs}
      ${body}
    </main>`,
    { title: `History · ${test.title || 'Practice Tests'}`, style: themeStyle(test) },
  );

  const onClick = async (e) => {
    const el = e.target.closest('[data-action="clear-history"]');
    if (!el) return;
    const ok = await confirmDialog({
      title: 'Clear history?',
      body: `This deletes all saved scores for "${esc(test.title || test.id)}". This can't be undone.`,
      ok: 'Clear history',
      cancel: 'Cancel',
      okClass: 'btn-danger',
    });
    if (ok) {
      store.clearHistory(test.id);
      route();
    }
  };
  app.addEventListener('click', onClick);
  cleanup = () => app.removeEventListener('click', onClick);
}

// ---------------------------------------------------------------------------
// Topic picker: a 10-question test from one topic
// ---------------------------------------------------------------------------
async function topicsView(testId, stale) {
  loadingView();
  const test = await findTest(testId);
  if (stale()) return;
  if (!test) throw new AppError('missing', "That test isn't on the list any more. Pick one from the home page.", `No test with id "${testId}" in tests.json.`);
  const bank = await loadBank(test);
  if (stale()) return;
  const th = themeFor(test);
  const per = test.questionsPerTest || 10;
  const stats = new Map(sectionStats(store.getHistory(test.id)).map((x) => [x.s, x]));
  const counts = new Map();
  bank.forEach((q) => q.section && counts.set(q.section, (counts.get(q.section) || 0) + 1));
  const order = topicOrder(test, bank);

  const row = (s) => {
    const x = stats.get(s);
    const n = counts.get(s) || 0;
    const level = !x || x.total < MIN_TOPIC_SAMPLE ? 'na' : band(x.p);
    const tag = !x
      ? 'Not tried yet'
      : x.total < MIN_TOPIC_SAMPLE
        ? `${x.right} of ${x.total} right so far`
        : { good: `✓ Strong · ${x.p}%`, ok: `↗ Getting there · ${x.p}%`, weak: `⚠ Needs practice · ${x.p}%` }[level];
    return `<li>
        <button class="topic-row topic-row--${level}" type="button" data-action="practise-topic" data-id="${esc(test.id)}" data-section="${esc(s)}">
          <span class="topic-row__main">
            <span class="topic-row__name">${esc(s)}</span>
            <span class="topic-row__meta"><span class="topic-row__tag">${tag}</span> · ${n} questions</span>
            ${x && x.total >= MIN_TOPIC_SAMPLE ? `<span class="topic-row__track" aria-hidden="true"><span style="width:${Math.max(x.p, 3)}%"></span></span>` : ''}
          </span>
          <span class="topic-row__go" aria-hidden="true">→</span>
        </button>
      </li>`;
  };

  const suggested = order
    .map((s) => stats.get(s))
    .filter((x) => x && x.total >= MIN_TOPIC_SAMPLE && x.p < 80)
    .sort((a, b) => a.p - b.p || b.total - a.total)
    .slice(0, 3)
    .map((x) => x.s);

  show(
    `
    <main class="page topics-page">
      <div class="topbar">
        <a class="btn btn-quiet btn-small" href="#/"><span aria-hidden="true">←</span> Home</a>
        <a class="btn btn-quiet btn-small" href="#/history/${encodeURIComponent(test.id)}"><span aria-hidden="true">📊</span> History</a>
      </div>
      <header class="page-head">
        <h1 tabindex="-1" data-autofocus><span aria-hidden="true">🎯</span> Practise one topic</h1>
        <p class="muted">${th.emoji} ${esc(test.subject ? test.subject + ' · ' : '')}${esc(test.title || test.id)} — tap a topic for a ${per}-question test on just that topic.</p>
      </header>
      ${
        suggested.length
          ? `<section class="card card--suggest">
        <h2><span aria-hidden="true">💡</span> Suggested for you</h2>
        <p class="muted small">Your lowest-scoring topics so far.</p>
        <ul class="topic-list">${suggested.map(row).join('')}</ul>
      </section>`
          : ''
      }
      <section class="card">
        <h2>All topics</h2>
        <ul class="topic-list">${order.map(row).join('')}</ul>
      </section>
    </main>`,
    { title: `Practise a topic · ${test.title || 'Practice Tests'}`, style: themeStyle(test) },
  );
}

// ---------------------------------------------------------------------------
// Overlays: confirm dialog + image zoom
// ---------------------------------------------------------------------------
function closeOverlays() {
  document.querySelectorAll('.overlay').forEach((o) => o.dispatchEvent(new CustomEvent('close-overlay', { detail: { route: true } })));
}

const topOverlay = () => {
  const all = document.querySelectorAll('.overlay');
  return all.length ? all[all.length - 1] : null;
};

function openOverlay(className, html, label) {
  const lastFocus = document.activeElement;
  const o = document.createElement('div');
  o.className = `overlay ${className}`;
  o.setAttribute('role', 'dialog');
  o.setAttribute('aria-modal', 'true');
  o.setAttribute('aria-label', label);
  o.innerHTML = html;
  document.body.appendChild(o);
  document.body.classList.add('has-overlay');
  app.setAttribute('aria-hidden', 'true');

  // Listen on the document (not the overlay) so Escape and the Tab trap still work when focus
  // has dropped to <body>, e.g. after tapping the zoomed picture.
  const onKey = (e) => {
    if (topOverlay() !== o) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      o.dispatchEvent(new CustomEvent('close-overlay'));
    } else if (e.key === 'Tab') {
      const f = [...o.querySelectorAll('button, [href], [tabindex]:not([tabindex="-1"])')];
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (i < 0) {
        e.preventDefault();
        (e.shiftKey ? f[f.length - 1] : f[0]).focus();
      } else if (e.shiftKey && i === 0) {
        e.preventDefault();
        f[f.length - 1].focus();
      } else if (!e.shiftKey && i === f.length - 1) {
        e.preventDefault();
        f[0].focus();
      }
    }
  };
  document.addEventListener('keydown', onKey, true);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    o.remove();
    if (!document.querySelector('.overlay')) {
      document.body.classList.remove('has-overlay');
      app.removeAttribute('aria-hidden');
    }
    if (lastFocus && document.contains(lastFocus) && lastFocus !== document.body) lastFocus.focus({ preventScroll: true });
  };
  return { o, close };
}

function confirmDialog({ title, body, ok = 'OK', cancel = 'Cancel', okClass = 'btn-primary', cancelClass = 'btn-secondary' }) {
  return new Promise((resolve) => {
    const { o, close } = openOverlay(
      'overlay--dialog',
      `<div class="dialog">
         <h2 class="dialog__title">${esc(title)}</h2>
         <p class="dialog__body">${body}</p>
         <div class="dialog__actions">
           <button class="btn ${okClass}" type="button" data-r="1">${esc(ok)}</button>
           <button class="btn ${cancelClass}" type="button" data-r="0">${esc(cancel)}</button>
         </div>
       </div>`,
      title,
    );
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      close();
      resolve(v);
    };
    o.addEventListener('close-overlay', () => finish(false));
    o.addEventListener('click', (e) => {
      const b = e.target.closest('[data-r]');
      if (b) finish(b.dataset.r === '1');
      else if (e.target === o) finish(false);
    });
    // The safe choice ("Keep going" / "Cancel") gets focus.
    o.querySelector('[data-r="0"]').focus();
  });
}

/**
 * Full-screen picture. Opening it adds a history entry (same URL), so the iPad back swipe just
 * closes the picture instead of leaving the quiz.
 */
function openZoom(img) {
  if (!img) return;
  const { o, close } = openOverlay(
    'overlay--zoom',
    `<div class="zoom__bar">
       <span class="zoom__hint">Tap the picture to zoom in · pinch for more</span>
       <button class="btn btn-small zoom__close" type="button" data-close>✕ Close</button>
     </div>
     <div class="zoom__stage" tabindex="-1"><img src="${esc(img.getAttribute('src'))}" alt="${esc(img.alt)}"></div>`,
    'Enlarged picture',
  );
  let pushed = false;
  try {
    history.pushState({ tsqZoom: true }, '');
    pushed = true;
  } catch {
    /* ignore */
  }
  const onPop = () => {
    pushed = false;
    shut();
  };
  const shut = () => {
    window.removeEventListener('popstate', onPop);
    close();
  };
  // Closing from the UI: step back over our history entry (that fires popstate → shut).
  const closeFromUi = () => {
    if (pushed && history.state && history.state.tsqZoom) history.back();
    else shut();
  };
  window.addEventListener('popstate', onPop);
  o.addEventListener('close-overlay', (e) => {
    // Closed by Escape: also drop the history entry. Closed by a route change: just close.
    if (e.detail && e.detail.route) shut();
    else closeFromUi();
  });
  o.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) closeFromUi();
    else if (e.target.tagName === 'IMG') {
      const zoomed = o.classList.toggle('is-zoomed');
      o.querySelector('.zoom__hint').textContent = zoomed ? 'Tap the picture to zoom out · drag to look around' : 'Tap the picture to zoom in · pinch for more';
      o.querySelector('.zoom__stage').focus({ preventScroll: true });
    } else if (e.target.classList.contains('zoom__stage') && !o.classList.contains('is-zoomed')) closeFromUi();
  });
  o.querySelector('[data-close]').focus();
}

// ---------------------------------------------------------------------------
// Global wiring
// ---------------------------------------------------------------------------
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || !app.contains(el)) return;
  if (el.dataset.action === 'reload') {
    startIntent = true; // "Try again" on a test that failed to load should still start it
    route();
  } else if (el.dataset.action === 'practise-topic') {
    const id = el.dataset.id;
    const topic = el.dataset.section;
    if (validCurrent(store.getCurrent(id))) {
      const ok = await confirmDialog({
        title: `Practise ${topic}?`,
        body: "The test you started won't be finished or saved.",
        ok: 'Start topic test',
        cancel: 'Cancel',
      });
      if (!ok) return;
    }
    store.clearCurrent(id);
    goToTest(id, topic);
  } else if (el.dataset.action === 'restart') {
    const id = el.dataset.id;
    const ok = await confirmDialog({
      title: 'Start a new test?',
      body: "The test you started won't be finished or saved.",
      ok: 'Start new test',
      cancel: 'Cancel',
    });
    if (ok) {
      store.clearCurrent(id);
      goToTest(id);
    }
  }
});

// Start / Continue links are plain <a href="#/test/…">, so mark the intent when one is tapped.
document.addEventListener(
  'click',
  (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#/test/"]');
    if (a) startIntent = true;
  },
  true,
);

window.addEventListener('hashchange', route);
window.addEventListener('resize', () => requestAnimationFrame(markScrollableTables));
route();
