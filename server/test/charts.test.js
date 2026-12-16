import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildChartData, recommendChart, resolveVisualization, validateChartConfig } from '../src/charts/chartConfig.js';

const col = (name, category = 'number', type = 'numeric') => ({ name, category, type });

const monthly = {
  columns: [col('order_month', 'datetime', 'date'), col('net_revenue'), col('paid_orders', 'number', 'bigint')],
  rows: [['2026-03-01', 300, 3], ['2026-01-01', 100, 1], ['2026-02-01', 200, 2]],
};
const products = {
  columns: [col('product_id', 'text', 'character varying'), col('product_name', 'text', 'character varying'), col('revenue'), col('units_sold', 'number', 'bigint')],
  rows: [['P1', 'Ergonomic Office Chair', 3749.85, 15], ['P2', 'Noise-Cancelling Headphones', 3599.76, 24], ['P3', 'Air Fryer 5L', 3149.65, 35]],
};
const categories = {
  columns: [col('category_name', 'text', 'text'), col('revenue')],
  rows: [['Electronics', 500], ['Home', 300], ['Furniture', 200], ['Toys', 50], ['Books', 40], ['Garden', 30], ['Sports', 20], ['Beauty', 10]],
};
const chart = (over) => ({ type: 'bar', title: 'T', xColumn: '', xLabel: '', yLabel: '', series: [], orientation: 'vertical', stacked: false, reason: '', ...over });

describe('rule-based recommendations (the examples in the spec)', () => {
  test('monthly revenue -> line', () => {
    const r = recommendChart(monthly, 'Monthly revenue in 2026');
    assert.equal(r.type, 'line');
    assert.equal(r.xColumn, 'order_month');
    assert.deepEqual(r.series.map((s) => s.column), ['net_revenue'], 'orders (a count) never share the money axis');
  });
  test('sales trend -> area', () => assert.equal(recommendChart(monthly, 'Show the sales trend this year').type, 'area'));
  test('top-selling products -> bar, named by product name not id', () => {
    const r = recommendChart(products, 'Top-selling products by revenue');
    assert.equal(r.type, 'bar');
    assert.equal(r.xColumn, 'product_name');
    assert.equal(r.series[0].column, 'revenue');
    assert.equal(r.orientation, 'horizontal', 'long names');
  });
  test('revenue by category -> pie', () => {
    assert.equal(recommendChart(categories, 'Revenue by category').type, 'pie');
    assert.equal(recommendChart(categories, 'What is the revenue by product category in 2026?').type, 'pie');
    const r = recommendChart({ columns: [col('category_name', 'text', 'text'), col('category_revenue')], rows: categories.rows }, 'revenue by category');
    assert.equal(r.title, 'Revenue by category');
  });
  test('a ranking question stays a bar chart', () => assert.equal(recommendChart(categories, 'Which categories sell the most?').type, 'bar'));
  test('a single row -> table', () => assert.equal(recommendChart({ columns: monthly.columns, rows: [monthly.rows[0]] }, 'x').type, 'table'));
  test('no category column -> table', () =>
    assert.equal(recommendChart({ columns: [col('a'), col('b')], rows: [[1, 2], [3, 4]] }, 'x').type, 'table'));
});

describe('validation', () => {
  test('accepts a good line chart and sorts time oldest first, months as YYYY-MM', () => {
    const v = validateChartConfig(chart({ type: 'line', xColumn: 'order_month', series: [{ column: 'net_revenue', label: 'Revenue' }] }), monthly);
    assert.equal(v.valid, true);
    assert.deepEqual(buildChartData(v.config, monthly).map((p) => p.x), ['2026-01', '2026-02', '2026-03']);
  });
  test('rejects unknown and non-numeric columns', () => {
    const v = validateChartConfig(chart({ xColumn: 'nope', series: [{ column: 'product_name', label: 'x' }] }), products);
    assert.equal(v.valid, false);
    assert.ok(v.errors.some((e) => /x column "nope"/.test(e)));
    assert.ok(v.errors.some((e) => /not numeric/.test(e)));
  });
  test('line needs a time axis', () => {
    const v = validateChartConfig(chart({ type: 'line', xColumn: 'product_name', series: [{ column: 'revenue', label: 'r' }] }), products);
    assert.equal(v.valid, false);
  });
  test('mixed units: the second series is dropped (no dual axis)', () => {
    const v = validateChartConfig(chart({ type: 'line', xColumn: 'order_month', series: [{ column: 'net_revenue', label: 'R' }, { column: 'paid_orders', label: 'O' }] }), monthly);
    assert.equal(v.valid, true);
    assert.equal(v.config.series.length, 1);
    assert.match(v.warnings[0], /second axis/);
  });
  test('pie: one measure, additive, positive; >8 slices fold into Other', () => {
    const v = validateChartConfig(chart({ type: 'pie', xColumn: 'category_name', series: [{ column: 'revenue', label: 'Revenue' }] }), categories);
    assert.equal(v.valid, true);
    assert.equal(buildChartData(v.config, categories).length, 8, '8 categories fit');
    const ten = { columns: categories.columns, rows: [...categories.rows, ['Food', 6], ['Music', 4]] };
    const data = buildChartData(v.config, ten);
    assert.equal(data.length, 8);
    assert.deepEqual(data.at(-1), { x: 'Other (3)', s1: 20 });
    const avg = { columns: [col('category_name', 'text', 'text'), col('avg_price')], rows: [['a', 1], ['b', 2]] };
    assert.equal(validateChartConfig(chart({ type: 'pie', xColumn: 'category_name', series: [{ column: 'avg_price', label: 'p' }] }), avg).valid, false);
  });
  test('too many bars -> invalid', () => {
    const many = { columns: [col('name', 'text', 'text'), col('revenue')], rows: Array.from({ length: 31 }, (_, i) => [`n${i}`, i]) };
    assert.equal(validateChartConfig(chart({ xColumn: 'name', series: [{ column: 'revenue', label: 'r' }] }), many).valid, false);
  });
  test('malformed config -> invalid', () => assert.equal(validateChartConfig({ type: 'radar' }, monthly).valid, false));
});

describe('resolveVisualization', () => {
  test('uses a valid AI chart', () => {
    const v = resolveVisualization({ aiChart: chart({ type: 'area', xColumn: 'order_month', series: [{ column: 'net_revenue', label: 'R' }] }), result: monthly, question: 'q' });
    assert.equal(v.source, 'ai');
    assert.equal(v.config.type, 'area');
  });
  test('falls back to the rules when the AI chart is invalid, and says why', () => {
    const v = resolveVisualization({ aiChart: chart({ type: 'pie', xColumn: 'order_month', series: [{ column: 'net_revenue', label: 'R' }] }), result: monthly, question: 'monthly revenue' });
    assert.equal(v.source, 'rules');
    assert.equal(v.config.type, 'line');
    assert.equal(v.validation.valid, false);
    assert.match(v.fallbackReason, /did not fit/);
  });
});
