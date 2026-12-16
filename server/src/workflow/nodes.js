import { contextEvidence, queriesForSql, referencedResultTurn } from '../agent/context.js';
import { allowedNumbers, findUngroundedNumbers } from '../analysis/grounding.js';
import { chartOfType, resolveVisualization } from '../charts/chartConfig.js';
import AppError from '../utils/AppError.js';
import { buildResponse, workflowSummary } from './respond.js';
import { WORKFLOW_LIMITS } from './state.js';

/**
 * Nodes of the BI workflow (Step 10). Each node takes the shared state and returns the fields it
 * changes. The services they call come in as `deps` (see deps.js), so tests can run the whole
 * graph with stubs and no model or database.
 *
 * Errors from SQL itself (rejected by the validator, failed in the database) are recorded in the
 * state and routed (regenerate or report). Model or database outages are thrown: the run stops and
 * nothing is stored.
 */

/** Database errors caused by the query itself: worth regenerating the SQL. */
export const SQL_ERROR_CODES = ['SQL_EXECUTION_ERROR', 'QUERY_TIMEOUT', 'QUERY_NOT_PERMITTED', 'QUERY_TOO_COMPLEX', 'SQL_VALIDATION_FAILED'];

const params = (s) => s.parameters.map((p) => p.value);
const aiCall = (s, step, r) => ({
  runId: s.runId, step, provider: r.provider, model: r.model, latencyMs: r.latencyMs,
  inputTokens: r.usage?.inputTokens ?? 0, outputTokens: r.usage?.outputTokens ?? 0,
});
const isAiError = (err) => err instanceof AppError && /^AI_/.test(err.code ?? '');

/** Adds a trace entry ({ node, ms, outcome }) to whatever the node returns. */
function traced(name, fn) {
  return async (state) => {
    const started = Date.now();
    const { outcome, ...update } = await fn(state);
    return { ...update, trace: [{ runId: state.runId, node: name, ms: Date.now() - started, outcome }] };
  };
}

