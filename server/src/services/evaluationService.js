import { PROVIDERS } from '../config/ai.js';
import { QUESTION_CATEGORIES } from '../evaluation/cases.js';
import { DIMENSIONS } from '../evaluation/compare.js';
import { SUITES, listCases, modelFor, runEvaluation } from '../evaluation/runner.js';
import * as repo from '../repositories/evaluationRepository.js';
import AppError from '../utils/AppError.js';

/**
 * AI evaluation (Step 11): runs are stored with every case result, so the dashboard can show
 * scores, failures and trends. One run at a time (AI suites use the provider quota).
 */

export function describeSuites() {
  return {
    suites: SUITES.map((s) => ({ id: s.id, label: s.label, usesAi: s.usesAi, cases: s.cases().length })),
    categories: { ...QUESTION_CATEGORIES, 'follow-up': 'Follow-up questions', insights: 'Insights', validator: 'SQL validator', database: 'Database restrictions', parameters: 'Parameters and prompts', rules: 'Chart rules', validation: 'Chart validation', data: 'Chart data' },
    dimensions: DIMENSIONS,
    providers: PROVIDERS,
  };
}

export const listCaseDefinitions = (suites) => listCases(suites).map(({ data, ...c }) => ({ ...c, question: data?.question, expect: data?.expect ?? null }));

/**
 * Executes a stored run: each result is saved as soon as it is ready, then the summary.
 * @param {{ id: string }} run
 */
export async function executeRun(run, { suites, provider, only, onProgress } = {}) {
  try {
    const { summary } = await runEvaluation({
      suites, provider, only,
      onResult: async (r, i, n) => {
        await repo.saveResult(run.id, r);
        await onProgress?.(r, i, n);
      },
    });
    return repo.finishRun(run.id, { status: 'completed', summary });
  } catch (err) {
    await repo.finishRun(run.id, { status: 'failed', error: err.message });
    throw err;
  }
}

function parseSuites(suites) {
  const ids = Array.isArray(suites) && suites.length ? suites : SUITES.map((s) => s.id);
  for (const id of ids) if (!SUITES.some((s) => s.id === id)) throw AppError.badRequest(`Unknown suite "${id}"`);
  return [...new Set(ids)];
}

/** Creates a run and executes it in the background (the API returns at once). */
export async function startRun({ suites, provider, only } = {}) {
  if (provider !== undefined && provider !== null && !PROVIDERS.includes(provider)) {
    throw AppError.badRequest(`"provider" must be one of: ${PROVIDERS.join(', ')}`);
  }
  const ids = parseSuites(suites);
  await repo.failStaleRuns();
  const running = await repo.findRunningRun();
  if (running) throw new AppError('An evaluation run is already in progress', 409, 'EVALUATION_RUNNING', { runId: running.id });
  const cases = listCases(ids, { only });
  if (!cases.length) throw AppError.badRequest('No evaluation cases match');
  const { provider: p, model } = modelFor(provider);
  const usesAi = ids.some((id) => SUITES.find((s) => s.id === id).usesAi);
  const run = await repo.createRun({ suites: ids, provider: usesAi ? p : null, model: usesAi ? model : null, totalCases: cases.length });
  executeRun(run, { suites: ids, provider: provider ?? undefined, only }).catch((err) => console.error(`[evaluation] run ${run.id} failed:`, err.message));
  return run;
}

export const listRuns = () => repo.listRuns();

export async function getRun(id) {
  const run = await repo.findRun(id);
  if (!run) throw AppError.notFound('Evaluation run not found');
  return { ...run, results: await repo.findResults(id) };
}

export async function deleteRun(id) {
  if (!(await repo.deleteRun(id))) throw AppError.notFound('Evaluation run not found (or still running)');
}
