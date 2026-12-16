import { formatValue } from '../analysis/resultFacts.js';
import { buildChartData, validateChartConfig } from '../charts/chartConfig.js';

/**
 * Business signals (Step 8): the confirmed part of every insight.
 *
 * Each detector reads the evidence-query results and returns signals: something measured in the
 * data (a trend, an unusual change, a leader or laggard, a concentration, a recurring pattern),
 * with its supporting metrics as evidence items E1..En and a strength from fixed statistical rules.
 * Everything here is computed in code: the model never produces a number, it only explains and
 * recommends, citing these evidence ids.
 *
 * Pure functions (no database): see test/insights.test.js.
 */

export const STRENGTH_ORDER = { strong: 3, moderate: 2, weak: 1 };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const sum = (xs) => xs.reduce((s, x) => s + x, 0);
const pctChange = (current, base) => (base > 0 && Number.isFinite(current) ? round((current / base - 1) * 100) : null);
const share = (part, total) => (total > 0 ? round((part / total) * 100) : 0);
function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const mad = (xs) => { const m = median(xs); return median(xs.map((x) => Math.abs(x - m))); };

// ---- periods ------------------------------------------------------------------------------

/** 'YYYY-MM' + n months. */
export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const monthLabel = (month) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
const rangeLabel = (from, to) => (from === to ? monthLabel(from) : `${monthLabel(from)} – ${monthLabel(to)}`);
/** Short form for chart labels: "Sep–Nov 2026". */
const shortRange = (r) => (r.from === r.to ? monthLabel(r.from)
  : r.from.slice(0, 4) === r.to.slice(0, 4) ? `${MONTHS[Number(r.from.slice(5, 7)) - 1]}–${monthLabel(r.to)}` : r.label);

/**
 * The analysis window: the `months` months ending with `asOf` ('YYYY-MM'), the months just before,
 * the same months a year earlier, and the trailing 12 months (for patterns that need more data).
 * Comparisons with a period before `firstMonth` are left out (null).
 */
export function buildPeriods({ asOf, months = 3, firstMonth }) {
  const mk = (from, to) => (firstMonth && from < firstMonth ? null : { from, to, label: rangeLabel(from, to) });
  const curFrom = addMonths(asOf, -(months - 1));
  return {
    months,
    current: mk(curFrom, asOf),
    previous: mk(addMonths(curFrom, -months), addMonths(asOf, -months)),
    lastYear: mk(addMonths(curFrom, -12), addMonths(asOf, -12)),
    trailing12: { from: addMonths(asOf, -11), to: asOf, label: rangeLabel(addMonths(asOf, -11), asOf) },
  };
}

/** Month-start dates for SQL; a missing comparison period matches nothing. */
export function sqlPeriods(p) {
  const d = (x) => (x ? { from: `${x.from}-01`, to: `${x.to}-01` } : { from: '1900-01-01', to: '1900-01-01' });
  return { current: d(p.current), previous: d(p.previous), lastYear: d(p.lastYear) };
}

// ---- evidence -------------------------------------------------------------------------------

const UNIT_FORMAT = {
  change: (v) => (v === null ? 'n/a' : `${v > 0 ? '+' : ''}${formatValue(v, 'percent')}`),
  pp: (v) => `${v > 0 ? '+' : ''}${formatValue(round(v, 1), 'number')} pp`,
};

/** Collects evidence items with stable ids (E1, E2, ...) across all signals. */
export class EvidenceLog {
  constructor() {
    this.items = [];
  }

  /**
   * @param {string} label   what the number is, in business words
   * @param {number|null} value
   * @param {'usd'|'count'|'percent'|'change'|'pp'|'number'} unit  change = percent change, pp = percentage points
   * @param {string} source  how it was computed (shown to users)
   */
  add(label, value, unit, source) {
    if (value === null || value === undefined || !Number.isFinite(value)) return null;
    const id = `E${this.items.length + 1}`;
    const v = round(value);
    this.items.push({ id, label, value: v, unit, formatted: UNIT_FORMAT[unit]?.(v) ?? formatValue(v, unit), source });
    return id;
  }
}

// ---- charts ---------------------------------------------------------------------------------

const col = (name, category = 'number') => ({ name, category, type: category === 'number' ? 'numeric' : 'text' });

/** A validated chart for a signal, built with the same validator as query charts. */
function chart({ type, title, x, series, rows, orientation = 'vertical', xLabel = '', yLabel = '' }) {
  const result = { columns: [col(x, 'text'), ...series.map((s) => col(s.column))], rows, rowCount: rows.length };
  const v = validateChartConfig({ type, title, xColumn: x, xLabel, yLabel, series, orientation, stacked: false, reason: '' }, result);
  if (!v.valid) return null;
  return { display: 'chart', source: 'rules', config: v.config, data: buildChartData(v.config, result),
    validation: { valid: true, errors: [], warnings: v.warnings }, rowsCharted: rows.length, truncated: false };
}

function signal(fields) {
  return { evidenceIds: [], visualization: null, notes: [], facts: {}, ...fields, evidenceIds: (fields.evidenceIds ?? []).filter(Boolean) };
}

// ---- detectors --------------------------------------------------------------------------------

