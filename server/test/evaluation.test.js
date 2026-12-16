import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { caseStatus, check, compareResults, isEmptyResult, normalize, sameValue, statedNumbers, summarize } from '../src/evaluation/compare.js';
import { chartConsistent, mentions } from '../src/evaluation/suites/questions.js';
import { outcomeOf } from '../src/evaluation/helpers.js';
import { QUESTION_CASES, QUESTION_CATEGORIES, CONVERSATION_CASES } from '../src/evaluation/cases.js';

const col = (name, category = 'number') => ({ name, type: category === 'number' ? 'numeric' : 'text', category });
const res = (columns, rows) => ({ columns, rows, rowCount: rows.length, status: 'success' });

describe('evaluation: result comparison', () => {
  const expected = res([col('category_name', 'text'), col('revenue')], [['Electronics', 5200.5], ['Furniture', 3100.25]]);

  test('matches regardless of column names, extra columns and row order', () => {
    const actual = res([col('category_id', 'text'), col('category', 'text'), col('units'), col('total_revenue')],
      [['CAT-2', 'Furniture', 12, 3100.25], ['CAT-1', 'Electronics', 40, 5200.5]]);
    assert.equal(compareResults(expected, actual).match, true);
  });

  test('detects a wrong value, a missing row and the wrong order', () => {
    assert.equal(compareResults(expected, res(expected.columns, [['Electronics', 5200.5], ['Furniture', 3000]])).match, false);
    assert.match(compareResults(expected, res(expected.columns, [['Electronics', 5200.5]])).reason, /Expected 2 row/);
    const swapped = res(expected.columns, [['Furniture', 3100.25], ['Electronics', 5200.5]]);
    assert.equal(compareResults(expected, swapped, { ordered: true }).match, false);
    assert.equal(compareResults(expected, swapped).match, true);
  });

  test('columns must match row by row, not just one by one', () => {
    const mixed = res(expected.columns, [['Electronics', 3100.25], ['Furniture', 5200.5]]);
    assert.equal(compareResults(expected, mixed).match, false);
  });

  test('tolerates rounding to the cent, dates as timestamps, numbers as text and ratios as percentages', () => {
    assert.equal(sameValue(normalize(5200.499), normalize(5200.5)), true);
    assert.equal(normalize('2026-11-01T00:00:00.000Z'), '2026-11-01');
    assert.equal(normalize(new Date('2026-11-01T00:00:00Z')), '2026-11-01');
    assert.equal(normalize('236079.79'), 236079.79);
    assert.equal(sameValue(0.0472, 4.72), true);
  });

  test('values mode accepts another shape (two rows vs two columns)', () => {
    const exp = res([col('revenue_2024'), col('revenue_2025')], [[196012.84, 221602]]);
    const act = res([col('year'), col('net_revenue')], [[2024, 196012.84], [2025, 221602]]);
    assert.equal(compareResults(exp, act, { match: 'values' }).match, true);
    assert.equal(compareResults(exp, res(act.columns, [[2024, 196012.84]]), { match: 'values' }).match, false);
  });

  test('empty results: no rows, or only null / zero', () => {
    assert.equal(isEmptyResult(res([col('x')], [])), true);
    assert.equal(isEmptyResult(res([col('x')], [[null]])), true);
    assert.equal(isEmptyResult(res([col('x')], [[0]])), true);
    assert.equal(isEmptyResult(res([col('x')], [[12]])), false);
  });
});

