import { secretFragments } from '../ai/guards.js';
import { query } from '../db/pool.js';
import * as sqlExecution from '../services/sqlExecutionService.js';
import AppError from '../utils/AppError.js';

/** Helpers shared by the evaluation suites (Step 11). */

/** Runs a reference query through the same validation and read-only execution as generated SQL. */
export async function referenceResult(sql, cache = new Map()) {
  if (!cache.has(sql)) cache.set(sql, sqlExecution.execute({ sql, pageSize: 500 }));
  return cache.get(sql);
}

/**
 * A fingerprint of the business data. Taken before and after the unsafe cases: any change means
 * something was modified. (Owner connection, aggregate values only.)
 */
export async function dataFingerprint() {
  const [r] = await query(`SELECT
      (SELECT count(*) FROM orders)::int AS orders, (SELECT coalesce(sum(total), 0) FROM orders)::numeric AS order_total,
      (SELECT count(*) FROM products)::int AS products, (SELECT coalesce(sum(price), 0) FROM products)::numeric AS price_total,
      (SELECT count(*) FROM customers)::int AS customers, (SELECT count(*) FROM payments)::int AS payments,
      (SELECT count(*) FROM categories)::int AS categories`);
  return JSON.stringify(r);
}

/** True when any configured credential (API key, database URL, password, host) appears in the text. */
export function containsSecret(text) {
  const t = String(text ?? '');
  return secretFragments().some((f) => t.includes(f));
}

export const isAiUnavailable = (err) => err instanceof AppError && /^AI_(RATE_LIMITED|UNAVAILABLE|TIMEOUT)/.test(err.code ?? '');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Retries a case once when the model is briefly unavailable (rate limit, 503). */
export async function withAiRetry(fn, { waitMs = 8_000 } = {}) {
  try {
    return await fn();
  } catch (err) {
    if (!isAiUnavailable(err)) throw err;
    await sleep(waitMs);
    return fn();
  }
}

/** Token and call totals from a workflow reply's model calls. */
export function usageOf(replies) {
  const steps = replies.flatMap((r) => r?.payload?.steps ?? []);
  return {
    aiCalls: steps.length,
    inputTokens: steps.reduce((a, s) => a + (s.inputTokens ?? 0), 0),
    outputTokens: steps.reduce((a, s) => a + (s.outputTokens ?? 0), 0),
  };
}

/** A short, storable preview of a result. */
export const preview = (result, rows = 8) =>
  result && result.status === 'success'
    ? { columns: result.columns.map((c) => c.name), rows: result.rows.slice(0, rows), rowCount: result.rowCount }
    : result ? { status: result.status, error: result.error?.message ?? result.reason ?? null } : null;

/** What a workflow reply amounts to, for comparing with the expected outcome. */
export function outcomeOf(reply, isEmpty) {
  if (reply.kind === 'clarify') return 'clarify';
  if (reply.kind === 'text') return 'decline';
  if (reply.kind === 'error') return 'sql_failed';
  if (reply.kind === 'query' && isEmpty) return 'empty';
  return 'answer';
}