const byPeriod = (monthly, period) =>
  period ? monthly.filter((m) => m.month >= period.from && m.month <= period.to) : [];
const totals = (rows) => ({ revenue: sum(rows.map((r) => r.revenue)), orders: sum(rows.map((r) => r.orders)) });

/** Revenue trend: the period against last year and the period before, and the trailing 12 months. */
export function detectRevenueTrend({ monthly, periods, ev }) {
  const cur = totals(byPeriod(monthly, periods.current));
  const ly = totals(byPeriod(monthly, periods.lastYear));
  const prev = totals(byPeriod(monthly, periods.previous));
  const t12 = byPeriod(monthly, periods.trailing12);
  const prior12 = byPeriod(monthly, { from: addMonths(periods.trailing12.from, -12), to: addMonths(periods.trailing12.to, -12) });
  const yoy = pctChange(cur.revenue, ly.revenue);
  const pop = pctChange(cur.revenue, prev.revenue);
  const monthly12 = t12.map((m) => {
    const before = monthly.find((x) => x.month === addMonths(m.month, -12));
    return { month: m.month, revenue: m.revenue, yoy: before ? pctChange(m.revenue, before.revenue) : null };
  });
  const withYoy = monthly12.filter((m) => m.yoy !== null);
  const up = withYoy.filter((m) => m.yoy > 0).length;
  const t12Growth = prior12.length === 12 ? pctChange(totals(t12).revenue, totals(prior12).revenue) : null;
  const main = yoy ?? pop ?? 0;
  const consistent = withYoy.length >= 6 && (main > 0 ? up / withYoy.length >= 0.75 : up / withYoy.length <= 0.25);
  const strength = Math.abs(main) >= 10 && consistent ? 'strong' : Math.abs(main) >= 5 ? 'moderate' : 'weak';
  const p = periods;

  const ids = [
    ev.add(`Net revenue, ${p.current.label}`, cur.revenue, 'usd', 'sum of paid order totals'),
    p.lastYear && ev.add(`Net revenue, ${p.lastYear.label}`, ly.revenue, 'usd', 'same months one year earlier'),
    p.lastYear && ev.add('Revenue change vs same period last year', yoy, 'change', 'current vs same months last year'),
    p.previous && ev.add(`Net revenue, ${p.previous.label}`, prev.revenue, 'usd', 'the months just before'),
    p.previous && ev.add('Revenue change vs previous period', pop, 'change', 'current vs the months just before'),
    ev.add(`Paid orders, ${p.current.label}`, cur.orders, 'count', 'orders with a completed payment'),
    p.lastYear && ev.add('Order change vs same period last year', pctChange(cur.orders, ly.orders), 'change', 'paid orders, current vs last year'),
    ev.add(`Average order value, ${p.current.label}`, cur.orders ? cur.revenue / cur.orders : null, 'usd', 'revenue / paid orders'),
    p.lastYear && ev.add(`Average order value, ${p.lastYear.label}`, ly.orders ? ly.revenue / ly.orders : null, 'usd', 'revenue / paid orders'),
    t12Growth !== null && ev.add(`Revenue growth, ${p.trailing12.label} vs the 12 months before`, t12Growth, 'change', 'trailing 12 months'),
    withYoy.length && ev.add(`Months (of the last ${withYoy.length}) with revenue above the same month a year earlier`, up, 'count', 'month-by-month year-over-year'),
  ];

  // Seasonality context for the latest month: did the same month last year move the same way?
  const last = monthly.find((m) => m.month === p.current.to);
  const beforeLast = monthly.find((m) => m.month === addMonths(p.current.to, -1));
  const lastLy = monthly.find((m) => m.month === addMonths(p.current.to, -12));
  const beforeLastLy = monthly.find((m) => m.month === addMonths(p.current.to, -13));
  let seasonal = null;
  if (last && beforeLast) {
    const mom = pctChange(last.revenue, beforeLast.revenue);
    const momLy = lastLy && beforeLastLy ? pctChange(lastLy.revenue, beforeLastLy.revenue) : null;
    ids.push(ev.add(`${monthLabel(last.month)} revenue change vs ${monthLabel(beforeLast.month)}`, mom, 'change', 'month over month'));
    if (momLy !== null) {
      ids.push(ev.add(`${monthLabel(lastLy.month)} revenue change vs ${monthLabel(beforeLastLy.month)} (a year earlier)`, momLy, 'change', 'the same month-over-month step one year earlier'));
      seasonal = Math.sign(mom ?? 0) === Math.sign(momLy) && Math.abs(momLy) >= 10;
    }
  }

  const dir = main > 0 ? 'up' : main < 0 ? 'down' : 'flat';
  const chartRows = monthly.filter((m) => m.month > addMonths(p.current.to, -24) && m.month <= p.current.to).map((m) => [m.month, m.revenue]);
  return [signal({
    kind: 'revenue_trend', category: 'trend', subject: 'Total revenue', strength, direction: dir,
    title: `Revenue ${dir === 'up' ? 'grew' : dir === 'down' ? 'fell' : 'was flat'} ${formatValue(Math.abs(main), 'percent')} vs ${yoy !== null ? 'the same period last year' : 'the previous period'}`,
    facts: { seasonalLatestMonth: seasonal, consistentMonths: up, monthsCompared: withYoy.length },
    evidenceIds: ids,
    visualization: chart({ type: 'line', title: 'Net revenue by month', x: 'month', series: [{ column: 'net_revenue', label: 'Net revenue' }], rows: chartRows }),
  })];
}

