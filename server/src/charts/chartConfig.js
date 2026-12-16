import { z } from 'zod';
import { unitFor } from '../analysis/resultFacts.js';

/**
 * Chart configurations (Step 7).
 *
 * - ChartSchema: what a model returns when it recommends a chart
 * - validateChartConfig(): checks a recommendation against the ACTUAL result (columns exist, types fit
 *   the chart, units match, sizes are sensible) and returns a normalized config, or the reasons it fails
 * - recommendChart(): rule-based recommendation, used when no model is asked or its choice is invalid
 * - buildChartData(): the plotted points, built from the real rows on the server
 *
 * Pure functions: easy to test.
 */

export const CHART_TYPES = ['bar', 'line', 'area', 'pie', 'table'];

export const ChartSchema = z.object({
  type: z.enum(CHART_TYPES).describe('bar, line, area, pie - or table when a chart would not help'),
  title: z.string().describe('Short chart title in business language, e.g. "Net revenue by month, 2026"'),
  xColumn: z.string().describe('Exact result column for the x axis (time or category; pie: the slice names). Empty for table.'),
  xLabel: z.string().describe('Axis title for x, e.g. "Month". Empty for pie/table.'),
  yLabel: z.string().describe('Axis title for the values, e.g. "Net revenue (USD)". Empty for pie/table.'),
  series: z
    .array(z.object({ column: z.string().describe('Exact numeric result column'), label: z.string().describe('Legend name') }))
    .describe('Values to plot: 1-4 numeric columns of the SAME unit; pie: exactly 1. Empty for table.'),
  orientation: z.enum(['vertical', 'horizontal']).describe('Bar charts: horizontal for long names or more than 6 bars'),
  stacked: z.boolean().describe('Stack the series (bar/area only, parts that add up)'),
  reason: z.string().describe('One sentence: why this chart (or table) suits the question and the data'),
});

const TIME_NAME = /(month|year|date|day|week|quarter|period|time)/i;
const ID_NAME = /(^id$|_id$)/i;
/** Values that can't be parts of a whole (pie / stacking). */
const NOT_ADDITIVE = /(avg|average|mean|median|rate|pct|percent|share|ratio|margin|price|aov|growth|rank)/i;

export const LIMITS = { maxSeries: 4, maxBars: 30, maxPieSlices: 8, maxPieRows: 12, maxPoints: 500 };

const isTimeColumn = (c) => c.category === 'datetime' || TIME_NAME.test(c.name);
const xKind = (c) => (isTimeColumn(c) ? 'time' : 'category');

/** Normalized x value for plotting: dates as YYYY-MM-DD, everything else as text. */
function xValue(v) {
  if (v === null || v === undefined) return '(none)';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return v.slice(0, 10);
  return String(v);
}

/**
 * @param {unknown} raw  a ChartSchema-shaped object (from a model or the rules)
 * @param {{ columns: { name: string, type: string, category: string }[], rows: unknown[][] }} result
 * @returns {{ valid: boolean, errors: string[], warnings: string[], config: object | null }}
 */
