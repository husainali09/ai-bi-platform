import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildFacts, computeComparison, formatValue, unitFor } from '../src/analysis/resultFacts.js';
import { allowedNumbers, findUngroundedNumbers, renderPlaceholders } from '../src/analysis/grounding.js';

const col = (name, category = 'number', type = 'numeric') => ({ name, category, type });

describe('facts', () => {
  test('units from column names', () => {
    assert.equal(unitFor('net_revenue'), 'usd');
    assert.equal(unitFor('paid_orders'), 'count');
    assert.equal(unitFor('total_orders'), 'count');
    assert.equal(unitFor('average_order_value'), 'usd');
    assert.equal(unitFor('refund_rate_pct'), 'percent');
    assert.equal(unitFor('units_sold'), 'count');
  });

  test('formatting', () => {
    assert.equal(formatValue(3749.85, 'usd'), '$3,749.85');
    assert.equal(formatValue(-12, 'usd'), '-$12.00');
    assert.equal(formatValue(3982, 'count'), '3,982');
    assert.equal(formatValue(37.28, 'percent'), '37.28%');
  });

  test('comparison is computed in code; zero baseline has no percent', () => {
    assert.deepEqual(computeComparison(120, 100), { difference: 20, percentChange: 20, direction: 'up' });
    assert.deepEqual(computeComparison(80, 100), { difference: -20, percentChange: -20, direction: 'down' });
    assert.deepEqual(computeComparison(5, 0), { difference: 5, percentChange: null, direction: 'up' });
    assert.equal(computeComparison(null, 1), null);
  });

  test('time series: cells, aggregates and period-over-period changes', () => {
    const result = {
      columns: [col('order_month', 'datetime', 'date'), col('net_revenue'), col('paid_orders', 'number', 'bigint')],
      rows: [['2026-09-01', 20000, 100], ['2026-10-01', 25000, 110], ['2026-11-01', 20000, 99]],
    };
    const f = buildFacts(result);
    assert.equal(f.isTimeSeries, true);
    const find = (pred) => f.facts.find(pred);
    assert.equal(find((x) => x.kind === 'cell' && x.column === 'net_revenue' && x.row === 3).value, 20000);
    assert.equal(find((x) => x.description.startsWith('total of net_revenue')).value, 65000);
    const mom = find((x) => x.kind === 'change' && x.column === 'net_revenue' && /previous period/.test(x.description));
    assert.equal(mom.value, -20);
    assert.equal(mom.formatted, '-20%');
    assert.ok(find((x) => x.kind === 'change' && /first period/.test(x.description)));
    assert.equal(f.facts.some((x) => x.kind === 'share'), false, 'no shares for time series');
  });

  test('time series sorted newest first: changes still compare newest with the period before', () => {
    const f = buildFacts({
      columns: [col('period', 'text', 'text'), col('net_revenue')],
      rows: [['2026-11', 36873.84], ['2026-10', 23438.69]],
    });
    const mom = f.facts.find((x) => x.kind === 'change');
    assert.equal(mom.value, 57.32);
    assert.match(mom.description, /period = 2026-11 vs previous period \(period = 2026-10\)/);
  });

  test('ranking: shares of total, no sum for non-additive columns', () => {
    const result = {
      columns: [col('product_name', 'text', 'text'), col('revenue'), col('avg_price')],
      rows: [['A', 600, 10], ['B', 300, 20], ['C', 100, 30]],
    };
    const f = buildFacts(result);
    assert.equal(f.isTimeSeries, false);
    assert.equal(f.facts.find((x) => x.kind === 'share' && x.row === 1).value, 60);
    assert.equal(f.facts.some((x) => x.description.startsWith('total of avg_price')), false);
    assert.equal(f.facts.find((x) => x.description.startsWith('highest revenue')).description, 'highest revenue (product_name = A)');
  });

  test('empty and all-null results', () => {
    assert.equal(buildFacts({ columns: [col('x')], rows: [] }).facts.length, 0);
    assert.equal(buildFacts({ columns: [col('x'), col('y')], rows: [[null, null]] }).allNull, true);
    assert.equal(buildFacts({ columns: [col('net_revenue'), col('paid_orders')], rows: [[null, 0]] }).allNull, true, 'SUM/COUNT over no rows');
    assert.equal(buildFacts({ columns: [col('region', 'text', 'text'), col('refunds')], rows: [['West', 0]] }).allNull, false, 'a real zero');
  });
});

describe('grounding', () => {
  const values = new Map([['F1', { formatted: '$3,749.85' }], ['C1', { formatted: '+12.5% (+$100.00)' }]]);

  test('renders placeholders and reports unknown ids', () => {
    const r = renderPlaceholders('Revenue was {F1}, {C1} vs last month; {F9} missing.', values);
    assert.equal(r.text, 'Revenue was $3,749.85, +12.5% (+$100.00) vs last month; [unavailable] missing.');
    assert.deepEqual(r.cited.sort(), ['C1', 'F1']);
    assert.deepEqual(r.unknown, ['F9']);
  });

  test('flags invented numbers, accepts data values, dates and question numbers', () => {
    const allowed = allowedNumbers({
      rows: [['2026-11-01', 3749.85, 15]],
      question: 'top 5 products in 2026',
      facts: [{ value: 37.28 }],
    });
    assert.deepEqual(findUngroundedNumbers('Revenue {F1} in 2026-11-01 for the top 5; 15 units; up 37.28% and 37.3%.', allowed), []);
    assert.deepEqual(findUngroundedNumbers('Revenue grew 42% to $1,234,567.', allowed), ['42%', '$1,234,567']);
  });

  test('dates are checked as whole dates; trailing punctuation is ignored', () => {
    const allowed = allowedNumbers({ rows: [], question: 'this month', texts: ['2026-11-30'] });
    assert.deepEqual(findUngroundedNumbers('Data ends on 2026-11-30, so nothing yet.', allowed), []);
    assert.deepEqual(findUngroundedNumbers('Sales peaked on 2026-07-14.', allowed), ['2026-07-14']);
    assert.deepEqual(findUngroundedNumbers('Orders run up to November 30, 2026; nothing after 30 Nov.', allowed), []);
    assert.deepEqual(findUngroundedNumbers('Sales peaked on July 14, 2026.', allowed), ['July 14, 2026']);
  });
});