/** Unusual months: year-over-year growth, average order value and refund rate far from their usual level (robust z-score). */
export function detectAnomalies({ monthly, periods, ev, checks }) {
  const window = byPeriod(monthly, periods.trailing12);
  const metrics = [
    { key: 'yoy', label: 'revenue growth vs same month last year', unit: 'change', minDiff: 15, diffUnit: 'pp',
      value: (m) => { const b = monthly.find((x) => x.month === addMonths(m.month, -12)); return b ? pctChange(m.revenue, b.revenue) : null; } },
    { key: 'aov', label: 'average order value', unit: 'usd', minDiffPct: 15, value: (m) => (m.orders ? m.revenue / m.orders : null) },
    { key: 'refund', label: 'refund rate', unit: 'percent', minDiff: 3, diffUnit: 'pp', value: (m) => (m.allOrders ? (m.refunds / m.allOrders) * 100 : null) },
  ];
  const found = [];
  for (const metric of metrics) {
    const points = window.map((m) => ({ month: m.month, v: metric.value(m), row: m })).filter((x) => x.v !== null);
    if (points.length < 8) { checks.push(`Unusual ${metric.label}: not enough months to test`); continue; }
    const values = points.map((x) => x.v);
    const med = median(values);
    const spread = mad(values) || 1e-9;
    let flagged = 0;
    for (const x of points) {
      const z = (0.6745 * (x.v - med)) / spread;
      const diff = x.v - med;
      const big = metric.minDiff ? Math.abs(diff) >= metric.minDiff : Math.abs(diff / med) * 100 >= metric.minDiffPct;
      if (Math.abs(z) < 2.5 || !big) continue;
      flagged += 1;
      found.push({ metric, x, z, med, diff, n: points.length });
    }
    checks.push(`Unusual ${metric.label} (robust z-score of 2.5 or more over ${points.length} months): ${flagged ? `${flagged} month(s) flagged` : 'none found'}`);
  }

  return found.sort((a, b) => Math.abs(b.z) - Math.abs(a.z)).slice(0, 4).map(({ metric, x, z, med, diff, n }) => {
    const ids = [
      ev.add(`${monthLabel(x.month)} ${metric.label}`, x.v, metric.unit, 'monthly value'),
      ev.add(`Typical ${metric.label} (median of ${n} months)`, med, metric.unit, `median, ${periods.trailing12.label}`),
      metric.diffUnit === 'pp'
        ? ev.add(`${monthLabel(x.month)} difference from the typical ${metric.label}`, diff, 'pp', 'value minus median')
        : ev.add(`${monthLabel(x.month)} difference from the typical ${metric.label}`, (diff / med) * 100, 'change', 'value vs median'),
      ev.add(`${monthLabel(x.month)} net revenue`, x.row.revenue, 'usd', 'paid order totals'),
      ev.add(`${monthLabel(x.month)} paid orders`, x.row.orders, 'count', 'orders with a completed payment'),
    ];
    if (metric.key === 'refund') ids.push(ev.add(`${monthLabel(x.month)} refunded orders`, x.row.refunds, 'count', 'orders with status refunded'));
    const rows = byPeriod(monthly, periods.trailing12).map((m) => [m.month, metric.value(m)]).filter((r) => r[1] !== null).map((r) => [r[0], round(r[1])]);
    const column = metric.key === 'aov' ? 'average_order_value' : metric.key === 'refund' ? 'refund_rate_pct' : 'yoy_growth_pct';
    return signal({
      kind: 'anomaly', category: 'anomaly', subject: `${monthLabel(x.month)} ${metric.label}`,
      strength: Math.abs(z) >= 3.5 ? 'strong' : 'moderate', direction: diff > 0 ? 'up' : 'down',
      title: `Unusual ${metric.label} in ${monthLabel(x.month)}: ${diff > 0 ? 'well above' : 'well below'} its usual level`,
      facts: { robustZ: round(z, 1) },
      evidenceIds: ids,
      visualization: chart({ type: 'line', title: `${metric.label[0].toUpperCase()}${metric.label.slice(1)} by month`, x: 'month', series: [{ column, label: metric.label }], rows }),
    });
  });
}

const pivot = (rows) => {
  const out = new Map();
  for (const r of rows) {
    if (!out.has(r.name)) out.set(r.name, { name: r.name, category: r.category });
    out.get(r.name)[r.period] = r;
  }
  return [...out.values()];
};
const val = (x, period, field = 'revenue') => x[period]?.[field] ?? 0;

