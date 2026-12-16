/**
 * Facts: every number an analysis may mention, computed here (in code) from the actual query
 * result. The model only cites facts by id ({F3}); it never writes metric values itself, and
 * comparisons it asks for are computed by computeComparison(), not by the model.
 *
 * Pure functions, no I/O: easy to test.
 */

const MAX_ROW_FACTS = 100;

/** How to present a numeric column, guessed from its name. */
export function unitFor(columnName) {
  const n = columnName.toLowerCase();
  if (/(pct|percent|percentage|rate|share|ratio)/.test(n)) return 'percent';
  if (/(count|orders|units|quantity|qty|customers|items|^num_|number_of|_num$|rank|year|days)/.test(n)) return 'count';
  if (/(revenue|sales|total|amount|spend|price|value|cost|profit|aov|discount|tax|fee|subtotal|income|net|gross)/.test(n)) return 'usd';
  return 'number';
}

/** Columns whose values must not be summed (averages, ratios, prices, ranks). */
const NOT_ADDITIVE = /(avg|average|mean|median|rate|pct|percent|share|ratio|margin|price|aov|growth|rank|year|month|day|id$)/i;
const TIME_COLUMN = /(month|year|date|day|week|quarter|period|time)/i;

const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

export function formatValue(value, unit) {
  if (value === null || value === undefined || Number.isNaN(value)) return 'n/a';
  const abs = Math.abs(value);
  const digits = unit === 'count' && Number.isInteger(value) ? 0 : 2;
  const num = abs.toLocaleString('en-US', { minimumFractionDigits: unit === 'usd' ? 2 : 0, maximumFractionDigits: digits });
  const sign = value < 0 ? '-' : '';
  if (unit === 'usd') return `${sign}$${num}`;
  if (unit === 'percent') return `${sign}${num}%`;
  return `${sign}${num}`;
}

const formatChange = (pct) => (pct === null ? 'n/a' : `${pct > 0 ? '+' : ''}${formatValue(pct, 'percent')}`);

