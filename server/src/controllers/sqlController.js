import * as sqlExecution from '../services/sqlExecutionService.js';
import AppError from '../utils/AppError.js';
import { parsePaging } from '../utils/paging.js';

/**
 * SQL validation and execution. Every query is validated before it reaches the database
 * and runs read-only; see services/sqlExecutionService.js.
 */

function parseSqlBody(body = {}) {
  if (typeof body.sql !== 'string' || body.sql.trim() === '') throw AppError.badRequest('"sql" is required');
  if (body.params !== undefined && !Array.isArray(body.params)) throw AppError.badRequest('"params" must be an array');
  return { sql: body.sql, params: body.params ?? [] };
}

/** Validate only: always 200, with { valid, errors, ... }. */
export async function validate(req, res) {
  const result = await sqlExecution.validate(parseSqlBody(req.body ?? {}));
  res.json(result);
}

/** Validate, then run read-only. Rejected SQL -> 422 SQL_VALIDATION_FAILED. */
export async function execute(req, res) {
  const body = req.body ?? {};
  res.json(await sqlExecution.execute({ ...parseSqlBody(body), ...parsePaging(body) }));
}