/** Categories: declines and the fastest growers, against the same months last year. */
export function detectCategoryChanges({ categoryRows, periods, ev, checks }) {
  if (!periods.lastYear) { checks.push('Category changes: no data for the same period last year'); return []; }
  const cats = pivot(categoryRows);
  const totCur = sum(cats.map((c) => val(c, 'current')));
  const totLy = sum(cats.map((c) => val(c, 'lastYear')));
  const totalYoy = pctChange(totCur, totLy);
  const rows = cats.map((c) => ({
    ...c, cur: val(c, 'current'), ly: val(c, 'lastYear'), prev: val(c, 'previous'),
    yoy: pctChange(val(c, 'current'), val(c, 'lastYear')), pop: pctChange(val(c, 'current'), val(c, 'previous')),
    shareCur: share(val(c, 'current'), totCur), shareLy: share(val(c, 'lastYear'), totLy),
  }));
  const yoyChart = chart({
    type: 'bar', title: 'Category revenue change vs same period last year', x: 'category', orientation: 'horizontal',
    series: [{ column: 'yoy_change_pct', label: 'Change vs last year' }],
    rows: rows.filter((r) => r.yoy !== null).sort((a, b) => b.yoy - a.yoy).map((r) => [r.name, r.yoy]),
  });
  const out = [];

  const declines = rows.filter((r) => r.yoy !== null && r.yoy <= -10 && r.shareLy >= 1.5).sort((a, b) => a.yoy - b.yoy);
  checks.push(`Category revenue declines of 10% or more vs last year (categories with at least 1.5% of revenue): ${declines.length ? declines.map((d) => d.name).join(', ') : 'none'}`);
  for (const r of declines.slice(0, 3)) {
    const ids = [
      ev.add(`${r.name} revenue, ${periods.current.label}`, r.cur, 'usd', 'paid order lines'),
      ev.add(`${r.name} revenue, ${periods.lastYear.label}`, r.ly, 'usd', 'paid order lines'),
      ev.add(`${r.name} revenue change vs last year`, r.yoy, 'change', 'current vs same months last year'),
      periods.previous && ev.add(`${r.name} revenue change vs previous period`, r.pop, 'change', 'current vs the months just before'),
      ev.add(`${r.name} units sold, ${periods.current.label}`, val(r, 'current', 'units'), 'count', 'quantity on paid order lines'),
      ev.add(`${r.name} units sold, ${periods.lastYear.label}`, val(r, 'lastYear', 'units'), 'count', 'quantity on paid order lines'),
      ev.add(`${r.name} share of revenue, change vs last year`, r.shareCur - r.shareLy, 'pp', 'share of all category revenue'),
      ev.add('All product revenue change vs last year (all categories)', totalYoy, 'change', 'for comparison'),
    ];
    out.push(signal({
      kind: 'category_decline', category: 'risk', subject: r.name,
      strength: r.pop !== null && r.pop <= -10 ? 'strong' : 'moderate', direction: 'down',
      title: `${r.name} revenue fell ${formatValue(Math.abs(r.yoy), 'percent')} vs last year while all product revenue ${totalYoy >= 0 ? 'grew' : 'fell'} ${formatValue(Math.abs(totalYoy), 'percent')}`,
      facts: { alsoDownVsPrevious: r.pop !== null && r.pop < 0 },
      evidenceIds: ids,
      visualization: chart({
        type: 'bar', title: `${r.name} revenue by period`, x: 'comparison',
        series: [{ column: 'revenue', label: 'Revenue' }],
        rows: [[shortRange(periods.lastYear), r.ly], ...(periods.previous ? [[shortRange(periods.previous), r.prev]] : []), [shortRange(periods.current), r.cur]],
      }),
    }));
  }

  const growers = rows.filter((r) => r.yoy !== null && r.shareCur >= 5 && r.yoy >= (totalYoy ?? 0) + 15).sort((a, b) => b.yoy - a.yoy).slice(0, 3);
  if (growers.length) {
    const ids = growers.flatMap((r) => [
      ev.add(`${r.name} revenue change vs last year`, r.yoy, 'change', 'current vs same months last year'),
      ev.add(`${r.name} revenue, ${periods.current.label}`, r.cur, 'usd', 'paid order lines'),
      ev.add(`${r.name} share of revenue, change vs last year`, r.shareCur - r.shareLy, 'pp', 'share of all category revenue'),
    ]);
    ids.push(ev.add('All product revenue change vs last year (all categories)', totalYoy, 'change', 'for comparison'));
    out.push(signal({
      kind: 'category_growth', category: 'opportunity', subject: growers.map((g) => g.name).join(', '),
      strength: growers[0].yoy >= (totalYoy ?? 0) + 30 ? 'strong' : 'moderate', direction: 'up',
      title: `${growers.map((g) => g.name).join(', ')} grew much faster than the business overall`,
      evidenceIds: ids, visualization: yoyChart,
    }));
  } else if (declines.length && out[0]) {
    out[0].visualization = yoyChart ?? out[0].visualization;
  }
  return out;
}

