import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  EvidenceLog, addMonths, buildPeriods, detectAnomalies, detectCategoryChanges, detectCustomerPatterns,
  detectProductPerformance, detectRevenueTrend, detectSignals, detectWeekdayPattern,
} from '../src/insights/signals.js';

const periods = buildPeriods({ asOf: '2026-11', months: 3, firstMonth: '2024-01' });
const ctx = (extra) => ({ periods, ev: new EvidenceLog(), checks: [], ...extra });

/** 35 months of revenue growing ~2% a month, with an optional override per month. */
function monthlySeries(override = {}) {
  const out = [];
  for (let i = 0; i < 35; i++) {
    const month = addMonths('2024-01', i);
    const revenue = override[month] ?? 10000 * 1.02 ** i;
    out.push({ month, revenue, orders: Math.round(revenue / 100), customers: 50, aov: 100, allOrders: Math.round(revenue / 100), refunds: 3 });
  }
  return out;
}

describe('periods', () => {
  test('current, previous, same months last year, trailing 12', () => {
    assert.deepEqual([periods.current.from, periods.current.to], ['2026-09', '2026-11']);
    assert.deepEqual([periods.previous.from, periods.previous.to], ['2026-06', '2026-08']);
    assert.deepEqual([periods.lastYear.from, periods.lastYear.to], ['2025-09', '2025-11']);
    assert.deepEqual([periods.trailing12.from, periods.trailing12.to], ['2025-12', '2026-11']);
    assert.equal(periods.current.label, 'Sep 2026 – Nov 2026');
  });
  test('no comparison before the data starts', () => assert.equal(buildPeriods({ asOf: '2026-03', firstMonth: '2026-01' }).lastYear, null));
});

describe('detectors', () => {
  test('steady growth is a strong upward trend with evidence', () => {
    const c = ctx({ monthly: monthlySeries() });
    const [s] = detectRevenueTrend(c);
    assert.equal(s.direction, 'up');
    assert.equal(s.strength, 'strong');
    const yoy = c.ev.items.find((e) => e.label === 'Revenue change vs same period last year');
    assert.ok(yoy.value > 25 && yoy.value < 28);
    assert.match(yoy.formatted, /^\+/);
    assert.equal(s.visualization.config.type, 'line');
  });

  test('a month far from the usual growth is flagged; a smooth series is not', () => {
    const smooth = ctx({ monthly: monthlySeries() });
    assert.equal(detectAnomalies(smooth).length, 0);
    assert.ok(smooth.checks.every((c) => /none found/.test(c)));

    const spike = ctx({ monthly: monthlySeries({ '2026-07': 30000 }) });
    const found = detectAnomalies(spike);
    assert.ok(found.some((s) => s.subject === 'Jul 2026 revenue growth vs same month last year' && s.direction === 'up'));
  });

  test('a declining category is reported with both comparisons; no double minus in the title', () => {
    const rows = [];
    for (const [name, cur, prev, ly] of [['Pets', 700, 1000, 1000], ['Toys', 5000, 4000, 4000], ['Home', 6000, 5000, 5000]]) {
      rows.push({ name, period: 'current', revenue: cur, units: cur / 10 }, { name, period: 'previous', revenue: prev, units: prev / 10 }, { name, period: 'lastYear', revenue: ly, units: ly / 10 });
    }
    const c = ctx({ categoryRows: rows });
    const decline = detectCategoryChanges(c).find((s) => s.kind === 'category_decline');
    assert.equal(decline.subject, 'Pets');
    assert.equal(decline.strength, 'strong', 'down vs last year and vs the previous period');
    assert.match(decline.title, /fell 30% vs last year/);
    assert.doesNotMatch(decline.title, /--|fell -/);
  });

  test('a best seller by units with little revenue is "high volume, low revenue"', () => {
    const rows = [];
    const add = (name, units, revenue) => rows.push({ name, category: 'x', period: 'current', units, revenue, profit: revenue / 2, orders: units });
    add('Bottle', 100, 1000);
    for (let i = 1; i <= 8; i++) add(`Chair ${i}`, 20, 4000 - i * 100);
    const c = ctx({ productRows: rows, catalog: [{ name: 'Bottle', price: 10, stock: 0, isActive: true }] });
    const s = detectProductPerformance(c).find((x) => x.kind === 'volume_low_revenue');
    assert.ok(s);
    assert.equal(s.subject, 'Bottle');
    assert.deepEqual(s.notes, ['Bottle is active in the product catalog and out of stock.']);
  });

  test('customer concentration: top 10% share from ranked revenue', () => {
    const customers = Array.from({ length: 100 }, (_, i) => ({ id: `C${i}`, revenue: i < 10 ? 100 : 10, orders: i < 50 ? 2 : 1 }));
    const c = ctx({ customerRows: customers });
    const [conc, repeat] = detectCustomerPatterns(c);
    assert.equal(conc.kind, 'customer_concentration');
    assert.equal(c.ev.items.find((e) => e.label.startsWith('Revenue share of the top 10%')).value, 52.63);
    assert.equal(repeat.kind, 'repeat_customers');
  });

  test('weekday pattern only when it is consistent', () => {
    const days = (boost) => {
      const out = [];
      for (let i = 0; i < 365; i++) {
        const d = new Date(Date.UTC(2025, 11, 1 + i));
        const dow = ((d.getUTCDay() + 6) % 7) + 1;
        const noise = ((i * 37) % 11) * 10;
        out.push({ day: d.toISOString().slice(0, 10), dow, revenue: 500 + noise + (dow === 4 ? boost : 0), orders: 4 });
      }
      return out;
    };
    const strong = ctx({ dailyRows: days(300) });
    const [s] = detectWeekdayPattern(strong);
    assert.match(s.title, /higher on Thursdays/);
    const none = ctx({ dailyRows: days(0) });
    assert.equal(detectWeekdayPattern(none).length, 0);
    assert.match(none.checks[0], /not consistent enough/);
  });
});

