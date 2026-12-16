import AppError from './AppError.js';

const toInt = (value, name, { min, max, fallback }) => {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw AppError.badRequest(`Query parameter "${name}" must be an integer between ${min} and ${max}`);
  }
  return n;
};

/** Parses ?limit=&offset= (limit 1-500, default 50; offset >= 0, default 0). */
export function parsePagination(query, { defaultLimit = 50, maxLimit = 500 } = {}) {
  return {
    limit: toInt(query.limit, 'limit', { min: 1, max: maxLimit, fallback: defaultLimit }),
    offset: toInt(query.offset, 'offset', { min: 0, max: Number.MAX_SAFE_INTEGER, fallback: 0 }),
  };
}

/** Parses an optional ?limit= for top-N lists. */
export const parseLimit = (query, { fallback = 10, max = 100 } = {}) =>
  toInt(query.limit, 'limit', { min: 1, max, fallback });

/** Accepts a value only if it is one of the allowed strings. */
export function parseEnum(value, name, allowed) {
  if (value === undefined || value === '') return undefined;
  if (!allowed.includes(value)) {
    throw AppError.badRequest(`Query parameter "${name}" must be one of: ${allowed.join(', ')}`);
  }
  return value;
}

/** Optional free-text id filter such as ?customerId=CUS-0001. */
export function parseId(value, name) {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || !/^[A-Za-z0-9-]{1,20}$/.test(value)) {
    throw AppError.badRequest(`Query parameter "${name}" is not a valid id`);
  }
  return value;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isRealDate = (s) => DATE.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/**
 * Parses ?from=YYYY-MM-DD&to=YYYY-MM-DD (UTC days, both inclusive) or ?year=YYYY.
 * `year` is shorthand for that calendar year and can't be combined with from/to.
 */
export function parseDateRange(query) {
  const { from, to, year } = query;
  if (year !== undefined && year !== '') {
    if (from || to) throw AppError.badRequest('Use either "year" or "from"/"to", not both');
    const y = toInt(year, 'year', { min: 2000, max: 2100 });
    return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
  for (const [name, value] of [['from', from], ['to', to]]) {
    if (value !== undefined && value !== '' && (typeof value !== 'string' || !isRealDate(value))) {
      throw AppError.badRequest(`Query parameter "${name}" must be a date in YYYY-MM-DD format`);
    }
  }
  if (from && to && from > to) throw AppError.badRequest('"from" must not be after "to"');
  return { from: from || undefined, to: to || undefined };
}