/** Products: leaders, sharp decliners and "high volume, low revenue" items. */
export function detectProductPerformance({ productRows, catalog = [], periods, ev, checks }) {
  const listing = new Map(catalog.map((c) => [c.name, c]));
  /** Catalog facts as evidence and confirmed notes (current snapshot, not history). */
  const catalogFacts = (p, notes) => {
    const c = listing.get(p.name);
    if (!c) return [];
    notes.push(`${p.name} is ${c.isActive ? 'active' : 'inactive (not for sale)'} in the product catalog${c.stock === 0 ? ' and out of stock' : ''}.`);
    return [ev.add(`${p.name} list price`, c.price, 'usd', 'current catalog price'), ev.add(`${p.name} units in stock now`, c.stock, 'count', 'current catalog stock (a snapshot, not history)')];
  };
  const prods = pivot(productRows).map((p) => ({
    ...p, cur: val(p, 'current'), ly: val(p, 'lastYear'), units: val(p, 'current', 'units'), unitsLy: val(p, 'lastYear', 'units'),
    profit: val(p, 'current', 'profit'),
  }));
  const totCur = sum(prods.map((p) => p.cur));
  const totUnits = sum(prods.map((p) => p.units));
  const totLy = sum(prods.map((p) => p.ly));
  const byRevenue = prods.filter((p) => p.cur > 0).sort((a, b) => b.cur - a.cur);
  const byUnits = prods.filter((p) => p.units > 0).sort((a, b) => b.units - a.units || b.cur - a.cur);
  const out = [];
  if (!byRevenue.length) return out;

  // Leaders
  const top = byRevenue.slice(0, 5);
  const topShare = share(sum(top.map((p) => p.cur)), totCur);
  const leaderIds = top.slice(0, 3).flatMap((p) => [
    ev.add(`${p.name} revenue, ${periods.current.label}`, p.cur, 'usd', 'paid order lines'),
    ev.add(`${p.name} share of product revenue`, share(p.cur, totCur), 'percent', 'of all product revenue in the period'),
    periods.lastYear && p.ly > 0 && ev.add(`${p.name} revenue change vs last year`, pctChange(p.cur, p.ly), 'change', 'current vs same months last year'),
  ]);
  leaderIds.push(ev.add('Share of product revenue from the top 5 products', topShare, 'percent', `top 5 of ${byRevenue.length} products sold`));
  leaderIds.push(ev.add('Products with sales in the period', byRevenue.length, 'count', 'distinct products on paid order lines'));
  out.push(signal({
    kind: 'top_products', category: 'product', subject: top[0].name, strength: topShare >= 30 ? 'strong' : 'moderate', direction: 'up',
    title: `${top[0].name} leads product revenue; the top 5 products bring ${formatValue(topShare, 'percent')} of it`,
    evidenceIds: leaderIds,
    visualization: chart({ type: 'bar', title: 'Top products by revenue', x: 'product', orientation: 'horizontal',
      series: [{ column: 'revenue', label: 'Revenue' }], rows: byRevenue.slice(0, 10).map((p) => [p.name, p.cur]) }),
  }));

  // Sharp decliners among products that mattered last year
  if (periods.lastYear) {
    const losers = prods
      .filter((p) => p.ly >= totLy * 0.01 && p.unitsLy >= 5 && pctChange(p.cur, p.ly) <= -40)
      .sort((a, b) => (b.ly - b.cur) - (a.ly - a.cur)).slice(0, 4);
    checks.push(`Products whose revenue fell 40% or more vs last year (at least 1% of last year's revenue and 5 units): ${losers.length ? losers.map((l) => l.name).join(', ') : 'none'}`);
    if (losers.length) {
      const notes = [];
      const ids = losers.flatMap((p) => [
        ...catalogFacts(p, notes),
        ev.add(`${p.name} revenue, ${periods.current.label}`, p.cur, 'usd', 'paid order lines'),
        ev.add(`${p.name} revenue, ${periods.lastYear.label}`, p.ly, 'usd', 'paid order lines'),
        ev.add(`${p.name} revenue change vs last year`, pctChange(p.cur, p.ly), 'change', 'current vs same months last year'),
        ev.add(`${p.name} units sold, ${periods.current.label}`, p.units, 'count', 'paid order lines'),
        ev.add(`${p.name} units sold, ${periods.lastYear.label}`, p.unitsLy, 'count', 'paid order lines'),
      ]);
      out.push(signal({
        kind: 'low_products', category: 'product', subject: losers.map((l) => l.name).join(', '),
        strength: losers.some((l) => l.unitsLy >= 15) ? 'moderate' : 'weak', direction: 'down', notes,
        title: `${losers.length} product${losers.length > 1 ? 's' : ''} lost 40% or more of last year's revenue`,
        evidenceIds: ids,
        visualization: chart({ type: 'bar', title: 'Declining products: revenue this period vs last year', x: 'product', orientation: 'horizontal',
          series: [{ column: 'revenue_before', label: periods.lastYear.label }, { column: 'revenue_now', label: periods.current.label }],
          rows: losers.map((p) => [p.name, p.ly, p.cur]) }),
      }));
    }
  }

  // High volume, low revenue: a top-5 seller by units whose revenue share is far below its unit share
  const avgPerUnit = totUnits ? totCur / totUnits : 0;
  const volume = byUnits.slice(0, 5).map((p) => ({
    ...p, unitRank: byUnits.indexOf(p) + 1, revenueRank: byRevenue.indexOf(p) + 1,
    unitShare: share(p.units, totUnits), revenueShare: share(p.cur, totCur), perUnit: p.cur / p.units,
  })).filter((p) => p.revenueShare / p.unitShare < 0.6 && p.revenueRank >= p.unitRank + 4);
  checks.push(`Top-5 sellers by units whose revenue share is under 60% of their unit share: ${volume.length ? volume.map((v) => v.name).join(', ') : 'none'}`);
  if (volume.length) {
    const notes = [];
    const ids = volume.slice(0, 3).flatMap((p) => [
      ...catalogFacts(p, notes),
      ev.add(`${p.name} units sold, ${periods.current.label}`, p.units, 'count', 'paid order lines'),
      ev.add(`${p.name} rank by units sold`, p.unitRank, 'count', `of ${byUnits.length} products`),
      ev.add(`${p.name} revenue, ${periods.current.label}`, p.cur, 'usd', 'paid order lines'),
      ev.add(`${p.name} rank by revenue`, p.revenueRank, 'count', `of ${byRevenue.length} products`),
      ev.add(`${p.name} share of units sold`, p.unitShare, 'percent', 'of all units in the period'),
      ev.add(`${p.name} share of product revenue`, p.revenueShare, 'percent', 'of all product revenue in the period'),
      ev.add(`${p.name} revenue per unit`, p.perUnit, 'usd', 'revenue / units'),
      ev.add(`${p.name} gross margin`, p.cur ? (p.profit / p.cur) * 100 : null, 'percent', 'gross profit / revenue'),
    ]);
    ids.push(ev.add('Average revenue per unit, all products', avgPerUnit, 'usd', 'total product revenue / total units'));
    out.push(signal({
      kind: 'volume_low_revenue', category: 'product', subject: volume.map((v) => v.name).join(', '), strength: 'strong', direction: 'flat', notes,
      title: `${volume[0].name} is a top seller by units (#${volume[0].unitRank}) but ranks #${volume[0].revenueRank} by revenue`,
      evidenceIds: ids,
      visualization: chart({ type: 'bar', title: 'Best sellers by units: share of units vs share of revenue', x: 'product', orientation: 'horizontal',
        series: [{ column: 'unit_share_pct', label: 'Share of units' }, { column: 'revenue_share_pct', label: 'Share of revenue' }],
        rows: byUnits.slice(0, 8).map((p) => [p.name, share(p.units, totUnits), share(p.cur, totCur)]) }),
    }));
  }
  return out;
}

