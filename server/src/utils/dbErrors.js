import AppError from './AppError.js';

/**
 * Turns PostgreSQL / connection failures into API errors with a clear status.
 * Returns null for errors that aren't database related.
 */
const CONNECTION_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'ENOENT', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH']);

export function toDatabaseAppError(err) {
  const code = err?.code;
  if (code === 'DB_NOT_CONFIGURED') {
    return new AppError('The database is not configured (DATABASE_URL is missing)', 503, 'DATABASE_NOT_CONFIGURED');
  }
  if (CONNECTION_CODES.has(code) || /^08/.test(code ?? '') || code === '57P01' || code === '53300' ||
      /timeout exceeded when trying to connect|Connection terminated/i.test(err?.message ?? '')) {
    return new AppError('The database is unavailable. Please try again shortly.', 503, 'DATABASE_UNAVAILABLE');
  }
  if (code === '28P01' || code === '28000') {
    return new AppError('The database rejected the configured credentials', 503, 'DATABASE_AUTH_FAILED');
  }
  if (code === '42P01' || code === '3F000') {
    return new AppError('The database schema is missing. Run "npm run db:setup".', 503, 'DATABASE_NOT_MIGRATED');
  }
  if (code === '57014') {
    return new AppError('The database query took too long', 504, 'DATABASE_TIMEOUT');
  }
  return null;
}
