// localStorage wrapper. All keys are versioned with the "tsq.v1." prefix so the
// format can change later without breaking old data.

const PREFIX = 'tsq.v1.';
const MAX_HISTORY = 300;
// Fallback when localStorage can't be written (storage full, private mode, blocked by a setting).
// Anything that failed to save lives here for the rest of the page load, and is read FIRST, so a
// stale copy still sitting in localStorage never hides the newer value.
const memory = new Map();
let persistent = true;

function rawGet(key) {
  if (memory.has(key)) return memory.get(key);
  try {
    return window.localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}
function rawSet(key, value) {
  try {
    window.localStorage.setItem(PREFIX + key, value);
    memory.delete(key);
  } catch {
    persistent = false;
    memory.set(key, value);
  }
}
function rawDel(key) {
  try {
    window.localStorage.removeItem(PREFIX + key);
  } catch {
    /* ignore */
  }
  memory.delete(key);
}

// Probe once at start-up so the app can say "scores can't be saved on this device".
try {
  window.localStorage.setItem(PREFIX + 'probe', '1');
  window.localStorage.removeItem(PREFIX + 'probe');
} catch {
  persistent = false;
}
/** False when this browser won't keep scores after the page closes. */
export const canSave = () => persistent;

function get(key, fallback) {
  const s = rawGet(key);
  if (s == null) return fallback;
  try {
    const v = JSON.parse(s);
    return v == null ? fallback : v;
  } catch {
    return fallback;
  }
}
function set(key, value) {
  rawSet(key, JSON.stringify(value));
}

// --- Per-question "seen" stats: { [questionId]: [timesSeen, lastSeenMs] } ---
export function getSeen(testId) {
  const v = get('seen.' + testId, {});
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}
export function markSeen(testId, questionId, when = Date.now()) {
  const s = getSeen(testId);
  const cur = Array.isArray(s[questionId]) ? s[questionId] : [0, 0];
  s[questionId] = [(cur[0] || 0) + 1, when];
  set('seen.' + testId, s);
}
/** Drop stats for questions that no longer exist in the bank. */
export function pruneSeen(testId, validIds) {
  const s = getSeen(testId);
  let changed = false;
  for (const id of Object.keys(s)) {
    if (!validIds.has(id)) {
      delete s[id];
      changed = true;
    }
  }
  if (changed) set('seen.' + testId, s);
}

// --- Ids used in the previous test (to avoid immediate repeats) ---
export const getPrevIds = (testId) => {
  const v = get('prev.' + testId, []);
  return Array.isArray(v) ? v : [];
};
export const setPrevIds = (testId, ids) => set('prev.' + testId, ids);

// --- In-progress test (one per test id) ---
export function getCurrent(testId) {
  const c = get('current.' + testId, null);
  if (!c || !Array.isArray(c.items) || !c.items.length) return null;
  return c;
}
export const setCurrent = (testId, c) => set('current.' + testId, c);
export const clearCurrent = (testId) => rawDel('current.' + testId);

// --- Last finished test (for the results screen) ---
export const getLastResult = () => get('lastResult', null);
export const setLastResult = (r) => set('lastResult', r);

// --- History: [{ at, score, total, missed: [section], items: [[id, section, correct0or1]] }] ---
export function getHistory(testId) {
  const v = get('history.' + testId, []);
  return Array.isArray(v) ? v.filter((a) => a && typeof a.score === 'number' && a.total > 0) : [];
}
export function addHistory(testId, attempt) {
  const h = getHistory(testId);
  h.push(attempt);
  set('history.' + testId, h.slice(-MAX_HISTORY));
}
export function clearHistory(testId) {
  // Scores only: question-rotation stats ("seen") are kept so she still gets fresh questions.
  rawDel('history.' + testId);
  const last = getLastResult();
  if (last && last.testId === testId) rawDel('lastResult');
}
