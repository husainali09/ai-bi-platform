import * as repo from '../repositories/insightsRepository.js';
import { STRENGTH_ORDER, addMonths, buildPeriods, detectSignals, sqlPeriods } from '../insights/signals.js';
import { generateStructured } from '../ai/aiService.js';
import { InsightsSchema, buildInsightsSystemPrompt, buildInsightsUserPrompt } from '../ai/prompts/insights.js';
import { allowedNumbers, findUngroundedNumbers, renderPlaceholders } from '../analysis/grounding.js';
import AppError from '../utils/AppError.js';

/**
 * Business signals (Step 8): runs the fixed evidence queries for an analysis window and the
 * detectors over them. No model is involved; the AI insights build on this result.
 */

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The latest complete month with data (a month whose last day has orders counts as complete). */
function latestCompleteMonth(monthly, lastDay) {
  const last = monthly.at(-1)?.month;
  if (!last) return null;
  const end = new Date(Date.UTC(Number(last.slice(0, 4)), Number(last.slice(5, 7)), 0)).toISOString().slice(0, 10);
  return lastDay && lastDay < end ? addMonths(last, -1) : last;
}

/**
 * @param {{ asOf?: string, months?: number }} options  asOf: last month of the window ('YYYY-MM'); months: 1-6
 */
export async function getSignals({ asOf, months = 3 } = {}) {
  if (!Number.isInteger(months) || months < 1 || months > 6) throw AppError.badRequest('"months" must be a whole number from 1 to 6');
  if (asOf !== undefined && !MONTH.test(asOf)) throw AppError.badRequest('"asOf" must be a month: YYYY-MM');

  const [monthly, lastDay] = await Promise.all([repo.monthlyMetrics(), repo.lastOrderDay()]);
  if (!monthly.length) throw AppError.notFound('No order data');
  const firstMonth = monthly[0].month;
  const latest = latestCompleteMonth(monthly, lastDay);
  const end = asOf ?? latest;
  if (end > monthly.at(-1).month || addMonths(end, -(months - 1)) < firstMonth) {
    throw AppError.badRequest(`"asOf" must be between ${addMonths(firstMonth, months - 1)} and ${monthly.at(-1).month}`);
  }

  const periods = buildPeriods({ asOf: end, months, firstMonth });
  const sql = sqlPeriods(periods);
  const t12 = { from: `${periods.trailing12.from}-01`, to: `${periods.trailing12.to}-01` };
  const [categoryRows, productRows, dimensionRows, customerRows, dailyRows, catalog] = await Promise.all([
    repo.categoryByPeriod(sql),
    repo.productByPeriod(sql),
    repo.dimensionsByPeriod(sql),
    repo.customerRevenue(t12),
    repo.dailyRevenue(t12),
    repo.productCatalog(),
  ]);
  const { signals, evidence, checks } = detectSignals({ monthly, periods, categoryRows, productRows, dimensionRows, customerRows, dailyRows, catalog });

  return {
    period: {
      asOf: end,
      months,
      current: periods.current,
      previous: periods.previous,
      lastYear: periods.lastYear,
      trailing12: periods.trailing12,
      dataEnds: lastDay,
    },
    signals,
    evidence,
    checks,
    generatedAt: new Date().toISOString(),
  };
}

// ---- AI insights ---------------------------------------------------------------------------

const CONFIDENCE = { strong: 'high', moderate: 'medium', weak: 'low' };
const HEDGE = /\b(may|might|could|possibl[ey]|perhaps|potential(ly)?|likely|unlikely|suggests?|one reason|if)\b/i;
const PRIORITY = { high: 0, medium: 1, low: 2 };
/** Data this platform does not have: an explanation that needs it cannot be tested here. */
const UNAVAILABLE = /\b(marketing|campaigns?|advertis\w*|ads?|ad spend|e-?mails?|newsletters?|traffic|visits?|visitors|competitors?|competition|market (trends?|conditions)|weather|economy|economic|reviews?|ratings?|web ?site|search rankings?|stock[- ]?outs?|inventory history|price history)\b/i;
/** Causal wording, which belongs in possible explanations, not in confirmed statements. */
const CAUSAL = /\b(driven by|because|due to|thanks to|caused by|as a result of|fuel(?:ed|led) by|owing to)\b/i;
const CITED = /\{\s*(E\d+)\s*\}/g;
const citedIn = (...texts) => texts.flatMap((t) => [...String(t ?? '').matchAll(CITED)].map((m) => m[1]));

/**
 * Evidence-based insights: detect the signals, let the model explain them and recommend actions,
 * then check its output against the evidence.
 * @param {{ asOf?: string, months?: number, provider?: string, focus?: string }} options
 */
