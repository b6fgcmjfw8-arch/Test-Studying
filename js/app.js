// Practice-test app: hash router + views. No frameworks, no build step.
import { selectQuestions, DIFFICULTIES } from './select.js';
import * as store from './store.js';
import {
  esc, inlineHtml, trusted, plain, LETTERS, pct, reducedMotion, formatDate, formatDateTime,
  testAsset, themeFor, themeStyle,
} from './util.js';

const app = document.getElementById('app');
const TESTS_URL = 'tests/tests.json';

// ---------------------------------------------------------------------------
// Data loading (cached per page load; "no-cache" revalidates so updates show up)
// ---------------------------------------------------------------------------
let testsPromise = null;
const bankPromises = new Map();

async function fetchJson(url) {
  let res;
  try {
    res = await fetch(url, { cache: 'no-cache' });
  } catch {
    throw new Error(`Couldn't reach ${url}. Check your internet connection.`);
  }
  if (!res.ok) throw new Error(`Couldn't load ${url} (error ${res.status}).`);
  try {
    return await res.json();
  } catch {
    throw new Error(`${url} isn't valid JSON.`);
  }
}

function loadTests() {
  if (!testsPromise) {
    testsPromise = fetchJson(TESTS_URL).then((list) => {
      if (!Array.isArray(list)) throw new Error('tests.json should be a list of tests.');
      return list.filter((t) => t && typeof t.id === 'string' && typeof t.path === 'string');
    });
    testsPromise.catch(() => (testsPromise = null)); // allow retry
  }
  return testsPromise;
}

