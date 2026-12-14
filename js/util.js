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
