import { isProduction } from '../config/env.js';
import { toDatabaseAppError } from '../utils/dbErrors.js';
import AppError from '../utils/AppError.js';

/**
 * Centralized error handler. Every error leaves the API as JSON:
 * { error: { code, message, details?, stack? } }
 */
// eslint-disable-next-line no-unused-vars
export default function errorHandler(err, req, res, _next) {
  const dbError = toDatabaseAppError(err);
  if (dbError) {
    console.error(`[db] ${req.method} ${req.originalUrl}: ${err.code ?? ''} ${err.message}`);
    err = Object.assign(dbError, { stack: err.stack });
  }

  let statusCode = err.statusCode ?? err.status ?? 500;
  let code = err.code ?? 'INTERNAL_ERROR';
  let message = err.message || 'Something went wrong';

  // Malformed JSON bodies rejected by express.json()
  if (err.type === 'entity.parse.failed') {
    statusCode = 400;
    code = 'INVALID_JSON';
    message = 'Request body is not valid JSON';
  }

  if (typeof statusCode !== 'number' || statusCode < 400 || statusCode > 599) statusCode = 500;
  // Raw driver codes (e.g. Postgres "23505") are internal details, not API error codes.
  if (typeof code !== 'string' || !/^[A-Z][A-Z_]+$/.test(code)) code = 'INTERNAL_ERROR';

  // Expected failures (AppError: DB down, AI provider errors, ...) carry a safe message.
  // Unexpected ones are logged with their stack and hidden in production.
  const unexpected = statusCode >= 500 && !(err instanceof AppError);
  if (unexpected) {
    console.error(`[error] ${req.method} ${req.originalUrl}`, err);
    if (isProduction) message = 'Internal server error';
  } else if (statusCode >= 500 && !dbError) {
    console.warn(`[warn] ${req.method} ${req.originalUrl}: ${code} ${message}`);
  }

  const body = { error: { code, message } };
  if (err.details !== undefined) body.error.details = err.details;
  if (!isProduction && unexpected && err.stack) body.error.stack = err.stack;

  res.status(statusCode).json(body);
}