test('detectSignals: ids S1.., every evidence id exists, the trend comes first', () => {
  const r = detectSignals({ monthly: monthlySeries(), periods, categoryRows: [], productRows: [], dimensionRows: [], customerRows: [], dailyRows: [] });
  assert.equal(r.signals[0].kind, 'revenue_trend');
  assert.equal(r.signals[0].id, 'S1');
  const ids = new Set(r.evidence.map((e) => e.id));
  assert.equal(ids.size, r.evidence.length);
  for (const s of r.signals) for (const id of s.evidenceIds) assert.ok(ids.has(id));
  assert.ok(r.checks.length > 0);
});

describe('reviewing the model output', async () => {
  const { reviewInsights } = await import('../src/services/insightsService.js');
  const base = detectSignals({ monthly: monthlySeries(), periods, categoryRows: [], productRows: [], dimensionRows: [], customerRows: [], dailyRows: [] });
  const period = { ...periods, dataEnds: '2026-11-30' };
  const yoyId = base.evidence.find((e) => e.label === 'Revenue change vs same period last year').id;
  const insight = (over) => ({
    signalIds: ['S1'], type: 'trend', title: 'Revenue is growing', finding: `Revenue changed by {${yoyId}} vs last year.`,
    evidenceIds: [yoyId], possibleExplanations: [], recommendations: [], ...over,
  });
  const review = (insights, overview = 'Revenue grew.') =>
    reviewInsights({ out: { overview, insights, dataGaps: [] }, ...base, period });

  test('fills in values, sets confidence from signal strength, cites evidence', () => {
    const r = review([insight()]);
    assert.equal(r.insights.length, 1);
    assert.match(r.insights[0].finding, /^Revenue changed by \+\d+(\.\d+)?% vs last year\.$/);
    assert.equal(r.insights[0].confidence, 'high');
    assert.equal(r.insights[0].evidence[0].id, yoyId);
    assert.equal(r.grounding.verified, true);
  });

  test('insights without a signal and recommendations without evidence are dropped', () => {
    const r = review([
      insight({ signalIds: ['S99'] }),
      insight({ recommendations: [
        { action: 'Do A', rationale: 'Because.', evidenceIds: [], priority: 'high' },
        { action: 'Do B', rationale: `Revenue changed by {${yoyId}}.`, evidenceIds: [], priority: 'low' },
      ] }),
    ]);
    assert.equal(r.insights.length, 1);
    assert.deepEqual(r.insights[0].recommendations.map((x) => x.action), ['Do B']);
    assert.equal(r.grounding.warnings.length, 2);
  });

  test('an insight with no evidence falls back to its signal\'s evidence', () => {
    const r = review([insight({ finding: 'Revenue is growing.', evidenceIds: [] })]);
    assert.ok(r.insights[0].evidence.length > 0);
  });

  test('invented numbers, causal claims and untestable explanations are flagged', () => {
    const r = review([insight({
      finding: 'Revenue grew 42% because of the new website.',
      possibleExplanations: [{ explanation: 'A marketing campaign may have helped.', howToVerify: 'Check campaign data.', testableWithAvailableData: true }],
    })], 'Growth was driven by marketing.');
    assert.deepEqual(r.grounding.unverifiedNumbers, ['42%']);
    assert.equal(r.grounding.verified, false);
    assert.equal(r.insights[0].possibleExplanations[0].testableWithAvailableData, false);
    assert.ok(r.grounding.warnings.some((w) => /states a cause/.test(w)));
  });

  test('"fell -12%" reads "fell 12%"', () => {
    const neg = base.evidence.find((e) => e.value < 0) ?? { id: yoyId };
    const r = review([insight({ finding: `Revenue fell {${neg.id}}.` })]);
    assert.doesNotMatch(r.insights[0].finding, /fell -/);
  });
});
