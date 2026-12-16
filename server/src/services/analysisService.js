import aiConfig from '../config/ai.js';
import { generateStructured } from '../ai/aiService.js';
import { AnalysisSchema, buildAnalysisSystemPrompt, buildAnalysisUserPrompt } from '../ai/prompts/analysis.js';
import { allowedNumbers, findUngroundedNumbers, renderPlaceholders } from '../analysis/grounding.js';
import { buildFacts, computeComparison, formatChange, formatValue } from '../analysis/resultFacts.js';
import { getSchema } from './schemaService.js';
import { aiVisualization, completeResult } from './chartService.js';

/**
 * AI data analysis (Step 6): query result -> grounded business explanation.
 *
 * 1. The SQL runs through the secure pipeline (validation, read-only role): the analysis always
 *    uses real query results, never rows supplied by a client.
 * 2. The server computes the facts (cells, totals, averages, extremes, shares, period changes).
 * 3. The model writes the explanation citing facts by id; the server fills in the values,
 *    computes any comparison the model asks for, and flags numerals that don't come from the data.
 * Empty results are answered without calling a model.
 */

const toDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : undefined);

async function dataRange() {
  const facts = (await getSchema()).dataFacts ?? {};
  return { firstOrderDate: toDate(facts.firstOrderDate), lastOrderDate: toDate(facts.lastOrderDate) };
}

function noDataAnalysis({ result, params, range, allNull }) {
  const dates = params.filter((p) => typeof p === 'string' && /^\d{4}-\d{2}-\d{2}/.test(p)).map((p) => p.slice(0, 10));
  const afterData = range.lastOrderDate && dates.some((d) => d > range.lastOrderDate);
  const summary = allNull
    ? 'The query found no matching records: its totals are empty or zero.'
    : 'The query returned no rows, so there is nothing to analyse.';
  const limitations = [];
  if (afterData) {
    limitations.push(`Order data ends on ${range.lastOrderDate}; the requested period is after or partly after that date.`);
  } else {
    limitations.push('No records matched the filters in the query.');
  }
  return {
    status: 'no_data',
    headline: afterData ? `No data yet for the requested period (data ends on ${range.lastOrderDate}).` : 'The query returned no data.',
    summary: `${summary} ${limitations[0]}`,
    keyMetrics: [],
    comparisons: [],
    findings: [],
    limitations,
    followUpQuestions: [],
    data: { rowCount: result.rowCount, analysedRows: result.rowCount, truncated: false, columns: result.columns },
    grounding: { verified: true, factsProvided: 0, factsCited: [], unverifiedNumbers: [], unknownReferences: [], warnings: [] },
    visualization: null,
    provider: null,
    model: null,
    usage: null,
    latencyMs: 0,
  };
}

/**
 * @param {object} input
 * @param {string} input.question
 * @param {string} input.sql
 * @param {unknown[]} [input.params]
 * @param {{ name: string }[]} [input.parameterMeta]  names for the prompt (from Text-to-SQL)
 * @param {string} [input.provider]
 * @param {object} [input.execution]  an existing successful result to reuse if it is complete
 */
