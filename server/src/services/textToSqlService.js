import { generateStructured } from '../ai/aiService.js';
import { buildSchemaContext } from '../ai/context/schemaContext.js';
import { SqlGenerationSchema, buildSystemPrompt, buildUserPrompt } from '../ai/prompts/textToSql.js';
import { inspectSql } from '../ai/sqlInspection.js';
import { getSchema } from './schemaService.js';
import * as sqlExecution from './sqlExecutionService.js';
import { analyzeQuery } from './analysisService.js';
import { completeResult, ruleVisualization } from './chartService.js';
import AppError from '../utils/AppError.js';

/**
 * Natural language -> parameterized SQL, from the chosen provider.
 * The whole schema context is sent: it is ~2.5k tokens for this database, and a partial
 * schema would make joins and business definitions less reliable.
 * generateSql() only generates. ask() is the full pipeline: generate -> validate -> execute read-only.
 */
export async function getSchemaContext({ refresh = false } = {}) {
  const schema = await getSchema({ refresh });
  const context = buildSchemaContext(schema);
  return { schema, context };
}

/**
 * @param {{ question: string, provider?: string, clarification?: { question?: string, answer: string } }} input
 */
export async function generateSql({ question, provider, clarification, conversation, failedAttempts, schemaContext }) {
  // Step 10: the workflow passes the schema context it retrieved; otherwise it is loaded here.
  const context = schemaContext ?? (await getSchemaContext()).context;
  const result = await generateStructured({
    provider,
    system: buildSystemPrompt(context),
    prompt: buildUserPrompt(question, { clarification, conversation, failedAttempts }),
    schema: SqlGenerationSchema,
  });
  const out = result.data;

  const sql = out.sql.trim().replace(/;\s*$/, '');
  let status = out.status;
  const warnings = [];
  if (status === 'ready' && !sql) {
    status = 'needs_clarification';
    warnings.push('The model marked the question as ready but returned no SQL.');
  }
  if (status === 'unanswerable' && sql) warnings.push('The model marked the question as unanswerable but returned SQL.');

  const inspection = sql ? inspectSql(sql, out.parameters) : { parameters: [], features: [], warnings: [] };
  const hasSql = Boolean(sql) && status !== 'unanswerable';

  return {
    question,
    clarification: clarification ?? null,
    provider: result.provider,
    model: result.model,
    status,
    sql: hasSql ? sql : '',
    parameters: hasSql ? inspection.parameters : [],
    explanation: out.explanation,
    expectedResult: hasSql
      ? { shape: out.resultShape, columns: out.resultColumns, rows: out.expectedRows }
      : { shape: 'none', columns: [], rows: '' },
    features: hasSql ? inspection.features : [],
    tablesUsed: hasSql ? out.tablesUsed : [],
    assumptions: out.assumptions,
    clarifyingQuestion: status === 'needs_clarification' ? out.clarifyingQuestion || null : null,
    suggestedQuestions: out.suggestedQuestions,
    warnings: [...warnings, ...(hasSql ? inspection.warnings : [])],
    executed: false,
    usage: result.usage,
    latencyMs: result.latencyMs,
  };
}

/**
 * The full Text-to-SQL pipeline: generate SQL, validate it, and run it read-only.
 * The model's SQL gets no special trust: it goes through the same validator as any client SQL.
 * Problems with the generated SQL (rejected by validation, failed or timed out in the database)
 * are reported in `execution` instead of failing the request, so the user still sees the SQL.
 */
export async function ask({ question, provider, clarification, page, pageSize, analyze = false, conversation }) {
  const generation = await generateSql({ question, provider, clarification, conversation });
  const response = (execution, validation = null) => ({ ...generation, executed: execution.status === 'success', validation, execution });

  if (generation.status !== 'ready' || !generation.sql) {
    const reason = generation.status === 'needs_clarification'
      ? 'The question needs clarification before a query is run'
      : 'The question cannot be answered from this database';
    return response({ status: 'skipped', reason });
  }

  const params = generation.parameters.map((p) => p.value);
  const validation = await sqlExecution.validate({ sql: generation.sql, params });
  const validationSummary = { valid: validation.valid, errors: validation.errors, tables: validation.tables ?? [], functions: validation.functions ?? [] };
  if (!validation.valid) {
    return response({ status: 'rejected', reason: 'The generated SQL failed validation and was not executed', errors: validation.errors }, validationSummary);
  }

  let execution;
  try {
    execution = await sqlExecution.execute({ sql: generation.sql, params, page, pageSize });
  } catch (err) {
    if (err instanceof AppError && ['SQL_EXECUTION_ERROR', 'QUERY_TIMEOUT', 'QUERY_NOT_PERMITTED', 'QUERY_TOO_COMPLEX', 'SQL_VALIDATION_FAILED'].includes(err.code)) {
      return response({ status: 'failed', error: { code: err.code, message: err.message, details: err.details } }, validationSummary);
    }
    throw err;
  }
  if (!analyze) {
    return { ...response(execution, validationSummary), visualization: await rulesChart({ question, sql: generation.sql, params, execution }) };
  }

  // Step 6: explain the result. An analysis failure (e.g. provider rate limit) keeps the data visible.
  let analysis;
  try {
    analysis = await analyzeQuery({
      question, sql: generation.sql, params, parameterMeta: generation.parameters, provider, execution,
    });
  } catch (err) {
    if (!(err instanceof AppError) || err.statusCode >= 500 && !/^AI_/.test(err.code)) throw err;
    analysis = { status: 'failed', error: { code: err.code, message: err.message } };
  }
  // Step 7: the chart the analysis recommended (validated), else a rule-based one.
  const visualization = analysis.status === 'failed' || analysis.visualization === undefined
    ? await rulesChart({ question, sql: generation.sql, params, execution })
    : analysis.visualization;
  return { ...response(execution, validationSummary), analysis, visualization };
}

/** A rule-based chart for the whole result (no model call). A chart problem never fails the request. */
async function rulesChart({ question, sql, params, execution }) {
  if (!execution.rowCount && execution.page.number === 1) return null;
  try {
    return ruleVisualization({ question, result: await completeResult({ sql, params, execution }) });
  } catch {
    return null;
  }
}