function rawLabel(value) {
  if (value === null || value === undefined) return 'NULL';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/**
 * @param {{ columns: { name: string, type: string, category: string }[], rows: unknown[][] }} result
 * @returns {{ facts: Fact[], byId: Map<string, Fact>, numericColumns: string[], labelColumn: string|null,
 *            isTimeSeries: boolean, rowCount: number, allNull: boolean }}
 *
 * @typedef {{ id: string, kind: 'cell'|'aggregate'|'change'|'difference'|'share', description: string,
 *             value: number|null, unit: string, formatted: string, column?: string, row?: number }} Fact
 */
export function buildFacts(result) {
  const { columns, rows } = result;
  const facts = [];
  const add = (fact) => {
    const f = { id: `F${facts.length + 1}`, ...fact, formatted: fact.formatted ?? formatValue(fact.value, fact.unit) };
    facts.push(f);
    return f;
  };

  const numeric = columns.map((c, i) => ({ ...c, i })).filter((c) => c.category === 'number');
  const labelIdx = columns.findIndex((c) => c.category !== 'number');
  const labelCol = labelIdx >= 0 ? columns[labelIdx] : null;
  const rowLabel = (r) => (labelCol ? `${labelCol.name} = ${rawLabel(rows[r][labelIdx])}` : `row ${r + 1}`);
  const isTimeSeries = rows.length >= 2 && labelCol !== null && (labelCol.category === 'datetime' || TIME_COLUMN.test(labelCol.name));

  // "No data": every value is NULL, or a single aggregate row of only NULL / 0
  // (e.g. SUM and COUNT over zero matching rows).
  const allNull = rows.length > 0 && (rows.every((row) => row.every((v) => v === null)) ||
    (rows.length === 1 && numeric.length > 0 && numeric.length === columns.length && rows[0].every((v) => v === null || v === 0)));

  // 1. Cell values (the numbers the query returned).
  for (let r = 0; r < Math.min(rows.length, MAX_ROW_FACTS); r += 1) {
    for (const c of numeric) {
      const v = rows[r][c.i];
      if (typeof v !== 'number') continue;
      add({ kind: 'cell', column: c.name, row: r + 1, unit: unitFor(c.name), value: v,
        description: rows.length === 1 ? c.name : `${c.name} for ${rowLabel(r)}` });
    }
  }

  // 2. Column aggregates over all rows analysed.
  if (rows.length > 1) {
    for (const c of numeric) {
      const values = rows.map((row) => row[c.i]).filter((v) => typeof v === 'number');
      if (values.length < 2) continue;
      const unit = unitFor(c.name);
      const sum = values.reduce((a, b) => a + b, 0);
      const maxV = Math.max(...values);
      const minV = Math.min(...values);
      const maxRow = rows.findIndex((row) => row[c.i] === maxV);
      const minRow = rows.findIndex((row) => row[c.i] === minV);
      if (!NOT_ADDITIVE.test(c.name)) add({ kind: 'aggregate', column: c.name, unit, value: round(sum), description: `total of ${c.name} over ${values.length} rows` });
      add({ kind: 'aggregate', column: c.name, unit, value: round(sum / values.length), description: `average ${c.name} per row (${values.length} rows)` });
      add({ kind: 'aggregate', column: c.name, unit, value: maxV, row: maxRow + 1, description: `highest ${c.name} (${rowLabel(maxRow)})` });
      add({ kind: 'aggregate', column: c.name, unit, value: minV, row: minRow + 1, description: `lowest ${c.name} (${rowLabel(minRow)})` });

      // 3a. Ranking tables: share of the total for the top rows.
      if (!isTimeSeries && !NOT_ADDITIVE.test(c.name) && sum > 0 && values.every((v) => v >= 0)) {
        for (let r = 0; r < Math.min(3, rows.length); r += 1) {
          const v = rows[r][c.i];
          if (typeof v !== 'number') continue;
          add({ kind: 'share', column: c.name, row: r + 1, unit: 'percent', value: round((v / sum) * 100),
            description: `share of total ${c.name} for ${rowLabel(r)}` });
        }
      }
    }
  }

  // 3b. Time series: last period vs. the one before, and last vs. first.
  if (isTimeSeries) {
    // Follow the periods' own order (queries often sort newest first).
    const last = rows.length - 1;
    const a = rows[0][labelIdx];
    const b = rows[last][labelIdx];
    const newestFirst = typeof a === 'number' && typeof b === 'number' ? a > b : String(a) > String(b);
    const [newest, previous, oldest] = newestFirst ? [0, 1, last] : [last, last - 1, 0];
    const pairs = [[previous, newest, 'previous period']];
    if (rows.length > 2) pairs.push([oldest, newest, 'first period']);
    for (const c of numeric) {
      const unit = unitFor(c.name);
      for (const [from, to, what] of pairs) {
        const cmp = computeComparison(rows[to][c.i], rows[from][c.i]);
        if (!cmp) continue;
        const where = `${rowLabel(to)} vs ${what} (${rowLabel(from)})`;
        add({ kind: 'difference', column: c.name, unit, value: cmp.difference, description: `change in ${c.name}, ${where}`,
          formatted: `${cmp.difference > 0 ? '+' : ''}${formatValue(cmp.difference, unit)}` });
        if (cmp.percentChange !== null) {
          add({ kind: 'change', column: c.name, unit: 'percent', value: cmp.percentChange, description: `percent change in ${c.name}, ${where}`,
            formatted: formatChange(cmp.percentChange) });
        }
      }
    }
  }

  return {
    facts,
    byId: new Map(facts.map((f) => [f.id, f])),
    numericColumns: numeric.map((c) => c.name),
    labelColumn: labelCol?.name ?? null,
    isTimeSeries,
    rowCount: rows.length,
    allNull,
  };
}

/** Difference and percent change, computed in code. Percent is null when the baseline is 0. */
export function computeComparison(current, baseline) {
  if (typeof current !== 'number' || typeof baseline !== 'number') return null;
  const difference = round(current - baseline);
  const percentChange = baseline === 0 ? null : round(((current - baseline) / Math.abs(baseline)) * 100);
  return { difference, percentChange, direction: difference > 0 ? 'up' : difference < 0 ? 'down' : 'flat' };
}

export { formatChange };