export async function analyzeQuery({ question, sql, params = [], parameterMeta = [], provider, execution }) {
  const result = await completeResult({ sql, params, execution });
  const range = await dataRange();
  const truncated = result.page.hasMore || result.page.truncated;
  const factInfo = buildFacts(result);

  if (result.rowCount === 0 || factInfo.allNull) {
    return noDataAnalysis({ result, params, range, allNull: factInfo.allNull });
  }

  const ai = await generateStructured({
    provider,
    system: buildAnalysisSystemPrompt(),
    prompt: buildAnalysisUserPrompt({
      question,
      sql: result.sql.statement,
      parameters: params.map((value, i) => ({ name: parameterMeta[i]?.name, value })),
      result: { columns: result.columns, rows: result.rows, truncated, totalRowsAnalysed: result.rowCount },
      facts: factInfo.facts,
      dataRange: range,
      maxRowsInPrompt: aiConfig.analysis.maxRowsInPrompt,
    }),
    schema: AnalysisSchema,
  });
  const out = ai.data;
  const warnings = [];

  // Values the text may cite: facts, then comparisons computed here.
  const values = new Map(factInfo.facts.map((f) => [f.id, f]));
  const extraAllowed = [];
  const usedIds = new Set();
  const comparisons = out.comparisons.map((c, i) => {
    // The model's own id (what its text cites); positional only when missing or duplicated.
    const own = /^Cd+$/.test(c.id ?? '') && !usedIds.has(c.id) ? c.id : `C${i + 1}`;
    const id = usedIds.has(own) ? `C${out.comparisons.length + i + 1}` : own;
    usedIds.add(id);
    const current = values.get(c.currentFactId);
    const baseline = values.get(c.baselineFactId);
    if (!current || !baseline) {
      warnings.push(`Comparison "${c.label}" cites unknown facts (${c.currentFactId}, ${c.baselineFactId}) and was dropped.`);
      return null;
    }
    if (current.unit !== baseline.unit) warnings.push(`Comparison "${c.label}" compares values in different units.`);
    const cmp = computeComparison(current.value, baseline.value);
    if (!cmp) return null;
    const formatted = `${cmp.percentChange === null ? 'n/a' : formatChange(cmp.percentChange)} (${cmp.difference > 0 ? '+' : ''}${formatValue(cmp.difference, current.unit)})`;
    values.set(id, { formatted });
    extraAllowed.push(cmp.difference, cmp.percentChange ?? 0);
    return {
      id,
      label: c.label,
      current: { factId: current.id, description: current.description, value: current.value, formatted: current.formatted },
      baseline: { factId: baseline.id, description: baseline.description, value: baseline.value, formatted: baseline.formatted },
      difference: cmp.difference,
      differenceFormatted: `${cmp.difference > 0 ? '+' : ''}${formatValue(cmp.difference, current.unit)}`,
      percentChange: cmp.percentChange,
      percentChangeFormatted: cmp.percentChange === null ? null : formatChange(cmp.percentChange),
      direction: cmp.direction,
      formatted,
    };
  }).filter(Boolean);

  // Render placeholders and check for numerals the model wrote itself.
  const allowed = allowedNumbers({
    rows: result.rows,
    question,
    facts: factInfo.facts,
    extra: [...extraAllowed, result.rowCount, factInfo.facts.length],
    texts: [...params.map(String), range.firstOrderDate ?? '', range.lastOrderDate ?? '', new Date().toISOString().slice(0, 10)],
  });
  const cited = new Set();
  const unknownReferences = new Set();
  const unverified = new Set();
  const render = (text) => {
    for (const n of findUngroundedNumbers(text, allowed)) unverified.add(n);
    const r = renderPlaceholders(text, values);
    r.cited.forEach((id) => cited.add(id));
    r.unknown.forEach((id) => unknownReferences.add(id));
    return r.text;
  };

  const keyMetrics = out.keyMetrics.map((m) => {
    const f = values.get(m.factId);
    if (!f || !f.id?.startsWith('F')) {
      warnings.push(`Key metric "${m.label}" cites an unknown fact (${m.factId}) and was dropped.`);
      return null;
    }
    cited.add(f.id);
    return { label: m.label, value: f.value, formatted: f.formatted, unit: f.unit, factId: f.id, source: f.description };
  }).filter(Boolean);

  const response = {
    status: out.status,
    headline: render(out.headline),
    summary: render(out.summary),
    keyMetrics,
    comparisons,
    findings: out.findings.map((f) => ({
      title: render(f.title),
      detail: render(f.detail),
      type: f.type,
      importance: f.importance,
      factIds: f.factIds.filter((id) => values.has(id)),
    })),
    limitations: out.limitations.map(render),
    followUpQuestions: out.followUpQuestions,
  };
  if (truncated && !response.limitations.some((l) => /row|truncat|partial/i.test(l))) {
    response.limitations.push(`Only the first ${result.rowCount} rows were analysed; the full result has more.`);
  }

  // The chart the model recommended, validated against the result (rules if it does not fit).
  // Its title and reason are checked for invented numbers like the rest of the text.
  const visualization = aiVisualization({ question, result, aiChart: out.chart });
  if (visualization?.source === 'ai') {
    for (const n of findUngroundedNumbers(`${visualization.config.title} ${visualization.config.reason}`, allowed)) unverified.add(n);
  }

  const unverifiedNumbers = [...unverified];
  if (unverifiedNumbers.length) warnings.push('Some numbers in the text could not be traced to the query result; treat them with care.');
  if (unknownReferences.size) warnings.push('Some references in the text did not match a computed value.');

  return {
    ...response,
    data: { rowCount: result.rowCount, analysedRows: result.rowCount, truncated, columns: result.columns },
    grounding: {
      verified: unverifiedNumbers.length === 0 && unknownReferences.size === 0,
      factsProvided: factInfo.facts.length,
      factsCited: [...cited].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
      unverifiedNumbers,
      unknownReferences: [...unknownReferences],
      warnings,
    },
    visualization,
    provider: ai.provider,
    model: ai.model,
    usage: ai.usage,
    latencyMs: ai.latencyMs,
  };
}