export function createNodes(deps, limits = WORKFLOW_LIMITS) {
  /** 1. Question understanding: intent, the self-contained question, and which earlier turns it uses. */
  const understand = traced('understand', async (s) => {
    if (s.mode !== 'conversation' || !s.turns.length) {
      return { action: 'query', standaloneQuestion: s.message, outcome: 'query (no earlier turns)' };
    }
    const r = await deps.route({ turns: s.turns, message: s.message, dataRange: s.dataRange, provider: s.provider });
    const d = r.data;
    const contextTurns = d.contextTurns.filter((n) => s.turns.some((t) => t.turn === n));
    const update = {
      action: d.action,
      standaloneQuestion: d.standaloneQuestion.trim() || s.message,
      interpretation: d.interpretation,
      contextTurns,
      answer: d.answer,
      chartType: d.chartType,
      clarifyingQuestion: d.clarifyingQuestion,
      options: d.options,
      aiCalls: [aiCall(s, 'route', r)],
    };
    if (d.action === 'rechart') {
      const ref = referencedResultTurn(s.turns, contextTurns);
      if (ref) Object.assign(update, { sqlSource: 'earlier_turn', sourceTurn: ref.turn, sql: ref.sql, parameters: ref.parameters });
      else update.action = 'query'; // nothing to re-chart: run a query instead
    }
    if (d.action === 'answer_from_context') update.sourceTurn = referencedResultTurn(s.turns, contextTurns)?.turn ?? null;
    return { ...update, outcome: update.action };
  });

  /** An answer read from earlier results must only quote numbers that are in them. */
  const checkAnswer = traced('checkAnswer', async (s) => {
    const evidence = contextEvidence(s.turns);
    const allowed = allowedNumbers({ rows: evidence.rows, question: s.message, texts: evidence.texts });
    const untraced = findUngroundedNumbers(s.answer, allowed);
    if (untraced.length && s.standaloneQuestion) {
      return {
        action: 'query',
        fallback: `The first answer quoted ${untraced.join(', ')}, which is not in the earlier results, so a new query was run.`,
        outcome: 'untraced numbers: new query',
      };
    }
    return { grounding: { verified: untraced.length === 0, unverifiedNumbers: untraced }, outcome: 'grounded' };
  });

  /** 2. Schema retrieval: the schema description the models may see (no credentials, no rows). */
  const retrieveSchema = traced('retrieveSchema', async () => {
    const { schema, context } = await deps.getSchemaContext();
    return {
      schema: { context, tables: schema.tables?.length ?? 0, views: schema.views?.length ?? 0, chars: context.length },
      outcome: `${schema.tables?.length ?? 0} tables, ${schema.views?.length ?? 0} views`,
    };
  });

  /** 3. SQL generation; on a retry the model sees its failed queries and their errors. */
  const generateSql = traced('generateSql', async (s) => {
    const g = await deps.generateSql({
      question: s.standaloneQuestion,
      provider: s.provider ?? undefined,
      conversation: s.mode === 'conversation' ? queriesForSql(s.turns, s.contextTurns) : [],
      failedAttempts: s.failedAttempts,
      schemaContext: s.schema?.context,
    });
    const attempt = s.sqlAttempts + 1;
    return {
      generation: g,
      sql: g.sql,
      parameters: g.parameters,
      sqlSource: 'generated',
      sqlAttempts: attempt,
      validation: null,
      execution: null,
      aiCalls: [aiCall(s, attempt > 1 ? `sql (retry ${attempt - 1})` : 'sql', g)],
      outcome: `${g.status}${attempt > 1 ? ` (attempt ${attempt})` : ''}`,
    };
  });

  /** 4. SQL validation: parse tree, SELECT only, permitted tables, columns and functions. */
  const validateSql = traced('validateSql', async (s) => {
    const v = await deps.validate({ sql: s.sql, params: params(s) });
    const validation = { valid: v.valid, errors: v.errors, tables: v.tables ?? [], functions: v.functions ?? [] };
    if (v.valid) return { validation, outcome: 'valid' };
    const failed = s.sqlSource === 'generated'
      ? { failedAttempts: [...s.failedAttempts, { stage: 'validation', sql: s.sql, errors: v.errors.map((e) => `${e.code}: ${e.message}`) }] }
      : {};
    return { validation, ...failed, outcome: `rejected: ${v.errors[0]?.code ?? 'invalid'}` };
  });

  /** 5. Query execution: read-only transaction, restricted role, timeout, row limit. */
  const executeSql = traced('executeSql', async (s) => {
    try {
      const execution = await deps.execute({ sql: s.sql, params: params(s), pageSize: limits.previewRows });
      return { execution, outcome: `${execution.rowCount} rows` };
    } catch (err) {
      if (!(err instanceof AppError) || !SQL_ERROR_CODES.includes(err.code)) throw err;
      const execution = { status: 'failed', error: { code: err.code, message: err.message, details: err.details } };
      const failed = s.sqlSource === 'generated'
        ? { failedAttempts: [...s.failedAttempts, { stage: 'execution', sql: s.sql, errors: [`${err.code}: ${err.message}`] }] }
        : {};
      return { execution, ...failed, outcome: `failed: ${err.code}` };
    }
  });

  /** 6. Data analysis, grounded in the result (step 6). Its failure keeps the data and the run going. */
  const analyzeResults = traced('analyzeResults', async (s) => {
    try {
      const a = await deps.analyze({
        question: s.standaloneQuestion, sql: s.sql, params: params(s), parameterMeta: s.parameters,
        provider: s.provider ?? undefined, execution: s.execution,
      });
      return { analysis: a, ...(a.model ? { aiCalls: [aiCall(s, 'analysis', a)] } : {}), outcome: a.status };
    } catch (err) {
      if (!isAiError(err)) throw err;
      return { analysis: { status: 'failed', error: { code: err.code, message: err.message } }, outcome: `failed: ${err.code}` };
    }
  });

  /** 7. Chart generation: the requested type for a re-chart, else the analysis's validated chart or the rules. */
  const generateChart = traced('generateChart', async (s) => {
    if (!s.execution?.rowCount) return { visualization: null, outcome: 'no rows' };
    if (s.action === 'rechart') {
      const result = await deps.completeResult({ sql: s.sql, params: params(s) });
      const type = s.chartType === 'none' ? 'table' : s.chartType;
      const wanted = chartOfType(result, type, s.standaloneQuestion);
      if (wanted.valid) return { visualization: wanted.visualization, chartErrors: [], outcome: `${type} (requested)` };
      const fb = resolveVisualization({ result, question: s.standaloneQuestion });
      return {
        visualization: fb ? { ...fb, rowsCharted: result.rowCount, truncated: false } : null,
        chartErrors: wanted.errors,
        outcome: `${type} rejected, ${fb?.config.type ?? 'none'} instead`,
      };
    }
    const a = s.analysis;
    if (a && a.status !== 'failed' && a.visualization !== undefined) {
      return { visualization: a.visualization, outcome: a.visualization ? `${a.visualization.config.type} (${a.visualization.source})` : 'none' };
    }
    try {
      const v = deps.ruleVisualization({ question: s.standaloneQuestion, result: await deps.completeResult({ sql: s.sql, params: params(s), execution: s.execution }) });
      return { visualization: v, outcome: v ? `${v.config.type} (rules)` : 'none' };
    } catch {
      return { visualization: null, outcome: 'chart unavailable' };
    }
  });

  /** 8. Response generation: the reply text and everything stored with it. */
  const respond = traced('respond', async (s) => {
    const response = buildResponse(s);
    return { response, outcome: response.kind };
  });

  return { understand, checkAnswer, retrieveSchema, generateSql, validateSql, executeSql, analyzeResults, generateChart, respond };
}

/** The reply with the run's summary (path, attempts, timings) and model calls attached. */
export function finalReply(state) {
  const r = state.response;
  return {
    ...r,
    payload: {
      ...r.payload,
      steps: state.aiCalls.map(({ step, provider, model, latencyMs, inputTokens, outputTokens }) => ({ step, provider, model, latencyMs, inputTokens, outputTokens })),
      workflow: workflowSummary(state),
    },
  };
}