export async function generateInsights({ asOf, months, provider, focus } = {}) {
  const base = await getSignals({ asOf, months });
  const { signals, evidence, checks, period } = base;

  const ai = await generateStructured({
    provider,
    system: buildInsightsSystemPrompt(),
    prompt: buildInsightsUserPrompt({ period, signals, evidence, checks, focus }),
    schema: InsightsSchema,
  });
  return {
    ...reviewInsights({ out: ai.data, signals, evidence, checks, period, focus }),
    provider: ai.provider,
    model: ai.model,
    usage: ai.usage,
    latencyMs: ai.latencyMs,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Checks the model's insights against the evidence (pure; see test/insights.test.js):
 * drops insights without a signal and recommendations without evidence, fills in the values,
 * flags untraced numbers, causal wording in confirmed text and explanations that need data the
 * platform does not have, and sets each insight's confidence from its weakest signal's strength.
 */
export function reviewInsights({ out, signals, evidence, checks, period, focus }) {
  const values = new Map(evidence.map((e) => [e.id, e]));
  const bySignal = new Map(signals.map((s) => [s.id, s]));
  const warnings = [];
  const allowed = allowedNumbers({
    rows: [],
    question: focus ?? '',
    facts: evidence,
    texts: [
      ...evidence.map((e) => e.label), ...signals.flatMap((s) => [s.subject, s.title, ...(s.notes ?? [])]),
      period.current.label, period.previous?.label ?? '', period.lastYear?.label ?? '', period.trailing12.label, period.dataEnds ?? '',
    ],
  });
  const cited = new Set();
  const unknown = new Set();
  const unverified = new Set();
  const render = (text) => {
    for (const n of findUngroundedNumbers(text, allowed)) unverified.add(n);
    const r = renderPlaceholders(text, values);
    r.cited.forEach((id) => cited.add(id));
    r.unknown.forEach((id) => unknown.add(id));
    // "fell -29.49%" -> "fell 29.49%"; "grew +80%" -> "grew 80%": the verb already gives the direction.
    return r.text
      .replace(/\b(fell|declined|dropped|decreased|shrank|lost|down)( by)? -(?=[$\d])/gi, '$1$2 ')
      .replace(/\b(grew|rose|increased|gained|up)( by)? \+(?=[$\d])/gi, '$1$2 ');
  };
  const evidenceList = (ids) => [...new Set(ids)].filter((id) => values.has(id)).map((id) => {
    const e = values.get(id);
    cited.add(id);
    return { id, label: e.label, value: e.value, unit: e.unit, formatted: e.formatted, source: e.source };
  });

  const used = new Set();
  const insights = [];
  out.insights.forEach((ins, i) => {
    const signalIds = [...new Set(ins.signalIds)].filter((id) => bySignal.has(id));
    if (!signalIds.length) {
      warnings.push(`Insight "${ins.title}" was dropped: it is not based on a detected signal.`);
      return;
    }
    signalIds.forEach((id) => used.add(id));
    const own = signalIds.map((id) => bySignal.get(id));
    let evIds = [...ins.evidenceIds, ...citedIn(ins.finding)].filter((id) => values.has(id));
    if (!evIds.length) {
      evIds = own.flatMap((s) => s.evidenceIds).slice(0, 4);
      warnings.push(`Insight "${ins.title}" cited no evidence; the signal's own evidence is shown.`);
    }
    const recommendations = ins.recommendations.map((r) => {
      const ids = [...r.evidenceIds, ...citedIn(r.rationale)].filter((id) => values.has(id));
      if (!ids.length) {
        warnings.push(`Recommendation "${r.action}" was dropped: it does not cite any evidence.`);
        return null;
      }
      return { action: render(r.action), rationale: render(r.rationale), priority: r.priority, evidence: evidenceList(ids) };
    }).filter(Boolean).sort((a, b) => PRIORITY[a.priority] - PRIORITY[b.priority]);

    const explanations = ins.possibleExplanations.map((p) => {
      const hedged = HEDGE.test(p.explanation);
      if (!hedged) warnings.push(`An explanation in "${ins.title}" is worded as a fact; it is still only a possibility.`);
      // Needs data the platform doesn't have (marketing, traffic, competitors, ...): not testable here.
      const needsOtherData = UNAVAILABLE.test(`${p.explanation} ${p.howToVerify}`);
      return {
        explanation: render(p.explanation),
        howToVerify: render(p.howToVerify),
        testableWithAvailableData: p.testableWithAvailableData && !needsOtherData,
        hedged,
      };
    });
    if (CAUSAL.test(`${ins.title} ${ins.finding}`)) warnings.push(`The finding "${ins.title}" states a cause; causes are only possible explanations.`);
    // Confidence is that of the weakest signal the insight relies on (conservative).
    const weakest = own.map((s) => s.strength).sort((a, b) => STRENGTH_ORDER[a] - STRENGTH_ORDER[b])[0];

    insights.push({
      id: `I${i + 1}`,
      type: ins.type,
      title: render(ins.title),
      finding: render(ins.finding),
      confidence: CONFIDENCE[weakest],
      signalIds,
      evidence: evidenceList(evIds),
      notes: own.flatMap((s) => s.notes ?? []),
      possibleExplanations: explanations,
      recommendations,
      visualization: own.find((s) => s.visualization)?.visualization ?? null,
    });
  });
  insights.forEach((ins, i) => { ins.id = `I${i + 1}`; });

  const overview = render(out.overview);
  if (CAUSAL.test(out.overview)) warnings.push('The overview states a cause; causes are only possible explanations.');
  const unverifiedNumbers = [...unverified];
  if (unverifiedNumbers.length) warnings.push('Some numbers in the text could not be traced to the evidence; treat them with care.');
  if (unknown.size) warnings.push('Some references in the text did not match an evidence item.');
  const uncovered = signals.filter((s) => !used.has(s.id) && s.strength === 'strong').map((s) => s.id);

  return {
    period,
    overview,
    insights,
    dataGaps: out.dataGaps.map(render),
    signals,
    checks,
    grounding: {
      verified: unverifiedNumbers.length === 0 && unknown.size === 0,
      evidenceProvided: evidence.length,
      evidenceCited: [...cited].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
      unverifiedNumbers,
      unknownReferences: [...unknown],
      strongSignalsNotCovered: uncovered,
      warnings,
    },
  };
}