function loadBank(test) {
  if (!bankPromises.has(test.id)) {
    const p = fetchJson(test.path).then((qs) => {
      if (!Array.isArray(qs)) throw new Error(`${test.path} should be a list of questions.`);
      const ok = qs.filter(
        (q) =>
          q && typeof q.id === 'string' && Array.isArray(q.choices) && q.choices.length >= 2 &&
          Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.choices.length,
      );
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

function parseRoute() {
  const h = (location.hash || '#/').replace(/^#\/?/, '');
  const parts = h.split('/').filter(Boolean).map(decodeURIComponent);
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
  try {
    if (r.name === 'home') await homeView(stale);
    else if (r.name === 'test' && r.arg) await quizView(r.arg, stale);
    else if (r.name === 'results') await resultsView(stale);
    else if (r.name === 'history') await historyView(r.arg, stale);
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
  });
  requestAnimationFrame(markScrollableTables);
}

/** Show a "swipe sideways" hint under tables that are wider than their box. */
function markScrollableTables() {
  app.querySelectorAll('.table-wrap').forEach((w) => {
    const wide = w.scrollWidth > w.clientWidth + 2;
    const hint = w.nextElementSibling && w.nextElementSibling.classList.contains('table-hint') ? w.nextElementSibling : null;
    if (wide && !hint) w.insertAdjacentHTML('afterend', '<p class="table-hint" aria-hidden="true">↔ Swipe the table sideways to see more</p>');
    else if (!wide && hint) hint.remove();
  });
}

function errorView(err) {
  console.warn(err);
  show(`
    <main class="page narrow">
      <section class="card error-card" role="alert">
        <div class="error-card__icon" aria-hidden="true">🌧️</div>
        <h1 tabindex="-1" data-autofocus>Oops — something didn't load</h1>
        <p>${esc(err && err.message ? err.message : String(err))}</p>
        <p class="muted">Check your internet connection and try again.</p>
        <div class="btn-row">
          <button class="btn btn-primary" type="button" data-action="reload">Try again</button>
          <a class="btn btn-secondary" href="#/">Home</a>
        </div>
      </section>
    </main>`);
}

function loadingView() {
  show(`<main class="page narrow"><p class="loading" role="status"><span class="spinner" aria-hidden="true"></span> Loading…</p></main>`, { focus: false });
}

// ---------------------------------------------------------------------------
// Home
// ---------------------------------------------------------------------------
function summarize(history) {
  if (!history.length) return null;
  const pcts = history.map((a) => pct(a.score, a.total));
  const best = history.reduce((b, a) => (pct(a.score, a.total) > pct(b.score, b.total) ? a : b));
  return {
    attempts: history.length,
    best,
    last: history[history.length - 1],
    avg: Math.round(pcts.reduce((s, x) => s + x, 0) / pcts.length),
  };
}

async function homeView(stale) {
  loadingView();
  const tests = await loadTests();
  const banks = await Promise.all(tests.map((t) => loadBank(t).then((b) => ({ ok: true, b }), (e) => ({ ok: false, e }))));
  if (stale()) return;

  const cards = tests.map((t, i) => {
    const th = themeFor(t);
    const bank = banks[i];
    const sum = summarize(store.getHistory(t.id));
    const cur = store.getCurrent(t.id);
    const per = t.questionsPerTest || 10;
    const done = cur ? cur.items.filter((x) => x.checked).length : 0;
    const stat = (label, value, sub = '') =>
      `<div class="stat"><dt>${label}</dt><dd>${value}${sub ? `<small>${sub}</small>` : ''}</dd></div>`;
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
        <dl class="stats">
          ${stat('Question bank', bank.ok ? bank.b.length : '—')}
          ${stat('Best', sum ? `${pct(sum.best.score, sum.best.total)}%` : '—', sum ? `${sum.best.score}/${sum.best.total}` : '')}
          ${stat('Last', sum ? `${pct(sum.last.score, sum.last.total)}%` : '—', sum ? `${sum.last.score}/${sum.last.total}` : '')}
          ${stat('Tests taken', sum ? sum.attempts : 0)}
        </dl>
        ${
          !bank.ok
            ? `<p class="notice notice--error" role="alert">Couldn't load the questions for this test. ${esc(bank.e.message)}</p>
               <button class="btn btn-secondary btn-block" type="button" data-action="reload">Try again</button>`
            : bank.b.length === 0
              ? `<p class="notice">No questions yet — check back soon!</p>`
              : cur
                ? `<p class="notice notice--resume">⏸️ You have a test in progress — ${done} of ${cur.items.length} answered.</p>
                   <a class="btn btn-primary btn-big btn-block" href="#/test/${encodeURIComponent(t.id)}">Continue test</a>
                   <button class="btn btn-quiet btn-block" type="button" data-action="restart" data-id="${esc(t.id)}">Start a new test instead</button>`
                : `<a class="btn btn-primary btn-big btn-block" href="#/test/${encodeURIComponent(t.id)}">Start practice test <span aria-hidden="true">→</span></a>
                   <p class="test-card__foot">${Math.min(per, bank.b.length)} questions · no timer · learn as you go</p>`
        }
      </article>`;
  });

  show(`
    <main class="page">
      <header class="hero">
        <div class="topbar">
          <span class="brand"><span class="brand__logo" aria-hidden="true">✏️</span> Practice Tests</span>
          <a class="btn btn-quiet btn-small" href="#/history"><span aria-hidden="true">📈</span> History</a>
        </div>
        <h1 tabindex="-1" data-autofocus>Ready to practise? <span aria-hidden="true">✨</span></h1>
        <p class="hero__lead">Short tests, one question at a time. Check each answer, read why it's right, and watch your scores grow.</p>
      </header>
      ${tests.length ? `<section class="test-list" aria-label="Tests">${cards.join('')}</section>` : `<section class="card"><p>No tests have been added yet.</p></section>`}
      <footer class="page-foot"><a href="#/history">See your history and weak topics →</a></footer>
    </main>`);
}

// ---------------------------------------------------------------------------
// Quiz
// ---------------------------------------------------------------------------
function newTest(test, bank) {
  const items = selectQuestions(bank, {
    count: test.questionsPerTest || 10,
    mix: test.mix,
    seen: store.getSeen(test.id),
    prevIds: store.getPrevIds(test.id),
  });
  const byId = new Map(bank.map((q) => [q.id, q]));
  const cur = {
    testId: test.id,
    startedAt: Date.now(),
    idx: 0,
    // Each item keeps a snapshot of its question so a resumed test is identical even if the bank changed.
    items: items.map((it) => ({ id: it.id, order: it.order, q: byId.get(it.id), picked: null, checked: false })),
  };
  store.setPrevIds(test.id, items.map((x) => x.id));
  store.setCurrent(test.id, cur);
  return cur;
}

function validCurrent(cur) {
  if (!cur || !Array.isArray(cur.items)) return null;
  cur.items = cur.items.filter(
    (it) =>
      it && it.q && Array.isArray(it.q.choices) && Array.isArray(it.order) &&
      it.order.length === it.q.choices.length &&
      [...it.order].sort((a, b) => a - b).every((v, i) => v === i),
  );
  if (!cur.items.length) return null;
  cur.idx = Math.min(Math.max(0, cur.idx | 0), cur.items.length - 1);
  return cur;
}

async function quizView(testId, stale) {
  loadingView();
  const test = await findTest(testId);
  if (stale()) return;
  if (!test) throw new Error(`There's no test called "${testId}".`);
  let cur = validCurrent(store.getCurrent(test.id));
  if (!cur) {
    const bank = await loadBank(test);
    if (stale()) return;
    if (!bank.length) throw new Error('This test has no questions yet.');
    cur = newTest(test, bank);
  }
  const th = themeFor(test);
  const save = () => store.setCurrent(test.id, cur);

  const render = () => {
    const it = cur.items[cur.idx];
    const q = it.q;
    const n = cur.items.length;
    const answered = cur.items.filter((x) => x.checked).length;
    const diff = DIFFICULTIES.includes(q.difficulty) ? q.difficulty : null;
    show(
      `
      <div class="quiz">
        <header class="quiz-bar">
          <div class="quiz-bar__inner">
            <button class="btn btn-quiet btn-small" type="button" data-action="quit"><span aria-hidden="true">✕</span> Quit</button>
            <p class="quiz-bar__title"><span aria-hidden="true">${th.emoji}</span> ${esc(test.title || test.id)}</p>
            <p class="quiz-bar__count" aria-hidden="true">${cur.idx + 1}<span>/${n}</span></p>
          </div>
          <div class="progress" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="${n}" aria-valuenow="${answered}" aria-valuetext="${answered} of ${n} answered">
            <span style="width:${(100 * answered) / n}%"></span>
          </div>
        </header>
        <main class="page quiz-main">
          <div class="q-meta">
            <h1 class="q-num" tabindex="-1" data-autofocus>Question ${cur.idx + 1} <span>of ${n}</span></h1>
            ${diff ? `<span class="badge badge--${diff}">${diff[0].toUpperCase() + diff.slice(1)}</span>` : ''}
          </div>
          ${q.passage ? `<section class="passage" aria-label="Read this first"><p class="passage__label">📖 Read this</p><div class="passage__body rich">${trusted(q.passage)}</div></section>` : ''}
          ${
            q.image
              ? `<figure class="q-figure">
                   <button class="q-figure__btn" type="button" data-action="zoom" aria-label="Enlarge picture">
                     <img src="${esc(testAsset(test, q.image))}" alt="${esc(q.imageAlt || '')}" decoding="async">
                     <span class="q-figure__hint" aria-hidden="true">🔍 Tap to zoom</span>
                   </button>
                 </figure>`
              : ''
          }
          <div class="q-text rich" id="q-text">${trusted(q.question)}</div>
          <div class="choices" role="group" aria-labelledby="q-text">${choicesHtml(it)}</div>
          <div id="feedback">${it.checked ? feedbackHtml(it) : ''}</div>
        </main>
        <div class="action-bar"><div class="action-bar__inner">${actionHtml(it, cur.idx === n - 1)}</div></div>
      </div>`,
      { title: `Question ${cur.idx + 1} · ${test.title || 'Practice test'}`, style: themeStyle(test) },
    );
    app.querySelectorAll('.q-figure img').forEach((img) =>
      img.addEventListener('error', () => {
        img.closest('.q-figure').innerHTML = `<p class="notice notice--error">The picture for this question couldn't be loaded.</p>`;
      }),
    );
  };

  const refresh = () => {
    // Update choices/feedback/button in place (keeps scroll position and images).
    const it = cur.items[cur.idx];
    app.querySelector('.choices').innerHTML = choicesHtml(it);
    const fb = app.querySelector('#feedback');
    fb.innerHTML = it.checked ? feedbackHtml(it) : '';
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
    if (it.checked || k < 0 || k >= it.order.length) return;
    it.picked = it.order[k];
    save();
    refresh();
    const btn = app.querySelector(`.choice[data-k="${k}"]`);
    if (btn) btn.focus({ preventScroll: true });
  };

  const check = () => {
    const it = cur.items[cur.idx];
    if (it.checked || it.picked == null) return;
    it.checked = true;
    store.markSeen(test.id, it.id);
    save();
    refresh();
    const fb = app.querySelector('.feedback');
    if (fb) {
      // Scroll so the whole feedback panel sits above the sticky action bar.
      requestAnimationFrame(() => {
        const bar = app.querySelector('.action-bar');
        const r = fb.getBoundingClientRect();
        const bottomLimit = window.innerHeight - (bar ? bar.offsetHeight : 0) - 16;
        let dy = r.bottom - bottomLimit;
        if (r.top - dy < 72) dy = r.top - 72; // never push the top out of view
        if (dy > 0) window.scrollBy({ top: dy, behavior: reducedMotion() ? 'auto' : 'smooth' });
      });
      const next = app.querySelector('[data-action="next"]');
      if (next) next.focus({ preventScroll: true });
    }
  };

  const next = () => {
    const it = cur.items[cur.idx];
    if (!it.checked) return;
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
    else if (a === 'quit') {
      const ok = await confirmDialog({
        title: 'Quit this test?',
        body: 'Your answers on this test won\'t be saved to your history.',
        ok: 'Quit test',
        cancel: 'Keep going',
        danger: true,
      });
      if (ok) {
        store.clearCurrent(test.id);
        location.hash = '#/';
      }
    }
  };
  const onKey = (e) => {
    if (document.querySelector('.overlay') || e.metaKey || e.ctrlKey || e.altKey) return;
    const it = cur.items[cur.idx];
    const k = LETTERS.indexOf(e.key.toUpperCase());
    if (e.key.length === 1 && k >= 0 && k < it.order.length && !it.checked) {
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
  app.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);
  cleanup = () => {
    app.removeEventListener('click', onClick);
    document.removeEventListener('keydown', onKey);
  };
  render();
}

function choicesHtml(it) {
  const q = it.q;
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
      return `<button class="${cls}" type="button" data-action="pick" data-k="${k}" aria-pressed="${selected}"${it.checked ? ' aria-disabled="true"' : ''}>
          <span class="choice__letter" aria-hidden="true">${LETTERS[k]}</span>
          <span class="choice__text"><span class="sr-only">${LETTERS[k]}. </span>${inlineHtml(q.choices[orig])}<span class="sr-only">${sr}</span></span>
          <span class="choice__mark" aria-hidden="true">${mark}</span>
        </button>`;
    })
    .join('');
}

function feedbackHtml(it) {
  const q = it.q;
  const ok = it.picked === q.answer;
  const k = it.order.indexOf(q.answer);
  return `
    <section class="feedback ${ok ? 'feedback--ok' : 'feedback--bad'}" role="status" aria-live="polite">
      <h2 class="feedback__head"><span class="feedback__icon" aria-hidden="true">${ok ? '🎉' : '💡'}</span>${ok ? 'Correct!' : 'Not quite'}</h2>
      ${ok ? '' : `<p class="feedback__answer">The answer is <b>${LETTERS[k]}. ${inlineHtml(q.choices[q.answer])}</b></p>`}
      ${q.explanation ? `<div class="feedback__explain rich">${trusted(q.explanation)}</div>` : ''}
    </section>`;
}

function actionHtml(it, last) {
  if (!it.checked) {
    return `<button class="btn btn-primary btn-big btn-block" type="button" data-action="check"${it.picked == null ? ' disabled' : ''}>
      ${it.picked == null ? 'Pick an answer' : 'Check answer'}</button>`;
  }
  return `<button class="btn btn-primary btn-big btn-block" type="button" data-action="next">
    ${last ? 'See results <span aria-hidden="true">🏁</span>' : 'Next question <span aria-hidden="true">→</span>'}</button>`;
}

function finish(test, cur) {
  const items = cur.items.map((it) => ({
    q: it.q,
    order: it.order,
    picked: it.picked,
    correct: it.picked === it.q.answer,
  }));
  const score = items.filter((x) => x.correct).length;
  const missed = [...new Set(items.filter((x) => !x.correct).map((x) => x.q.section || 'Other'))];
  const at = Date.now();
  store.addHistory(test.id, {
    at,
    score,
    total: items.length,
    missed,
    items: items.map((x) => [x.q.id, x.q.section || 'Other', x.correct ? 1 : 0]),
  });
  store.setLastResult({ testId: test.id, at, score, total: items.length, items });
  store.clearCurrent(test.id);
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

async function resultsView(stale) {
  const r = store.getLastResult();
  if (!r || !Array.isArray(r.items) || !r.items.length) {
    location.replace('#/');
    return;
  }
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

  const review = r.items
    .map((x, i) => {
      const q = x.q;
      const yourK = x.order.indexOf(x.picked);
      const rightK = x.order.indexOf(q.answer);
      return `
      <details class="review-item ${x.correct ? 'is-ok' : 'is-bad'}">
        <summary>
          <span class="review-item__icon" aria-hidden="true">${x.correct ? '✓' : '✗'}</span>
          <span class="review-item__num">${i + 1}</span>
          <span class="review-item__q">${esc(plain(q.question))}</span>
          <span class="sr-only">${x.correct ? 'correct' : 'incorrect'}</span>
          <span class="review-item__chev" aria-hidden="true"></span>
        </summary>
        <div class="review-item__body">
          ${q.passage ? `<div class="passage passage--small rich">${trusted(q.passage)}</div>` : ''}
          ${q.image ? `<img class="review-item__img" src="${esc(testAsset(test, q.image))}" alt="${esc(q.imageAlt || '')}" loading="lazy">` : ''}
          <div class="rich review-item__stem">${trusted(q.question)}</div>
          <dl class="answer-pair">
            <div class="${x.correct ? 'is-ok' : 'is-bad'}"><dt>Your answer</dt><dd>${yourK >= 0 ? `${LETTERS[yourK]}. ${inlineHtml(q.choices[x.picked])}` : '—'}</dd></div>
            ${x.correct ? '' : `<div class="is-ok"><dt>Correct answer</dt><dd>${LETTERS[rightK]}. ${inlineHtml(q.choices[q.answer])}</dd></div>`}
          </dl>
          ${q.explanation ? `<div class="explain rich"><b>Why:</b> ${trusted(q.explanation)}</div>` : ''}
          <p class="review-item__section">Topic: ${esc(q.section || 'Other')}</p>
        </div>
      </details>`;
    })
    .join('');

  show(
    `
    <main class="page results">
      <div class="topbar">
        <a class="btn btn-quiet btn-small" href="#/"><span aria-hidden="true">←</span> Home</a>
        <a class="btn btn-quiet btn-small" href="#/history/${encodeURIComponent(test.id)}"><span aria-hidden="true">📈</span> History</a>
      </div>
      <section class="card score-card ${p >= 90 ? 'score-card--great' : ''}">
        <p class="score-card__test">${esc(test.subject ? test.subject + ' · ' : '')}${esc(test.title || '')}</p>
        <div class="score-ring" role="img" aria-label="Score ${r.score} out of ${r.total}, ${p} percent">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle class="score-ring__track" cx="60" cy="60" r="${R}"></circle>
            <circle class="score-ring__value" cx="60" cy="60" r="${R}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - p / 100)}" style="--c:${C}"></circle>
          </svg>
          <div class="score-ring__label" aria-hidden="true"><strong>${r.score}/${r.total}</strong><span>${p}%</span></div>
        </div>
        <h1 tabindex="-1" data-autofocus>${head}</h1>
        <p class="score-card__msg">${sub}</p>
        <div class="btn-row btn-row--center">
          <button class="btn btn-primary btn-big" type="button" data-action="new-test">New practice test</button>
          <a class="btn btn-secondary btn-big" href="#/">Home</a>
        </div>
      </section>

      <section class="card">
        <h2>Topics to review</h2>
        ${
          topics.length
            ? `<ul class="topics">${topics.map(([s, n]) => `<li><span class="topics__name">${esc(s)}</span><span class="topics__count">${n} missed</span></li>`).join('')}</ul>`
            : `<p class="muted">Nothing to review — you got every question right! 🙌</p>`
        }
      </section>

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
  if (p >= 90) confetti();

  const onClick = (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    if (el.dataset.action === 'new-test') {
      store.clearCurrent(test.id);
      location.hash = `#/test/${encodeURIComponent(test.id)}`;
    } else if (el.dataset.action === 'toggle-all') {
      const all = [...app.querySelectorAll('.review-item')];
      const open = !all.every((d) => d.open);
      all.forEach((d) => (d.open = open));
      el.textContent = open ? 'Close all' : 'Open all';
    }
  };
  app.addEventListener('click', onClick);
  cleanup = () => {
    app.removeEventListener('click', onClick);
    document.querySelectorAll('.confetti').forEach((c) => c.remove());
  };
}

function confetti() {
  if (reducedMotion()) return;
  const box = document.createElement('div');
  box.className = 'confetti';
  box.setAttribute('aria-hidden', 'true');
  const colors = ['#0f9d78', '#ffc93c', '#ff6b6b', '#4f6bed', '#c56cf0', '#2ec4b6', '#ff9f43'];
  for (let i = 0; i < 90; i++) {
    const s = document.createElement('i');
    s.style.left = `${Math.random() * 100}%`;
    s.style.background = colors[i % colors.length];
    s.style.animationDelay = `${Math.random() * 0.9}s`;
    s.style.animationDuration = `${2.4 + Math.random() * 1.8}s`;
    s.style.setProperty('--drift', `${(Math.random() - 0.5) * 160}px`);
    s.style.setProperty('--spin', `${(Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 720)}deg`);
    if (i % 3 === 0) s.style.borderRadius = '50%';
    box.appendChild(s);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 5000);
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------
async function historyView(testId, stale) {
  loadingView();
  const tests = await loadTests();
  if (stale()) return;
  if (!tests.length) throw new Error('No tests have been added yet.');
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
  const sum = summarize(h);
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
  if (!sum) {
    body = `
      <section class="card empty">
        <div class="empty__icon" aria-hidden="true">📊</div>
        <h2>No scores yet</h2>
        <p class="muted">Finish a practice test and your scores and weak topics will show up here.</p>
        <a class="btn btn-primary btn-big" href="#/test/${encodeURIComponent(test.id)}">Start practice test</a>
      </section>`;
  } else {
    const recent = h.slice(-15);
    const bars = recent
      .map((a) => {
        const p = pct(a.score, a.total);
        return `<li class="chart__col">
            <div class="chart__plot"><span class="chart__bar" style="height:${Math.max(p, 1)}%"><span class="chart__val" aria-hidden="true">${p}</span></span></div>
            <span class="chart__date" aria-hidden="true">${esc(formatDate(a.at).replace(/^\w+,?\s*/, ''))}</span>
            <span class="sr-only">${esc(formatDateTime(a.at))}: ${a.score} out of ${a.total}</span>
          </li>`;
      })
      .join('');

    // Per-section accuracy across all attempts.
    const sec = new Map();
    for (const a of h) {
      for (const row of Array.isArray(a.items) ? a.items : []) {
        if (!Array.isArray(row)) continue;
        const s = row[1] || 'Other';
        const e = sec.get(s) || { right: 0, total: 0 };
        e.total++;
        e.right += row[2] ? 1 : 0;
        sec.set(s, e);
      }
    }
    const secRows = [...sec.entries()]
      .map(([s, e]) => ({ s, ...e, p: pct(e.right, e.total) }))
      .sort((a, b) => a.p - b.p || b.total - a.total || a.s.localeCompare(b.s))
      .map((x) => {
        const level = x.p >= 80 ? 'good' : x.p >= 60 ? 'ok' : 'weak';
        const tag = { good: '✓ Strong', ok: '↗ Getting there', weak: '⚠ Needs review' }[level];
        return `<li class="acc acc--${level}">
            <div class="acc__top"><span class="acc__name">${esc(x.s)} <span class="acc__tag">${tag}</span></span><span class="acc__num">${x.right}/${x.total} · <b>${x.p}%</b></span></div>
            <div class="acc__track"><span style="width:${Math.max(x.p, 2)}%"></span></div>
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
            <div class="attempt__score ${p >= 80 ? 'is-good' : p >= 60 ? 'is-ok' : 'is-weak'}"><strong>${a.score}/${a.total}</strong><span>${p}%</span></div>
            <div class="attempt__info">
              <p class="attempt__date">${esc(formatDateTime(a.at))}</p>
              ${missed.length ? `<p class="attempt__missed"><span class="muted">Missed:</span> ${missed.map((s) => `<span class="chip">${esc(s)}</span>`).join(' ')}</p>` : `<p class="attempt__missed muted">No mistakes 🌟</p>`}
            </div>
          </li>`;
      })
      .join('');

    body = `
      <dl class="stats stats--big">
        <div class="stat"><dt>Tests taken</dt><dd>${sum.attempts}</dd></div>
        <div class="stat"><dt>Best</dt><dd>${pct(sum.best.score, sum.best.total)}%</dd></div>
        <div class="stat"><dt>Average</dt><dd>${sum.avg}%</dd></div>
        <div class="stat"><dt>Last</dt><dd>${pct(sum.last.score, sum.last.total)}%</dd></div>
      </dl>
      <section class="card">
        <h2>Recent scores <span class="muted small">(last ${recent.length}, %)</span></h2>
        <div class="chart" role="group" aria-label="Bar chart of the last ${recent.length} scores">
          <div class="chart__grid" aria-hidden="true"><span style="top:0"><b>100</b></span><span style="top:50%"><b>50</b></span><span style="top:100%"><b>0</b></span></div>
          <ol class="chart__bars">${bars}</ol>
        </div>
      </section>
      <section class="card">
        <h2>Accuracy by topic</h2>
        <p class="muted small">All questions answered in finished tests, weakest topics first.</p>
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
        <h1 tabindex="-1" data-autofocus><span aria-hidden="true">📈</span> History</h1>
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
      danger: true,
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
// Overlays: confirm dialog + image zoom
// ---------------------------------------------------------------------------
let lastFocus = null;

function closeOverlays() {
  document.querySelectorAll('.overlay').forEach((o) => o.dispatchEvent(new CustomEvent('close-overlay')));
}

function openOverlay(className, html, label) {
  lastFocus = document.activeElement;
  const o = document.createElement('div');
  o.className = `overlay ${className}`;
  o.setAttribute('role', 'dialog');
  o.setAttribute('aria-modal', 'true');
  o.setAttribute('aria-label', label);
  o.innerHTML = html;
  document.body.appendChild(o);
  document.body.classList.add('has-overlay');
  app.setAttribute('aria-hidden', 'true');
  const close = () => {
    o.remove();
    if (!document.querySelector('.overlay')) {
      document.body.classList.remove('has-overlay');
      app.removeAttribute('aria-hidden');
    }
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
  };
  o.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') o.dispatchEvent(new CustomEvent('close-overlay'));
    if (e.key === 'Tab') {
      // keep focus inside the dialog
      const f = [...o.querySelectorAll('button, [href], [tabindex]:not([tabindex="-1"])')];
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) {
        e.preventDefault();
        f[f.length - 1].focus();
      } else if (!e.shiftKey && i === f.length - 1) {
        e.preventDefault();
        f[0].focus();
      }
    }
  });
  return { o, close };
}

function confirmDialog({ title, body, ok = 'OK', cancel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    const { o, close } = openOverlay(
      'overlay--dialog',
      `<div class="dialog">
         <h2 class="dialog__title">${esc(title)}</h2>
         <p class="dialog__body">${body}</p>
         <div class="dialog__actions">
           <button class="btn btn-secondary" type="button" data-r="0">${esc(cancel)}</button>
           <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" type="button" data-r="1">${esc(ok)}</button>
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
    o.querySelector('[data-r="0"]').focus();
  });
}

function openZoom(img) {
  if (!img) return;
  const { o, close } = openOverlay(
    'overlay--zoom',
    `<div class="zoom__bar">
       <span class="zoom__hint">Pinch or tap the picture to zoom</span>
       <button class="btn btn-small zoom__close" type="button" data-close>✕ Close</button>
     </div>
     <div class="zoom__stage"><img src="${esc(img.getAttribute('src'))}" alt="${esc(img.alt)}"></div>`,
    'Enlarged picture',
  );
  o.addEventListener('close-overlay', close);
  o.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) close();
    else if (e.target.tagName === 'IMG') o.classList.toggle('is-zoomed');
    else if (e.target.classList.contains('zoom__stage') && !o.classList.contains('is-zoomed')) close();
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
    route();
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
      location.hash = `#/test/${encodeURIComponent(id)}`;
    }
  }
});

window.addEventListener('hashchange', route);
window.addEventListener('resize', () => requestAnimationFrame(markScrollableTables));
route();
