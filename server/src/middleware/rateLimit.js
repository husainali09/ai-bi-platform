import AppError from '../utils/AppError.js';

/**
 * Small in-memory fixed-window rate limiter (per client IP). Enough for a
 * single-process dev/demo server; use a shared store if the API is scaled out.
 */
export default function rateLimit({ windowMs = 60_000, max = 20, name = 'requests' } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip ?? 'unknown';
    let entry = hits.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
      if (hits.size > 10_000) for (const [k, v] of hits) if (now >= v.resetAt) hits.delete(k);
    }
    entry.count++;
    res.setHeader('RateLimit-Limit', max);
    res.setHeader('RateLimit-Remaining', Math.max(0, max - entry.count));
    if (entry.count > max) {
      res.setHeader('Retry-After', Math.ceil((entry.resetAt - now) / 1000));
      return next(new AppError(`Too many ${name}. Try again in a minute.`, 429, 'RATE_LIMITED'));
    }
    next();
  };
}