export function validateChartConfig(raw, result) {
  const errors = [];
  const warnings = [];
  const parsed = ChartSchema.safeParse(raw);
  if (!parsed.success) return { valid: false, errors: ['The chart configuration is malformed'], warnings, config: null };
  const c = parsed.data;
  const title = c.title.trim() || 'Result';
  const reason = c.reason.trim();

  if (c.type === 'table') {
    return { valid: true, errors, warnings, config: { type: 'table', title, reason, xAxis: null, yAxis: null, series: [], orientation: 'vertical', stacked: false } };
  }

  const columns = new Map(result.columns.map((col, i) => [col.name, { ...col, i }]));
  const rows = result.rows;
  const x = columns.get(c.xColumn);

  if (rows.length < 2) errors.push(`A ${c.type} chart needs at least 2 rows (the result has ${rows.length})`);
  if (!x) errors.push(`x column "${c.xColumn}" is not in the result`);
  else {
    if (ID_NAME.test(x.name) && c.type !== 'bar') errors.push(`"${x.name}" is an identifier, not an axis`);
    if ((c.type === 'line' || c.type === 'area') && !isTimeColumn(x)) {
      errors.push(`A ${c.type} chart needs a time column on the x axis ("${x.name}" is not one); use a bar chart`);
    }
    if (c.type === 'pie' && isTimeColumn(x)) errors.push('A pie chart needs categories, not time periods');
  }

  // Series: numeric, distinct, not the x column, one unit (never a second y axis).
  let series = [];
  const seen = new Set();
  for (const s of c.series) {
    const col = columns.get(s.column);
    if (!col) errors.push(`series column "${s.column}" is not in the result`);
    else if (col.category !== 'number') errors.push(`series column "${s.column}" is not numeric`);
    else if (col.name === x?.name) errors.push(`"${s.column}" is used for both axes`);
    else if (ID_NAME.test(col.name)) errors.push(`"${s.column}" is an identifier, not a measure`);
    else if (!seen.has(col.name)) {
      seen.add(col.name);
      series.push({ column: col.name, label: s.label.trim() || col.name, unit: unitFor(col.name), i: col.i });
    }
  }
  if (series.length === 0 && errors.length === 0) errors.push('No numeric series to plot');
  if (series.length > 0) {
    const unit = series[0].unit;
    const dropped = series.filter((s) => s.unit !== unit);
    if (dropped.length) {
      warnings.push(`Dropped ${dropped.map((s) => s.label).join(', ')}: a different unit than ${series[0].label} would need a second axis`);
      series = series.filter((s) => s.unit === unit);
    }
  }
  if (series.length > LIMITS.maxSeries) {
    warnings.push(`Only the first ${LIMITS.maxSeries} series are shown`);
    series = series.slice(0, LIMITS.maxSeries);
  }

  if (c.type === 'pie') {
    if (series.length !== 1) errors.push('A pie chart shows exactly one measure');
    const s = series[0];
    if (s) {
      if (NOT_ADDITIVE.test(s.column)) errors.push(`"${s.column}" can't be split into parts of a whole; use a bar chart`);
      const values = rows.map((r) => r[s.i]);
      if (values.some((v) => typeof v === 'number' && v < 0)) errors.push('A pie chart cannot show negative values');
      if (!values.some((v) => typeof v === 'number' && v > 0)) errors.push('A pie chart needs positive values');
    }
    if (rows.length > LIMITS.maxPieRows) errors.push(`Too many slices (${rows.length}) for a pie chart; use a bar chart`);
    else if (rows.length > LIMITS.maxPieSlices) warnings.push(`Smallest slices are combined into "Other" (${rows.length} categories)`);
  }
  if (c.type === 'bar' && rows.length > LIMITS.maxBars) errors.push(`Too many bars (${rows.length}); a table is clearer`);
  if ((c.type === 'line' || c.type === 'area') && rows.length > LIMITS.maxPoints) errors.push(`Too many points (${rows.length})`);

  const stacked = c.stacked && (c.type === 'bar' || c.type === 'area') && series.length > 1 && series.every((s) => !NOT_ADDITIVE.test(s.column));
  if (c.stacked && !stacked) warnings.push('Stacking was turned off: it needs 2 or more series that add up');

  if (errors.length) return { valid: false, errors, warnings, config: null };

  const orientation = c.type === 'bar'
    ? (c.orientation === 'horizontal' || rows.length > 8 ? 'horizontal' : 'vertical')
    : 'vertical';

  return {
    valid: true,
    errors,
    warnings,
    config: {
      type: c.type,
      title,
      reason,
      xAxis: { column: x.name, label: c.xLabel.trim(), kind: xKind(x) },
      yAxis: { label: c.yLabel.trim(), unit: series[0].unit },
      series: series.map((s, k) => ({ key: `s${k + 1}`, column: s.column, label: s.label, unit: s.unit })),
      orientation,
      stacked,
    },
  };
}

/**
 * Chart points from the real rows: [{ x, s1, s2, ... }]. Time axes are sorted oldest first;
 * pie charts keep the largest slices and fold the rest into "Other".
 */
