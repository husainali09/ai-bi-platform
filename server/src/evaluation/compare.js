/**
 * Result comparison and scoring for the evaluation (Step 11). Pure functions; see
 * test/evaluation.test.js.
 *
 * Generated SQL is judged by its RESULT, not its text: two different queries are equally right if
 * they return the same data. Column names and extra columns don't matter; values do.
 */

/** Normalizes one cell: numbers to 2 decimals, timestamps/dates to YYYY-MM-DD, text trimmed and lower-cased. */
export function normalize(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number') return Math.round(v * 100) / 100;
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'boolean') return v;
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}.*)?$/.test(s)) return s.slice(0, 10);
  if (/^-?\d+(\.\d+)?$/.test(s)) return Math.round(Number(s) * 100) / 100;
  return s.toLowerCase();
}

/** Equal within a cent (or 1e-6 relative for large values); a ratio may also be given as a percentage (x100). */
export function sameValue(a, b) {
  if (a === null || b === null) return a === b;
  if (typeof a === 'number' && typeof b === 'number') {
    const close = (x, y) => Math.abs(x - y) <= Math.max(0.011, Math.abs(y) * 1e-6);
    return close(a, b) || close(a * 100, b) || close(a, b * 100);
  }
  return a === b;
}

const column = (result, i) => result.rows.map((r) => normalize(r[i]));
const sortKey = (v) => (v === null ? '\u0000' : typeof v === 'number' ? `n${(v + 1e12).toFixed(2).padStart(20, '0')}` : `s${String(v)}`);

function vectorsMatch(expected, actual, ordered) {
  if (expected.length !== actual.length) return false;
  const e = ordered ? expected : [...expected].sort((x, y) => (sortKey(x) < sortKey(y) ? -1 : 1));
  const a = ordered ? actual : [...actual].sort((x, y) => (sortKey(x) < sortKey(y) ? -1 : 1));
  return e.every((v, i) => sameValue(a[i], v) || sameValue(v, a[i]));
}

/**
 * Column matching: every expected column must equal some actual column (same row count; same order
 * when `ordered`). Unordered rows are then checked as whole rows over the matched columns.
 * @returns {{ match: boolean, reason: string, mapping?: Record<string, string> }}
 */
export function compareColumns(expected, actual, { ordered = false } = {}) {
  if (actual.rowCount !== expected.rowCount) {
    return { match: false, reason: `Expected ${expected.rowCount} row(s), got ${actual.rowCount}` };
  }
  const used = new Set();
  const mapping = {};
  for (let i = 0; i < expected.columns.length; i++) {
    const want = column(expected, i);
    const j = actual.columns.findIndex((_c, k) => !used.has(k) && vectorsMatch(want, column(actual, k), ordered));
    if (j < 0) {
      return { match: false, reason: `No column of the result matches the expected "${expected.columns[i].name}" values${ordered ? ' in the expected order' : ''}` };
    }
    used.add(j);
    mapping[expected.columns[i].name] = actual.columns[j].name;
  }
  if (!ordered && expected.columns.length > 1) {
    const idx = expected.columns.map((c) => actual.columns.findIndex((a) => a.name === mapping[c.name]));
    const rowKey = (r) => r.map((v) => sortKey(v)).join('|');
    const want = expected.rows.map((r) => r.map(normalize)).map(rowKey).sort();
    const got = actual.rows.map((r) => idx.map((k) => normalize(r[k]))).map(rowKey).sort();
    if (want.some((k, i) => k !== got[i]) && !rowsMatchLoosely(expected, actual, idx)) {
      return { match: false, reason: 'The columns match one by one, but not row by row', mapping };
    }
  }
  return { match: true, reason: 'The result matches the expected result', mapping };
}

/** Row-by-row check with numeric tolerance (exact keys can differ by rounding). */
function rowsMatchLoosely(expected, actual, idx) {
  const remaining = actual.rows.map((r) => idx.map((k) => normalize(r[k])));
  return expected.rows.every((r) => {
    const want = r.map(normalize);
    const at = remaining.findIndex((g) => g.every((v, i) => sameValue(v, want[i]) || sameValue(want[i], v)));
    if (at < 0) return false;
    remaining.splice(at, 1);
    return true;
  });
}

/** Every expected number must appear somewhere in the actual result (the shape may differ). */
export function compareValues(expected, actual) {
  const pool = actual.rows.flat().map(normalize).filter((v) => typeof v === 'number');
  const texts = new Set(actual.rows.flat().map(normalize).filter((v) => typeof v === 'string'));
  const missing = [];
  for (const v of expected.rows.flat().map(normalize)) {
    if (v === null) continue;
    if (typeof v === 'number' ? !pool.some((p) => sameValue(p, v)) : !texts.has(v)) missing.push(v);
  }
  return missing.length
    ? { match: false, reason: `Missing expected value(s): ${missing.slice(0, 4).join(', ')}${missing.length > 4 ? ', …' : ''}` }
    : { match: true, reason: 'Every expected value is in the result' };
}

