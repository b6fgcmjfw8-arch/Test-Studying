// Small helpers shared by the views.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escape text that must NOT be interpreted as HTML (titles, sections, …). */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/**
 * Escape a string but keep a few harmless inline tags (no attributes), e.g. "CO<sub>2</sub>".
 * Used for answer choices, which are normally plain text.
 */
const INLINE = /&lt;(\/?)(b|i|em|strong|u|sup|sub|br)\s*(\/?)&gt;/gi;
export const inlineHtml = (s) => esc(s).replace(INLINE, (_, close, tag) => `<${close}${tag.toLowerCase()}>`);

/** Trusted HTML from the question bank (passage / question / explanation). */
export const trusted = (s) => String(s ?? '');

/** Strip tags, for aria labels and short previews. */
export const plain = (s) =>
  String(s ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    // Table cells, rows, list items and paragraphs become word breaks so previews don't run words together.
    .replace(/<\/(td|th|tr|li|p)>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();

export const LETTERS = 'ABCDEFGH';

export const pct = (score, total) => (total ? Math.round((100 * score) / total) : 0);

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function formatDate(ms) {
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
/** "Today · 10:55 PM", "Yesterday · 9:02 AM", otherwise "Mon, Dec 14 · 4:10 PM" (year added if not this year). */
export function formatRelative(ms, now = Date.now()) {
  const d = new Date(ms);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const day = (x) => new Date(x).setHours(0, 0, 0, 0);
  const diff = Math.round((day(now) - day(ms)) / 86400000);
  if (diff === 0) return `Today · ${time}`;
  if (diff === 1) return `Yesterday · ${time}`;
  const opts = { weekday: 'short', month: 'short', day: 'numeric' };
  if (d.getFullYear() !== new Date(now).getFullYear()) opts.year = 'numeric';
  return `${d.toLocaleDateString(undefined, opts)} · ${time}`;
}

/** Short date for chart labels, e.g. "Dec 14". */
export const shortDate = (ms) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/**
 * How a question's answer choices should be shown:
 *   'letters' – every choice is a diagram label such as "B" (no extra A/B/C/D badge, or the two clash)
 *   'tf'      – True / False
 *   'mc'      – normal multiple choice with A/B/C/D badges
 */
export function choiceKind(q) {
  const cs = (q && Array.isArray(q.choices) ? q.choices : []).map((c) => plain(c));
  if (cs.length && cs.every((c) => /^[A-H]$/.test(c))) return 'letters';
  if (cs.length === 2 && cs.every((c) => /^(true|false)$/i.test(c))) return 'tf';
  return 'mc';
}

/**
 * HTML label for a choice as she saw it: "B. Osmosis" for normal questions, just "E" or "False"
 * for diagram-letter and True/False questions. `orig` is the ORIGINAL choice index.
 */
export function answerLabel(q, order, orig) {
  const k = order.indexOf(orig);
  if (k < 0 || orig == null || q.choices[orig] == null) return '—';
  const text = inlineHtml(q.choices[orig]);
  return choiceKind(q) === 'mc' ? `${LETTERS[k]}. ${text}` : text;
}

export function formatDateTime(ms) {
  const d = new Date(ms);
  return (
    d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) +
    ' · ' +
    d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  );
}

/** Resolve a path inside a test folder (e.g. "images/x.png") relative to the site root. */
export function testAsset(test, rel) {
  if (!rel) return '';
  if (/^(https?:|data:|\/)/i.test(rel)) return rel;
  const base = test.path.replace(/[^/]*$/, ''); // "tests/<id>/"
  return base + rel.replace(/^\.\//, '');
}

/** Visual theme for a test: emoji + accent colours. tests.json may set an optional "accent". */
const THEMES = [
  { match: /science|bio|plant/i, emoji: '🌱', accent: '#0f9d78', strong: '#0b7a5e', soft: '#e2f5ee', tint: '#f3fbf8' },
  { match: /math/i, emoji: '📐', accent: '#4f6bed', strong: '#3a52c4', soft: '#e7ebfd', tint: '#f5f7ff' },
  { match: /social|history|geo/i, emoji: '🌎', accent: '#e07a1f', strong: '#b85f0f', soft: '#fdeedd', tint: '#fff9f2' },
  { match: /english|ela|language|french/i, emoji: '📚', accent: '#c2417a', strong: '#9c2f61', soft: '#fbe5ef', tint: '#fff6fa' },
];
const DEFAULT_THEME = { emoji: '📝', accent: '#7a5af0', strong: '#5e41cc', soft: '#ece7fd', tint: '#f8f6ff' };

export function themeFor(test) {
  const key = `${test.subject || ''} ${test.title || ''} ${test.id || ''}`;
  const t = THEMES.find((x) => x.match.test(key)) || DEFAULT_THEME;
  if (typeof test.accent === 'string' && /^#[0-9a-f]{6}$/i.test(test.accent)) {
    return { ...t, accent: test.accent, strong: test.accent, soft: test.accent + '22', tint: test.accent + '0d' };
  }
  return t;
}

export function themeStyle(test) {
  const t = themeFor(test);
  return `--accent:${t.accent};--accent-strong:${t.strong};--accent-soft:${t.soft};--accent-tint:${t.tint}`;
}