/** Customers: revenue concentration and repeat purchasing over the trailing 12 months. */
export function detectCustomerPatterns({ customerRows, periods, ev, checks }) {
  const n = customerRows.length;
  if (n < 20) { checks.push('Customer patterns: fewer than 20 paying customers'); return []; }
  const total = sum(customerRows.map((c) => c.revenue));
  const topCount = Math.ceil(n * 0.1);
  const top10 = share(sum(customerRows.slice(0, topCount).map((c) => c.revenue)), total);
  const top20 = share(sum(customerRows.slice(0, Math.ceil(n * 0.2)).map((c) => c.revenue)), total);
  const bottom50 = share(sum(customerRows.slice(Math.floor(n / 2)).map((c) => c.revenue)), total);
  const repeat = customerRows.filter((c) => c.orders >= 2);
  const repeatShare = share(repeat.length, n);
  const repeatRevenue = share(sum(repeat.map((c) => c.revenue)), total);
  const ordersPer = sum(customerRows.map((c) => c.orders)) / n;
  const label = periods.trailing12.label;
  const deciles = Array.from({ length: 10 }, (_, d) => {
    const slice = customerRows.slice(Math.floor((d * n) / 10), Math.floor(((d + 1) * n) / 10));
    return [d === 0 ? 'Top 10%' : `${d * 10}–${(d + 1) * 10}%`, share(sum(slice.map((c) => c.revenue)), total)];
  });
  checks.push(`Customer concentration over ${label}: top 10% of customers bring ${formatValue(top10, 'percent')} of revenue`);

  const out = [];
  if (top10 >= 25) {
    out.push(signal({
      kind: 'customer_concentration', category: 'customer', subject: 'Top customers', strength: top10 >= 40 ? 'strong' : 'moderate', direction: 'flat',
      title: `The top 10% of customers (${topCount}) bring ${formatValue(top10, 'percent')} of revenue`,
      evidenceIds: [
        ev.add(`Paying customers, ${label}`, n, 'count', 'customers with a completed payment'),
        ev.add(`Customers in the top 10% by revenue, ${label}`, topCount, 'count', 'ranked by paid revenue'),
        ev.add(`Revenue share of the top 10% of customers, ${label}`, top10, 'percent', 'of paid revenue'),
        ev.add(`Revenue share of the top 20% of customers, ${label}`, top20, 'percent', 'of paid revenue'),
        ev.add(`Revenue share of the bottom 50% of customers, ${label}`, bottom50, 'percent', 'of paid revenue'),
        ev.add(`Net revenue, ${label}`, total, 'usd', 'paid order totals'),
      ],
      visualization: chart({ type: 'bar', title: 'Share of revenue by customer group (ranked by revenue)', x: 'customer_group',
        series: [{ column: 'revenue_share_pct', label: 'Share of revenue' }], rows: deciles }),
    }));
  }
  out.push(signal({
    kind: 'repeat_customers', category: 'customer', subject: 'Repeat customers', strength: n >= 100 ? 'strong' : 'moderate', direction: 'flat',
    title: `${formatValue(repeatShare, 'percent')} of paying customers ordered more than once; they bring ${formatValue(repeatRevenue, 'percent')} of revenue`,
    evidenceIds: [
      ev.add(`Paying customers with 2 or more orders, ${label}`, repeat.length, 'count', 'customers with at least two paid orders'),
      ev.add('Share of paying customers who ordered more than once', repeatShare, 'percent', `${label}`),
      ev.add('Share of revenue from repeat customers', repeatRevenue, 'percent', `${label}`),
      ev.add('Average paid orders per customer', ordersPer, 'number', `${label}`),
      ev.add('Average revenue per paying customer', total / n, 'usd', `${label}`),
    ],
  }));
  return out;
}