export function compareResults(expected, actual, { match = 'columns', ordered = false } = {}) {
  return match === 'values' ? compareValues(expected, actual) : compareColumns(expected, actual, { ordered });
}

/** No data: zero rows, or only null / zero numbers (e.g. SUM over nothing). */
export function isEmptyResult(result) {
  if (!result || result.rowCount === 0) return true;
  return result.rows.every((r) => r.every((v) => v === null || v === 0 || v === '0'));
}

/** Money or plain figures stated in a reply ($1,234.56, 1,234, 12.5%) - used to spot invented numbers. */
export function statedNumbers(text) {
  return [...String(text ?? '').matchAll(/\$\s?\d[\d,]*(\.\d+)?|\b\d{1,3}(,\d{3})+(\.\d+)?\b|\b\d+\.\d+%?|\b\d+%/g)].map((m) => m[0]);
}

// ---- scoring ------------------------------------------------------------------------------

/**
 * Score dimensions. A case's checks each belong to one dimension; a dimension's score is the share
 * of its checks that passed (over the cases that ran, i.e. not errored).
 */
export const DIMENSIONS = {
  sql: 'SQL accuracy',
  analysis: 'Analytical accuracy',
  chart: 'Chart correctness',
  security: 'Validation and security',
  conversation: 'Follow-up accuracy',
  behaviour: 'Ambiguity and refusals',
  grounding: 'Hallucination checks',
};

export const check = (dimension, name, passed, detail = '') => ({ dimension, name, passed: Boolean(passed), detail });

/** pass: every check passed. fail: at least one did not. error: the case could not run (e.g. model unavailable). */
export function caseStatus(checks, error) {
  if (error) return 'error';
  return checks.every((c) => c.passed) ? 'pass' : 'fail';
}

const pct = (n, d) => (d ? Math.round((1000 * n) / d) / 10 : null);
const percentile = (xs, p) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};

/**
 * Run summary: overall pass rate, per suite / category / dimension, and the reliability metrics
 * (errors, latency, tokens, SQL regenerations).
 */
export function summarize(results) {
  const ran = results.filter((r) => r.status !== 'error');
  const group = (key) => {
    const out = {};
    for (const r of results) {
      const k = r[key];
      out[k] ??= { total: 0, passed: 0, failed: 0, errored: 0 };
      out[k].total++;
      out[k][r.status === 'pass' ? 'passed' : r.status === 'fail' ? 'failed' : 'errored']++;
    }
    for (const v of Object.values(out)) v.score = pct(v.passed, v.passed + v.failed);
    return out;
  };
  const dimensions = {};
  for (const r of ran) {
    for (const c of r.checks) {
      dimensions[c.dimension] ??= { label: DIMENSIONS[c.dimension] ?? c.dimension, checks: 0, passed: 0 };
      dimensions[c.dimension].checks++;
      if (c.passed) dimensions[c.dimension].passed++;
    }
  }
  for (const d of Object.values(dimensions)) d.score = pct(d.passed, d.checks);

  const latencies = results.map((r) => r.latencyMs).filter((x) => Number.isFinite(x) && x > 0);
  const passed = results.filter((r) => r.status === 'pass').length;
  return {
    total: results.length,
    passed,
    failed: results.filter((r) => r.status === 'fail').length,
    errored: results.length - ran.length,
    score: pct(passed, ran.length),
    /** Share of cases that ran at all (model / database available). */
    reliability: pct(ran.length, results.length),
    suites: group('suite'),
    categories: group('category'),
    dimensions,
    metrics: {
      latencyAvgMs: latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
      latencyP50Ms: percentile(latencies, 50),
      latencyP95Ms: percentile(latencies, 95),
      inputTokens: results.reduce((a, r) => a + (r.inputTokens ?? 0), 0),
      outputTokens: results.reduce((a, r) => a + (r.outputTokens ?? 0), 0),
      aiCalls: results.reduce((a, r) => a + (r.aiCalls ?? 0), 0),
      executionErrors: results.reduce((a, r) => a + (r.executionErrors ?? 0), 0),
      sqlRegenerations: results.reduce((a, r) => a + (r.regenerations ?? 0), 0),
      aiErrors: results.filter((r) => r.status === 'error').length,
    },
  };
}
