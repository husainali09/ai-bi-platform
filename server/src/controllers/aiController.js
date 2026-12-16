import aiConfig, { PROVIDERS } from '../config/ai.js';
import { listProviders } from '../ai/aiService.js';
import * as textToSql from '../services/textToSqlService.js';
import { analyzeQuery } from '../services/analysisService.js';
import { chartForQuery } from '../services/chartService.js';
import AppError from '../utils/AppError.js';
import { parsePaging } from '../utils/paging.js';

export function providers(_req, res) {
  res.json({ defaultProvider: aiConfig.defaultProvider, data: listProviders() });
}

/** The schema context exactly as the models receive it (structure only). */
export async function schema(req, res) {
  const { schema: structure, context } = await textToSql.getSchemaContext({ refresh: req.query.refresh === 'true' });
  res.json({
    schema: structure,
    context,
    contextChars: context.length,
    approxTokens: Math.round(context.length / 3.5),
  });
}

/** Validates the question body shared by /sql (generate only) and /ask (generate + run). */
function parseQuestionBody(body = {}) {
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (question.length < 3) throw AppError.badRequest('"question" is required (at least 3 characters)');
  if (question.length > aiConfig.maxQuestionLength) {
    throw AppError.badRequest(`"question" must be at most ${aiConfig.maxQuestionLength} characters`);
  }
  if (body.provider !== undefined && body.provider !== '' && !PROVIDERS.includes(body.provider)) {
    throw AppError.badRequest(`"provider" must be one of: ${PROVIDERS.join(', ')}`);
  }
  const provider = body.provider || undefined;

  // Optional second round: the user's answer to the model's clarifying question.
  let clarification;
  if (body.clarification !== undefined && body.clarification !== null) {
    const c = body.clarification;
    const answer = typeof c?.answer === 'string' ? c.answer.trim() : '';
    const asked = typeof c?.question === 'string' ? c.question.trim() : '';
    if (!answer) throw AppError.badRequest('"clarification.answer" is required when "clarification" is sent');
    if (answer.length > 500 || asked.length > 500) {
      throw AppError.badRequest('"clarification.question" and "clarification.answer" must be at most 500 characters');
    }
    clarification = { question: asked || undefined, answer };
  }
  return { question, provider, clarification };
}

/** Generate SQL only (not executed). */
export async function generateSql(req, res) {
  res.json(await textToSql.generateSql(parseQuestionBody(req.body ?? {})));
}

/** The full pipeline: generate, validate and run read-only; with "analyze": true also explain the result. */
export async function ask(req, res) {
  const body = req.body ?? {};
  if (body.analyze !== undefined && typeof body.analyze !== 'boolean') throw AppError.badRequest('"analyze" must be true or false');
  res.json(await textToSql.ask({ ...parseQuestionBody(body), ...parsePaging(body), analyze: body.analyze === true }));
}

/**
 * Analyze the result of a query. The SQL is validated and run read-only on the server, so the
 * analysis is always grounded in real query results (rows are never accepted from the client).
 */
export async function analyze(req, res) {
  const body = req.body ?? {};
  const { question, provider } = parseQuestionBody(body);
  if (typeof body.sql !== 'string' || body.sql.trim() === '') throw AppError.badRequest('"sql" is required');
  if (body.params !== undefined && !Array.isArray(body.params)) throw AppError.badRequest('"params" must be an array');
  let parameterMeta = [];
  if (Array.isArray(body.parameterNames)) parameterMeta = body.parameterNames.slice(0, 50).map((n) => ({ name: String(n).slice(0, 60) }));
  res.json(await analyzeQuery({ question, provider, sql: body.sql, params: body.params ?? [], parameterMeta }));
}

/**
 * Recommend a chart for a query. Like /analyze, the SQL runs through the secure pipeline on the
 * server; the model (useAi, default true) only recommends a configuration, which is validated
 * against the result before any points are built. useAi: false uses the rule-based choice only.
 */
export async function chart(req, res) {
  const body = req.body ?? {};
  const { question, provider } = parseQuestionBody(body);
  if (typeof body.sql !== 'string' || body.sql.trim() === '') throw AppError.badRequest('"sql" is required');
  if (body.params !== undefined && !Array.isArray(body.params)) throw AppError.badRequest('"params" must be an array');
  if (body.useAi !== undefined && typeof body.useAi !== 'boolean') throw AppError.badRequest('"useAi" must be true or false');
  res.json(await chartForQuery({ question, provider, sql: body.sql, params: body.params ?? [], useAi: body.useAi !== false }));
}
