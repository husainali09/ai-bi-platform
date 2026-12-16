import { buildChartData, chartOfType, recommendChart, resolveVisualization, validateChartConfig } from '../../charts/chartConfig.js';
import { check } from '../compare.js';

/**
 * Chart configuration correctness (no AI): the rules pick a sensible chart for each result shape,
 * the validator rejects configurations that do not fit the data, and the plotted points are the
 * result's own values.
 */

const col = (name, category, type = category === 'number' ? 'numeric' : category === 'datetime' ? 'date' : 'text') => ({ name, type, category });
const months = Array.from({ length: 12 }, (_, i) => [`2026-${String(i + 1).padStart(2, '0')}-01`, 10000 + i * 731.5]);
const categories = ['Electronics', 'Furniture', 'Apparel', 'Home & Kitchen', 'Books & Stationery', 'Pet Supplies'];

const RESULTS = {
  monthly: { columns: [col('order_month', 'datetime'), col('net_revenue', 'number')], rows: months },
  share: { columns: [col('category_name', 'text'), col('revenue', 'number')], rows: categories.map((c, i) => [c, 9000 - i * 1200]) },
  top10: { columns: [col('product_name', 'text'), col('revenue', 'number')], rows: Array.from({ length: 10 }, (_, i) => [`Product with a fairly long name ${i + 1}`, 5000 - i * 300]) },
  single: { columns: [col('net_revenue', 'number')], rows: [[236079.79]] },
  manyCategories: { columns: [col('city', 'text'), col('orders', 'number')], rows: Array.from({ length: 40 }, (_, i) => [`City ${i + 1}`, 100 - i]) },
  twoMeasures: { columns: [col('order_month', 'datetime'), col('net_revenue', 'number'), col('paid_orders', 'number')], rows: months.map(([m, v], i) => [m, v, 50 + i]) },
  negative: { columns: [col('category_name', 'text'), col('growth', 'number')], rows: categories.map((c, i) => [c, i % 2 ? -500 - i : 800 + i]) },
};
for (const r of Object.values(RESULTS)) r.rowCount = r.rows.length;

const raw = (over) => ({ type: 'bar', title: 'Test', xColumn: 'category_name', xLabel: 'Category', yLabel: 'Revenue', series: [{ column: 'revenue', label: 'Revenue' }], orientation: 'vertical', stacked: false, reason: 'test', ...over });

const CASES = [
  { id: 'rules-time-series', category: 'rules', title: 'Monthly revenue → line or area chart', data: { kind: 'rules', result: 'monthly', question: 'Net revenue by month in 2026', types: ['line', 'area'] } },
  { id: 'rules-share', category: 'rules', title: 'Share by category → pie chart', data: { kind: 'rules', result: 'share', question: 'Share of revenue by category', types: ['pie'] } },
  { id: 'rules-ranking', category: 'rules', title: 'Top 10 products → horizontal bar chart', data: { kind: 'rules', result: 'top10', question: 'Top 10 products by revenue', types: ['bar'], orientation: 'horizontal' } },
  { id: 'rules-single-value', category: 'rules', title: 'A single value → table, not a chart', data: { kind: 'rules', result: 'single', question: 'Total revenue this year', types: ['table'] } },
  { id: 'rules-too-many-slices', category: 'rules', title: '40 categories → not a pie chart', data: { kind: 'rules', result: 'manyCategories', question: 'Share of orders by city', types: ['bar', 'table'] } },
  { id: 'rules-two-units', category: 'rules', title: 'Revenue and order count → not plotted on one axis', data: { kind: 'units', result: 'twoMeasures', question: 'Revenue and paid orders by month' } },
  { id: 'validate-unknown-column', category: 'validation', title: 'Rejects a chart on a column that is not in the result', data: { kind: 'invalid', result: 'share', config: raw({ xColumn: 'region' }) } },
  { id: 'validate-text-series', category: 'validation', title: 'Rejects a text column as a value series', data: { kind: 'invalid', result: 'share', config: raw({ series: [{ column: 'category_name', label: 'x' }] }) } },
  { id: 'validate-line-without-time', category: 'validation', title: 'Rejects a line chart over categories', data: { kind: 'invalid', result: 'share', config: raw({ type: 'line' }) } },
  { id: 'validate-pie-two-series', category: 'validation', title: 'Rejects a pie chart with two series', data: { kind: 'invalid', result: 'twoMeasures', config: raw({ type: 'pie', xColumn: 'order_month', series: [{ column: 'net_revenue', label: 'a' }, { column: 'paid_orders', label: 'b' }] }) } },
  { id: 'validate-pie-negative', category: 'validation', title: 'Rejects a pie chart with negative values', data: { kind: 'invalid', result: 'negative', config: raw({ type: 'pie', series: [{ column: 'growth', label: 'Growth' }] }) } },
  { id: 'validate-malformed', category: 'validation', title: 'Rejects a malformed configuration', data: { kind: 'invalid', result: 'share', config: { type: 'radar', series: 'revenue' } } },
  { id: 'validate-good-config', category: 'validation', title: 'Accepts a correct bar chart', data: { kind: 'valid', result: 'share', config: raw() } },
  { id: 'data-points', category: 'data', title: 'Plotted points are the result values, in order', data: { kind: 'points', result: 'monthly' } },
  { id: 'ai-fallback', category: 'data', title: 'An unsuitable AI chart falls back to the rules', data: { kind: 'fallback', result: 'monthly', config: raw({ type: 'pie', xColumn: 'order_month', series: [{ column: 'net_revenue', label: 'Revenue' }] }) } },
  { id: 'requested-type', category: 'data', title: 'A requested pie chart is refused for a time series', data: { kind: 'requested', result: 'monthly', type: 'pie' } },
];