export function buildChartData(config, result) {
  if (!config || config.type === 'table') return [];
  const idx = new Map(result.columns.map((c, i) => [c.name, i]));
  const xi = idx.get(config.xAxis.column);
  let data = result.rows.map((row) => {
    const point = { x: xValue(row[xi]) };
    for (const s of config.series) {
      const v = row[idx.get(s.column)];
      point[s.key] = typeof v === 'number' ? v : null;
    }
    return point;
  });

  if (config.xAxis.kind === 'time') {
    data.sort((a, b) => (a.x < b.x ? -1 : a.x > b.x ? 1 : 0));
    // Monthly dates (all on the 1st) read better as YYYY-MM.
    if (data.every((p) => /^\d{4}-\d{2}-01$/.test(p.x))) data = data.map((p) => ({ ...p, x: p.x.slice(0, 7) }));
  }

  if (config.type === 'pie') {
    data = data.filter((p) => (p.s1 ?? 0) > 0).sort((a, b) => b.s1 - a.s1);
    if (data.length > LIMITS.maxPieSlices) {
      const keep = data.slice(0, LIMITS.maxPieSlices - 1);
      const rest = data.slice(LIMITS.maxPieSlices - 1);
      const other = Math.round(rest.reduce((sum, p) => sum + p.s1, 0) * 100) / 100;
      data = [...keep, { x: `Other (${rest.length})`, s1: other }];
    }
  }
  return data;
}

/**
 * Rule-based recommendation (no model): the same choices the examples describe -
 * time -> line (area for "trend"), categories -> bar (pie for small part-to-whole breakdowns),
 * anything else -> table.
 * @returns {z.infer<typeof ChartSchema>}
 */
export function recommendChart(result, question = '') {
  const q = question.toLowerCase();
  const table = (reason) => ({ type: 'table', title: 'Result', xColumn: '', xLabel: '', yLabel: '', series: [], orientation: 'vertical', stacked: false, reason });
  const { columns, rows } = result;
  if (rows.length < 2) return table(rows.length === 1 ? 'A single row reads best as figures, not a chart.' : 'There is no data to chart.');

  const numeric = columns.filter((c) => c.category === 'number' && !ID_NAME.test(c.name));
  let x = columns.find((c) => c.category !== 'number' && !ID_NAME.test(c.name)) ??
    columns.find((c) => c.category !== 'number') ??
    numeric.find((c) => TIME_NAME.test(c.name));
  const measures = numeric.filter((c) => c.name !== x?.name);
  if (!x || measures.length === 0) return table('The result has no category or time column with numbers to plot.');

  // The measure the question is about, then others in the same unit.
  const wanted = [
    [/revenue|sales|spend|amount|income/, /revenue|sales|spend|amount|total|net/],
    [/order/, /order/],
    [/unit|quantit|sold/, /unit|quantit/],
    [/customer/, /customer/],
  ].find(([qre]) => qre.test(q));
  const primary = (wanted && measures.find((c) => wanted[1].test(c.name))) ?? measures[0];
  const unit = unitFor(primary.name);
  const sameUnit = measures.filter((c) => c !== primary && unitFor(c.name) === unit);
  const time = isTimeColumn(x);

  const label = (name) => name.replace(/_(name|title)$/i, '').replace(/_/g, ' ').replace(/^\w/, (ch) => ch.toUpperCase());
  // "category_revenue by category_name" reads "Revenue by category", not "Category revenue by category".
  const xWord = label(x.name).toLowerCase();
  const measure = label(primary.name).toLowerCase().startsWith(`${xWord} `) ? label(primary.name.slice(xWord.length + 1)) : label(primary.name);
  const base = {
    title: `${measure} by ${xWord}`,
    xColumn: x.name,
    xLabel: label(x.name),
    yLabel: label(primary.name),
    orientation: 'vertical',
    stacked: false,
  };

  if (time) {
    const trend = /trend|over time|growth|evolution|history/.test(q);
    const series = [primary, ...(trend ? [] : sameUnit.slice(0, 2))];
    return { ...base, type: trend ? 'area' : 'line', series: series.map((c) => ({ column: c.name, label: label(c.name) })),
      reason: trend ? 'A trend over time: an area chart shows the shape and volume.' : 'Values over time: a line chart shows the change from period to period.' };
  }

  if (rows.length > LIMITS.maxBars) return table(`${rows.length} categories are too many to chart; the table lists them all.`);

  const partToWhole = /share|breakdown|split|distribution|proportion|mix|contribut|\bby (?:\w+ )?(?:categor|segment|channel|region|payment|method|status|source|type)/.test(q);
  const values = rows.map((r) => r[columns.indexOf(primary)]);
  if (partToWhole && rows.length <= LIMITS.maxPieRows && !NOT_ADDITIVE.test(primary.name) && values.every((v) => typeof v === 'number' && v >= 0)) {
    return { ...base, type: 'pie', series: [{ column: primary.name, label: label(primary.name) }], xLabel: '', yLabel: '',
      reason: 'Parts of a whole: a pie chart shows each category\'s share.' };
  }

  const longNames = rows.some((r) => String(r[columns.indexOf(x)] ?? '').length > 12);
  return { ...base, type: 'bar', series: [{ column: primary.name, label: label(primary.name) }],
    orientation: longNames || rows.length > 6 ? 'horizontal' : 'vertical',
    reason: 'Comparing categories: a bar chart ranks them on one baseline.' };
}

