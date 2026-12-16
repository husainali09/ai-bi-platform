/**
 * Grounding checks for AI analysis text:
 * - renderPlaceholders(): replaces {F12} / {C1} with values computed by the server
 * - findUngroundedNumbers(): lists numerals the model wrote itself that do not come from
 *   the data, the question or the computed facts (they are reported, never trusted)
 */

const PLACEHOLDER = /\{\s*([FCE]\d+)\s*\}/g; // F: analysis facts, C: comparisons, E: insight evidence

/**
 * @param {string} text
 * @param {Map<string, { formatted: string }>} values  F# and C# ids -> rendered value
 * @returns {{ text: string, cited: string[], unknown: string[] }}
 */
export function renderPlaceholders(text, values) {
  const cited = new Set();
  const unknown = new Set();
  const rendered = String(text ?? '').replace(PLACEHOLDER, (_, id) => {
    const v = values.get(id);
    if (!v) {
      unknown.add(id);
      return '[unavailable]';
    }
    cited.add(id);
    return v.formatted;
  });
  return { text: rendered, cited: [...cited], unknown: [...unknown] };
}

const NUMERAL = /(?<![\w.])[-+]?\$?\d(?:[\d,]*\d)?(?:\.\d+)?%?/g;
const ISO_DATE = /\b\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+Z?)?\b/g;

const parseNumeral = (token) => Number.parseFloat(token.replace(/[$,%+]/g, ''));

/**
 * Every number and date the text may legitimately contain: from the data, the question,
 * the computed facts and extra context (parameters, the data range, today's date).
 * Returns a Set of numbers with a `dates` property (Set of YYYY-MM-DD strings).
 */
export function allowedNumbers({ rows, question = '', facts = [], extra = [], texts = [] }) {
  const allowed = new Set();
  const dates = new Set();
  allowed.dates = dates;
  const addNum = (v) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return;
    for (const x of [v, Math.abs(v)]) {
      allowed.add(x);
      allowed.add(Math.round(x));
      allowed.add(Math.round(x * 10) / 10);
      allowed.add(Math.round(x * 100) / 100);
    }
  };
  const addText = (s) => {
    const text = String(s);
    for (const m of text.matchAll(ISO_DATE)) {
      dates.add(m[0].slice(0, 10));
      addNum(Number(m[0].slice(0, 4))); // its year
    }
    for (const m of text.replace(ISO_DATE, ' ').matchAll(NUMERAL)) addNum(parseNumeral(m[0]));
  };
  for (const row of rows) {
    for (const v of row) {
      if (typeof v === 'number') addNum(v);
      else if (typeof v === 'string' || v instanceof Date) addText(v instanceof Date ? v.toISOString().slice(0, 10) : v); // dates, ids, names
    }
  }
  for (const f of facts) addNum(f.value);
  addText(question);
  for (const t of texts) addText(t);
  for (const v of extra) addNum(v);
  for (let i = 0; i <= 12; i += 1) allowed.add(i); // small counts and month numbers
  return allowed;
}

/**
 * Numerals written directly in the text (placeholders excluded) that are not allowed.
 * @param {string} text  the model's text BEFORE placeholders are rendered
 * @param {Set<number>} allowed
 */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_NAME = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const WORD_DATE = new RegExp(String.raw`\b${MONTH_NAME}\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?\b|\b(\d{1,2})(?:st|nd|rd|th)? ${MONTH_NAME}\.?(?:,? (\d{4}))?\b`, 'gi');

export function findUngroundedNumbers(text, allowed) {
  const out = [];
  let stripped = String(text ?? '').replace(PLACEHOLDER, ' ');
  // Dates are checked as whole dates, then removed so their parts aren't read as numbers.
  for (const m of stripped.matchAll(ISO_DATE)) {
    if (!allowed.dates?.has(m[0].slice(0, 10))) out.push(m[0]);
  }
  stripped = stripped.replace(ISO_DATE, ' ');
  // Dates written out ("November 30, 2026" / "30 November 2026") are checked against the same dates.
  stripped = stripped.replace(WORD_DATE, (whole, m1, d1, y1, d2, m2, y2) => {
    const month = MONTHS.indexOf((m1 ?? m2).slice(0, 3).toLowerCase()) + 1;
    const day = Number(d1 ?? d2);
    const year = y1 ?? y2;
    const known = [...(allowed.dates ?? [])].some((d) => Number(d.slice(5, 7)) === month && Number(d.slice(8, 10)) === day &&
      (!year || d.startsWith(year)));
    if (!known) out.push(whole.trim());
    return ' ';
  });
  for (const m of stripped.matchAll(NUMERAL)) {
    const n = parseNumeral(m[0]);
    if (!Number.isFinite(n)) continue;
    if (allowed.has(n) || allowed.has(Math.abs(n))) continue;
    // Years such as 2025 are fine when the data or question mention them (already in allowed).
    out.push(m[0]);
  }
  return [...new Set(out)];
}
