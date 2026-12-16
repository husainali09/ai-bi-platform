import dbConfig from '../config/database.js';
import { query, queryOne } from '../db/pool.js';

/** Evaluation runs and results (Step 11), in the application schema (bi_app). */
const T = {
  runs: `"${dbConfig.appSchema}".eval_runs`,
  results: `"${dbConfig.appSchema}".eval_results`,
};

const RUN = `id, status, suites, provider, model, total_cases AS "totalCases", summary, error,
  started_at AS "startedAt", finished_at AS "finishedAt"`;
const RESULT = `id::text AS id, suite, case_id AS "caseId", category, title, status, checks, latency_ms AS "latencyMs",
  input_tokens AS "inputTokens", output_tokens AS "outputTokens", ai_calls AS "aiCalls",
  execution_errors AS "executionErrors", regenerations, error, details, created_at AS "createdAt"`;

export function createRun({ suites, provider, model, totalCases }) {
  return queryOne(`INSERT INTO ${T.runs} (suites, provider, model, total_cases) VALUES ($1, $2, $3, $4) RETURNING ${RUN}`,
    [suites, provider ?? null, model ?? null, totalCases]);
}

export function saveResult(runId, r) {
  return queryOne(
    `INSERT INTO ${T.results} (run_id, suite, case_id, category, title, status, checks, latency_ms, input_tokens, output_tokens,
       ai_calls, execution_errors, regenerations, error, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id::text AS id`,
    [runId, r.suite, r.caseId, r.category, r.title, r.status, JSON.stringify(r.checks), r.latencyMs ?? null,
      r.inputTokens ?? 0, r.outputTokens ?? 0, r.aiCalls ?? 0, r.executionErrors ?? 0, r.regenerations ?? 0, r.error ?? null,
      JSON.stringify(r.details ?? {})],
  );
}

export function finishRun(id, { status, summary, error }) {
  return queryOne(`UPDATE ${T.runs} SET status = $2, summary = $3, error = $4, finished_at = now() WHERE id = $1 RETURNING ${RUN}`,
    [id, status, summary ? JSON.stringify(summary) : null, error ?? null]);
}

/** Runs left "running" by a server that stopped are marked failed. */
export function failStaleRuns(olderThanMinutes = 90) {
  return query(`UPDATE ${T.runs} SET status = 'failed', error = 'Interrupted (the process stopped before the run finished)', finished_at = now()
    WHERE status = 'running' AND started_at < now() - make_interval(mins => $1) RETURNING id`, [olderThanMinutes]);
}

export function findRunningRun() {
  return queryOne(`SELECT ${RUN} FROM ${T.runs} WHERE status = 'running' ORDER BY started_at DESC LIMIT 1`);
}

export function listRuns({ limit = 30 } = {}) {
  return query(
    `SELECT ${RUN}, (SELECT count(*)::int FROM ${T.results} r WHERE r.run_id = eval_runs.id) AS "completedCases"
     FROM ${T.runs} ORDER BY started_at DESC LIMIT $1`, [limit],
  );
}

export function findRun(id) {
  return queryOne(`SELECT ${RUN}, (SELECT count(*)::int FROM ${T.results} r WHERE r.run_id = eval_runs.id) AS "completedCases" FROM ${T.runs} WHERE id = $1`, [id]);
}

export function findResults(runId) {
  return query(`SELECT ${RESULT} FROM ${T.results} WHERE run_id = $1 ORDER BY id`, [runId]);
}

export async function deleteRun(id) {
  return (await query(`DELETE FROM ${T.runs} WHERE id = $1 AND status <> 'running' RETURNING id`, [id])).length > 0;
}