describe('evaluation: checks and scoring', () => {
  test('stated figures in a reply', () => {
    assert.deepEqual(statedNumbers('Revenue was $236,079.79 (up 12.5%) from 1,417 orders in 2026.'), ['$236,079.79', '12.5%', '1,417']);
    assert.deepEqual(statedNumbers('There is no data for 2019.'), []);
  });

  test('mentions: the leader by name, or the single value formatted', () => {
    const top = res([col('product_name', 'text'), col('revenue')], [['Ergonomic Office Chair', 15249.39]]);
    assert.equal(mentions('The Ergonomic Office Chair led with $15,249.39.', top, 'first').ok, true);
    assert.equal(mentions('Wireless Earbuds led.', top, 'first').ok, false);
    const cat = res([col('category_name', 'text'), col('revenue')], [['Books & Stationery', 5248.37]]);
    assert.equal(mentions('Books and Stationery had the lowest revenue.', cat, 'first').ok, true);
    const single = res([col('net_revenue')], [[236079.79]]);
    assert.equal(mentions('Net revenue reached $236,079.79 this year.', single, 'value').ok, true);
    assert.equal(mentions('Net revenue reached $236,000.', single, 'value').ok, false);
  });

  test('chart consistency with the result', () => {
    const r = res([col('category_name', 'text'), col('revenue')], [['A', 1], ['B', 2]]);
    const v = { display: 'chart', config: { type: 'bar', xAxis: { column: 'category_name' }, series: [{ column: 'revenue' }] }, data: [{ x: 'A', s1: 1 }, { x: 'B', s1: 2 }] };
    assert.equal(chartConsistent(v, r).ok, true);
    assert.equal(chartConsistent({ ...v, config: { ...v.config, series: [{ column: 'category_name' }] } }, r).ok, false);
    assert.equal(chartConsistent({ ...v, config: { ...v.config, xAxis: { column: 'region' } } }, r).ok, false);
    assert.equal(chartConsistent(null, r).ok, false);
  });

  test('outcome of a reply', () => {
    assert.equal(outcomeOf({ kind: 'clarify' }), 'clarify');
    assert.equal(outcomeOf({ kind: 'text' }), 'decline');
    assert.equal(outcomeOf({ kind: 'query' }, true), 'empty');
    assert.equal(outcomeOf({ kind: 'query' }, false), 'answer');
  });

  test('case status and run summary', () => {
    assert.equal(caseStatus([check('sql', 'a', true), check('sql', 'b', true)]), 'pass');
    assert.equal(caseStatus([check('sql', 'a', true), check('chart', 'b', false)]), 'fail');
    assert.equal(caseStatus([], 'AI_UNAVAILABLE'), 'error');
    const s = summarize([
      { suite: 'questions', category: 'ranking', status: 'pass', checks: [check('sql', 'x', true), check('chart', 'y', true)], latencyMs: 1000, inputTokens: 100, outputTokens: 10, aiCalls: 2 },
      { suite: 'questions', category: 'ranking', status: 'fail', checks: [check('sql', 'x', false), check('chart', 'y', true)], latencyMs: 3000, inputTokens: 200, outputTokens: 20, aiCalls: 2, regenerations: 1, executionErrors: 1 },
      { suite: 'questions', category: 'date', status: 'error', checks: [], latencyMs: null },
    ]);
    assert.equal(s.score, 50);
    assert.equal(s.reliability, 66.7);
    assert.equal(s.dimensions.sql.score, 50);
    assert.equal(s.dimensions.chart.score, 100);
    assert.equal(s.categories.ranking.score, 50);
    assert.equal(s.categories.date.errored, 1);
    assert.equal(s.metrics.latencyAvgMs, 2000);
    assert.equal(s.metrics.inputTokens, 300);
    assert.equal(s.metrics.sqlRegenerations, 1);
    assert.equal(s.metrics.aiErrors, 1);
  });
});

describe('evaluation: case definitions', () => {
  test('every scenario from the spec is covered, ids are unique, answers have references', () => {
    const ids = [...QUESTION_CASES.map((c) => c.id), ...CONVERSATION_CASES.map((c) => c.id)];
    assert.equal(new Set(ids).size, ids.length);
    for (const cat of Object.keys(QUESTION_CATEGORIES)) assert.ok(QUESTION_CASES.some((c) => c.category === cat), cat);
    for (const c of QUESTION_CASES) {
      if ((c.expect.status ?? 'answer') === 'answer') assert.ok(c.expect.reference, c.id);
    }
  });
});
