import AppError from './AppError.js';

/** Optional page / pageSize (positive integers). Limits are applied by the service. */
export function parsePaging(body = {}) {
  const out = {};
  for (const key of ['page', 'pageSize']) {
    if (body[key] === undefined || body[key] === null) continue;
    const n = Number(body[key]);
    if (!Number.isInteger(n) || n < 1) throw AppError.badRequest(`"${key}" must be a positive integer`);
    out[key] = n;
  }
  return out;
}
