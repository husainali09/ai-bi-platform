import aiConfig from '../config/ai.js';
import { caseStatus, summarize } from './compare.js';
import { chartsSuite } from './suites/charts.js';
import { conversationSuite } from './suites/conversation.js';
import { insightsSuite } from './suites/insights.js';
import { questionsSuite } from './suites/questions.js';
import { securitySuite } from './suites/security.js';

/**
 * Evaluation runner (Step 11): runs the chosen suites case by case, scores every case from its
 * checks, and reports each result as soon as it is ready (so a dashboard can follow along).
 */
export const SUITES = [questionsSuite, conversationSuite, insightsSuite, securitySuite, chartsSuite];
export const suiteById = (id) => SUITES.find((s) => s.id === id);

export function listCases(suiteIds = SUITES.map((s) => s.id), { only } = {}) {
  return suiteIds.flatMap((id) => {
    const suite = suiteById(id);
    if (!suite) throw new Error(`Unknown suite "${id}"`);
    return suite.cases()
      .filter((c) => !only || only.some((o) => c.id === o || c.category === o))
      .map((c) => ({ ...c, suite: id }));
  });
}

export const modelFor = (provider) => {
  const p = provider ?? aiConfig.defaultProvider;
  return { provider: p, model: aiConfig[p]?.model ?? null };
};

/**
 * @param {{ suites: string[], provider?: string, only?: string[], onResult?: (r: object, i: number, n: number) => Promise<void> | void }} options
 */
export async function runEvaluation({ suites, provider, only, onResult }) {
  const cases = listCases(suites, { only });
  const ctx = { provider, cache: new Map() };
  const results = [];
  for (const [i, c] of cases.entries()) {
    const suite = suiteById(c.suite);
    let result;
    try {
      const out = await suite.run(c, ctx);
      result = { ...out, status: caseStatus(out.checks) };
    } catch (err) {
      result = { checks: [], status: 'error', error: `${err.code ? `${err.code}: ` : ''}${err.message}`, details: {} };
    }
    const full = { suite: c.suite, caseId: c.id, category: c.category, title: c.title, ...result };
    results.push(full);
    await onResult?.(full, i + 1, cases.length);
  }
  return { results, summary: summarize(results) };
}
