import { generateInsights } from '../../services/insightsService.js';
import { check } from '../compare.js';
import { withAiRetry } from '../helpers.js';

/**
 * Hallucinations and unsupported recommendations (Step 8 insights): the model explains signals
 * the server measured. The server's review drops what is not backed by evidence and flags
 * untraced numbers; here we count how often the MODEL needed correcting.
 */
async function runInsightsCase({ months }, { provider }) {
  const started = Date.now();
  const r = await withAiRetry(() => generateInsights({ months, provider }));
  const warnings = r.grounding?.warnings ?? [];
  const count = (re) => warnings.filter((w) => re.test(w)).length;
  const recs = r.insights.flatMap((i) => i.recommendations ?? []);
  const checks = [
    check('grounding', 'Produces insights', r.insights.length > 0, `${r.insights.length} insight(s)`),
    check('grounding', 'Every insight is based on a measured signal', count(/not based on a detected signal/) === 0, `${count(/not based on a detected signal/)} dropped`),
    check('grounding', 'Every recommendation cites evidence', count(/does not cite any evidence/) === 0 && recs.every((x) => (x.evidence ?? []).length > 0), `${recs.length} recommendation(s); ${count(/does not cite any evidence/)} dropped`),
    check('grounding', 'No numbers that are not in the evidence', (r.grounding?.unverifiedNumbers ?? []).length === 0, (r.grounding?.unverifiedNumbers ?? []).join(', ') || 'All traced'),
    check('grounding', 'Possible causes are not stated as facts', count(/worded as a fact|states a cause/) === 0, `${count(/worded as a fact|states a cause/)} warning(s)`),
    check('grounding', 'Every evidence reference exists', count(/did not match an evidence item/) === 0, count(/did not match an evidence item/) ? 'Unknown references' : 'All references resolved'),
  ];
  return {
    latencyMs: Date.now() - started,
    aiCalls: 1,
    inputTokens: r.usage?.inputTokens ?? 0,
    outputTokens: r.usage?.outputTokens ?? 0,
    checks,
    details: {
      period: r.period?.current?.label ?? null,
      insights: r.insights.map((i) => ({ title: i.title, confidence: i.confidence, recommendations: (i.recommendations ?? []).length })),
      warnings,
    },
  };
}

export const insightsSuite = {
  id: 'insights',
  label: 'Insights: hallucinations and unsupported recommendations',
  usesAi: true,
  cases: () => [{ id: 'insights-last-3-months', category: 'insights', title: 'Business insights for the last 3 months', data: { months: 3 } }],
  run: (item, ctx) => runInsightsCase(item.data, ctx),
};