/**
 * The visualization for a result: the model's recommendation if it validates, otherwise the rules.
 * @returns {{ display: 'chart'|'table', source: 'ai'|'rules', config: object, data: object[],
 *             validation: { valid: boolean, errors: string[], warnings: string[] }, fallbackReason?: string }}
 */
export function resolveVisualization({ aiChart, result, question }) {
  if (aiChart) {
    const ai = validateChartConfig(aiChart, result);
    if (ai.valid) {
      return { display: ai.config.type === 'table' ? 'table' : 'chart', source: 'ai', config: ai.config,
        data: buildChartData(ai.config, result), validation: { valid: true, errors: [], warnings: ai.warnings } };
    }
    const rules = validateChartConfig(recommendChart(result, question), result);
    const config = rules.valid ? rules.config : validateChartConfig(recommendChart({ columns: [], rows: [] }), result).config;
    return { display: config.type === 'table' ? 'table' : 'chart', source: 'rules', config, data: buildChartData(config, result),
      validation: { valid: false, errors: ai.errors, warnings: [...ai.warnings, ...rules.warnings] },
      fallbackReason: `The AI's chart did not fit the data (${ai.errors[0]}), so a rule-based choice is shown.` };
  }
  const rules = validateChartConfig(recommendChart(result, question), result);
  const config = rules.valid ? rules.config : validateChartConfig(recommendChart({ columns: [], rows: [] }), result).config;
  return { display: config.type === 'table' ? 'table' : 'chart', source: 'rules', config, data: buildChartData(config, result),
    validation: { valid: true, errors: [], warnings: rules.warnings } };
}

/**
 * A chart of a type the user asked for (Step 9: "show that as a pie chart"), built from the
 * rule-based choice with the type changed, then validated like any other configuration.
 * @returns {{ valid: boolean, errors: string[], visualization: object | null }}
 */
export function chartOfType(result, type, question = '') {
  if (type === 'table') {
    const config = validateChartConfig({ type: 'table', title: 'Result', xColumn: '', xLabel: '', yLabel: '', series: [], orientation: 'vertical', stacked: false, reason: 'Shown as a table, as requested.' }, result).config;
    return { valid: true, errors: [], visualization: { display: 'table', source: 'rules', config, data: [], validation: { valid: true, errors: [], warnings: [] } } };
  }
  const base = recommendChart(result, question);
  if (base.type === 'table') return { valid: false, errors: [base.reason], visualization: null };
  const raw = {
    ...base,
    type,
    series: type === 'pie' ? base.series.slice(0, 1) : base.series,
    xLabel: type === 'pie' ? '' : base.xLabel,
    yLabel: type === 'pie' ? '' : base.yLabel,
    orientation: type === 'bar' ? base.orientation : 'vertical',
    reason: `Shown as a ${type} chart, as requested.`,
  };
  const v = validateChartConfig(raw, result);
  if (!v.valid) return { valid: false, errors: v.errors, visualization: null };
  return { valid: true, errors: [], visualization: { display: 'chart', source: 'rules', config: v.config, data: buildChartData(v.config, result), validation: { valid: true, errors: [], warnings: v.warnings } } };
}