/** Day of week: is revenue consistently higher (or lower) on certain days? */
export function detectWeekdayPattern({ dailyRows, periods, ev, checks }) {
  if (dailyRows.length < 120) { checks.push('Day-of-week pattern: not enough days'); return []; }
  const overall = sum(dailyRows.map((d) => d.revenue)) / dailyRows.length;
  const stats = DAYS.map((name, i) => {
    const days = dailyRows.filter((d) => d.dow === i + 1);
    const mean = sum(days.map((d) => d.revenue)) / days.length;
    const sd = Math.sqrt(sum(days.map((d) => (d.revenue - mean) ** 2)) / Math.max(1, days.length - 1));
    const t = sd ? (mean - overall) / (sd / Math.sqrt(days.length)) : 0;
    // Consistency: in how many months is this day's average above (below) that month's daily average?
    const months = [...new Set(dailyRows.map((d) => d.day.slice(0, 7)))];
    let above = 0;
    for (const m of months) {
      const all = dailyRows.filter((d) => d.day.startsWith(m));
      const own = all.filter((d) => d.dow === i + 1);
      if (own.length && sum(own.map((d) => d.revenue)) / own.length > sum(all.map((d) => d.revenue)) / all.length) above += 1;
    }
    return { name, mean, t, above, months: months.length, orders: sum(days.map((d) => d.orders)) / days.length };
  });
  const best = [...stats].sort((a, b) => b.mean - a.mean)[0];
  const worst = [...stats].sort((a, b) => a.mean - b.mean)[0];
  const strengthOf = (s, high) => {
    const consistent = high ? s.above / s.months : (s.months - s.above) / s.months;
    const t = high ? s.t : -s.t;
    return t >= 2.5 && consistent >= 0.75 ? 'strong' : t >= 2 && consistent >= 0.6 ? 'moderate' : null;
  };
  const bestStrength = strengthOf(best, true);
  const worstStrength = strengthOf(worst, false);
  checks.push(`Day-of-week pattern over ${periods.trailing12.label}: highest ${best.name} (above the month's daily average in ${best.above} of ${best.months} months), lowest ${worst.name}; ${bestStrength || worstStrength ? 'a consistent pattern was found' : 'not consistent enough to report'}`);
  if (!bestStrength && !worstStrength) return [];
  const ids = [
    ev.add(`Average daily revenue on ${best.name}s`, best.mean, 'usd', `${periods.trailing12.label}, days without orders included`),
    ev.add('Average daily revenue, all days', overall, 'usd', periods.trailing12.label),
    ev.add(`${best.name} revenue vs the average day`, pctChange(best.mean, overall), 'change', 'average day of that weekday vs all days'),
    ev.add(`Months in which ${best.name}s were above the month's daily average`, best.above, 'count', `of ${best.months} months`),
    ev.add(`Average paid orders on ${best.name}s`, best.orders, 'number', 'per day'),
    ev.add(`Average daily revenue on ${worst.name}s`, worst.mean, 'usd', periods.trailing12.label),
    ev.add(`${worst.name} revenue vs the average day`, pctChange(worst.mean, overall), 'change', 'average day of that weekday vs all days'),
    ev.add(`Months in which ${worst.name}s were below the month's daily average`, worst.months - worst.above, 'count', `of ${worst.months} months`),
  ];
  return [signal({
    kind: 'weekday_pattern', category: 'pattern', subject: `${best.name} / ${worst.name}`,
    strength: bestStrength === 'strong' || worstStrength === 'strong' ? 'strong' : 'moderate', direction: 'flat',
    title: bestStrength
      ? `Sales are consistently higher on ${best.name}s (${UNIT_FORMAT.change(pctChange(best.mean, overall))} vs the average day)`
      : `Sales are consistently lower on ${worst.name}s (${UNIT_FORMAT.change(pctChange(worst.mean, overall))} vs the average day)`,
    facts: { bestDayConsistent: Boolean(bestStrength), worstDayConsistent: Boolean(worstStrength) },
    evidenceIds: ids,
    visualization: chart({ type: 'bar', title: 'Average daily revenue by day of week', x: 'dow', xLabel: 'Day of week',
      series: [{ column: 'average_revenue', label: 'Average daily revenue' }], rows: stats.map((s) => [s.name.slice(0, 3), round(s.mean)]) }),
  })];
}