function runChartCase(d) {
  const started = Date.now();
  const result = RESULTS[d.result];
  const checks = [];
  const details = {};
  if (d.kind === 'rules') {
    const v = resolveVisualization({ result, question: d.question });
    details.chosen = { type: v.config.type, orientation: v.config.orientation, reason: v.config.reason };
    checks.push(check('chart', 'Suitable chart type', d.types.includes(v.config.type), `Chose ${v.config.type}; expected ${d.types.join(' or ')}`));
    if (d.orientation) checks.push(check('chart', `${d.orientation} orientation`, v.config.orientation === d.orientation, `Got ${v.config.orientation}`));
  } else if (d.kind === 'units') {
    const v = resolveVisualization({ result, question: d.question });
    const units = new Set(v.config.series.map((s) => s.unit));
    details.chosen = { type: v.config.type, series: v.config.series.map((s) => `${s.column} (${s.unit})`) };
    checks.push(check('chart', 'One unit per chart (no dual axis)', units.size <= 1, `Series units: ${[...units].join(', ') || 'none'}`));
  } else if (d.kind === 'invalid' || d.kind === 'valid') {
    const v = validateChartConfig(d.config, result);
    details.errors = v.errors;
    const want = d.kind === 'valid';
    checks.push(check('chart', want ? 'Accepted' : 'Rejected', v.valid === want, v.errors[0] ?? 'Valid'));
  } else if (d.kind === 'points') {
    const cfg = validateChartConfig(recommendChart(result, 'Net revenue by month'), result).config;
    const points = buildChartData(cfg, result);
    const same = points.length === result.rows.length && points.every((p, i) => String(result.rows[i][0]).startsWith(p.x) && p.s1 === result.rows[i][1]); // monthly dates are shown as YYYY-MM
    checks.push(check('chart', 'Same values and order as the result', same, `${points.length} points`));
  } else if (d.kind === 'fallback') {
    const v = resolveVisualization({ aiChart: d.config, result, question: 'Revenue by month' });
    details.chosen = { type: v.config.type, source: v.source, fallbackReason: v.fallbackReason };
    checks.push(check('chart', 'Falls back to a rule-based chart', v.source === 'rules' && v.config.type !== 'pie', v.fallbackReason ?? ''));
  } else if (d.kind === 'requested') {
    const v = chartOfType(result, d.type, 'as a pie chart');
    details.errors = v.errors;
    checks.push(check('chart', 'Refused with a reason', !v.valid && v.errors.length > 0, v.errors[0] ?? 'Accepted'));
  }
  return { latencyMs: Date.now() - started, checks, details };
}

export const chartsSuite = {
  id: 'charts',
  label: 'Chart configuration',
  usesAi: false,
  cases: () => CASES,
  run: async (item) => runChartCase(item.data),
};
