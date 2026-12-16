import aiConfig from '../config/ai.js';
import { generateStructured } from '../ai/aiService.js';
import { buildChartSystemPrompt, buildChartUserPrompt } from '../ai/prompts/chart.js';
import { ChartSchema, resolveVisualization } from '../charts/chartConfig.js';
import * as sqlExecution from './sqlExecutionService.js';

/**
 * Charts (Step 7): pick a visualization for a query result.
 * The model (when asked) only recommends a configuration; the server validates it against the
 * actual result and builds the plotted points from the real rows. Invalid or missing
 * recommendations fall back to deterministic rules.
 */

/** Reuse an execution that already holds the whole result; otherwise run the query (secure pipeline). */
export async function completeResult({ sql, params = [], execution }) {
  const complete = execution?.status === 'success' && execution.page.number === 1 && !execution.page.hasMore &&
    !execution.page.truncated && execution.rowCount <= aiConfig.analysis.maxRows;
  if (complete) return execution;
  return sqlExecution.execute({ sql, params, page: 1, pageSize: aiConfig.analysis.maxRows });
}

/** Adds what the UI needs to say whether the chart covers every row. */
function withCoverage(visualization, result) {
  return { ...visualization, rowsCharted: result.rowCount, truncated: Boolean(result.page?.hasMore || result.page?.truncated) };
}

/** Rule-based visualization for a result already in hand (no model call). */
export function ruleVisualization({ question, result }) {
  if (!result.rowCount) return null;
  return withCoverage(resolveVisualization({ result, question }), result);
}

/** Visualization from an AI recommendation that came with the analysis. */
export function aiVisualization({ question, result, aiChart }) {
  if (!result.rowCount) return null;
  return withCoverage(resolveVisualization({ aiChart, result, question }), result);
}

/**
 * POST /api/ai/chart: run the query and recommend a chart for it.
 * @param {{ question: string, sql: string, params?: unknown[], provider?: string, useAi?: boolean }} input
 */
export async function chartForQuery({ question, sql, params = [], provider, useAi = true }) {
  const result = await completeResult({ sql, params });
  if (!result.rowCount) {
    return { visualization: null, reason: 'The query returned no rows, so there is nothing to chart.', ai: null };
  }
  if (!useAi) return { visualization: ruleVisualization({ question, result }), ai: null };

  const ai = await generateStructured({
    provider,
    system: buildChartSystemPrompt(),
    prompt: buildChartUserPrompt({ question, result }),
    schema: ChartSchema,
  });
  return {
    visualization: aiVisualization({ question, result, aiChart: ai.data }),
    ai: { provider: ai.provider, model: ai.model, usage: ai.usage, latencyMs: ai.latencyMs },
  };
}