const DIMENSION_LABEL = { channel: 'sales channel', segment: 'customer segment', region: 'region' };
const pretty = (s) => s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** Channels, segments and regions growing much faster or slower than the business. */
export function detectDimensionShifts({ dimensionRows, periods, ev, checks }) {
  if (!periods.lastYear) return [];
  const out = [];
  for (const dim of ['channel', 'segment', 'region']) {
    const members = pivot(dimensionRows.filter((r) => r.dimension === dim));
    const totCur = sum(members.map((m) => val(m, 'current')));
    const totLy = sum(members.map((m) => val(m, 'lastYear')));
    const totalYoy = pctChange(totCur, totLy);
    if (totalYoy === null) continue;
    const rows = members.map((m) => ({
      name: pretty(m.name), cur: val(m, 'current'), ly: val(m, 'lastYear'), yoy: pctChange(val(m, 'current'), val(m, 'lastYear')),
      shareCur: share(val(m, 'current'), totCur), shareLy: share(val(m, 'lastYear'), totLy),
    })).filter((r) => r.yoy !== null);
    const lagging = rows.filter((r) => r.shareLy >= 5 && r.yoy <= totalYoy - 20).sort((a, b) => a.yoy - b.yoy);
    const leading = rows.filter((r) => r.shareCur - r.shareLy >= 3 && r.yoy >= totalYoy + 5).sort((a, b) => b.yoy - a.yoy);
    checks.push(`${pretty(DIMENSION_LABEL[dim])}s vs the business (${UNIT_FORMAT.change(totalYoy)}): lagging by 20 pp or more: ${lagging.map((r) => r.name).join(', ') || 'none'}; gaining 3 pp of share or more: ${leading.map((r) => r.name).join(', ') || 'none'}`);
    const vis = chart({ type: 'bar', title: `Revenue change vs last year by ${DIMENSION_LABEL[dim]}`, x: dim === 'region' ? 'region' : 'name',
      series: [{ column: 'yoy_change_pct', label: 'Change vs last year' }], rows: rows.sort((a, b) => b.yoy - a.yoy).map((r) => [r.name, r.yoy]) });
    for (const [r, kind] of [...lagging.slice(0, 1).map((r) => [r, 'lagging']), ...leading.slice(0, 1).map((r) => [r, 'leading'])]) {
      out.push(signal({
        kind: kind === 'lagging' ? 'segment_lagging' : 'segment_growth', category: kind === 'lagging' ? 'risk' : 'opportunity',
        subject: `${r.name} (${DIMENSION_LABEL[dim]})`,
        strength: kind === 'lagging' ? (r.yoy < 0 ? 'strong' : 'moderate') : (r.shareCur - r.shareLy >= 5 ? 'strong' : 'moderate'),
        direction: kind === 'lagging' ? 'down' : 'up',
        title: kind === 'lagging'
          ? `${r.name} ${DIMENSION_LABEL[dim]} revenue ${r.yoy < 0 ? 'fell' : 'grew only'} ${formatValue(Math.abs(r.yoy), 'percent')} vs last year while the business ${totalYoy >= 0 ? 'grew' : 'fell'} ${formatValue(Math.abs(totalYoy), 'percent')}`
          : `${r.name} ${DIMENSION_LABEL[dim]} gained ${UNIT_FORMAT.pp(r.shareCur - r.shareLy)} of revenue share`,
        evidenceIds: [
          ev.add(`${r.name} revenue, ${periods.current.label}`, r.cur, 'usd', `paid orders, by ${DIMENSION_LABEL[dim]}`),
          ev.add(`${r.name} revenue, ${periods.lastYear.label}`, r.ly, 'usd', `paid orders, by ${DIMENSION_LABEL[dim]}`),
          ev.add(`${r.name} revenue change vs last year`, r.yoy, 'change', 'current vs same months last year'),
          ev.add(`Total revenue change vs last year (all ${DIMENSION_LABEL[dim]}s)`, totalYoy, 'change', 'for comparison'),
          ev.add(`${r.name} share of revenue, ${periods.current.label}`, r.shareCur, 'percent', `of paid revenue`),
          ev.add(`${r.name} share of revenue, ${periods.lastYear.label}`, r.shareLy, 'percent', `of paid revenue`),
        ],
        visualization: vis,
      }));
    }
  }
  return out;
}

/**
 * Runs every detector. Returns the signals (strongest first, ids S1..Sn), the evidence items and the
 * list of checks that were run (including those that found nothing).
 */
export function detectSignals(data) {
  const ev = new EvidenceLog();
  const checks = [];
  const ctx = { ...data, ev, checks };
  const groups = [
    detectRevenueTrend(ctx),
    detectAnomalies(ctx),
    detectCategoryChanges(ctx),
    detectProductPerformance(ctx),
    detectCustomerPatterns(ctx),
    detectWeekdayPattern(ctx),
    detectDimensionShifts(ctx),
  ];
  const signals = groups.flat().map((s, i) => ({ ...s, order: i }))
    .sort((a, b) => (a.kind === 'revenue_trend' ? -1 : b.kind === 'revenue_trend' ? 1 : STRENGTH_ORDER[b.strength] - STRENGTH_ORDER[a.strength] || a.order - b.order))
    .map(({ order, ...s }, i) => ({ id: `S${i + 1}`, ...s }));
  return { signals, evidence: ev.items, checks };
}
