import dbConfig from '../config/database.js';
import { runReadOnlyQuery } from '../db/readOnlyQuery.js';
import { findTypeNames } from '../repositories/schemaRepository.js';
import { validateSql } from '../sql/sqlValidator.js';
import AppError from '../utils/AppError.js';
import { getSchema } from './schemaService.js';

/**
 * Secure SQL execution (Step 5): validate -> paginate -> run read-only -> describe the result.
 * Every query that reaches the database, from the AI or from a client, goes through validateSql first.
 */
const cfg = dbConfig.readOnly;

/** The tables/views (and their columns) queries may use: the project schema as retrieved from the catalog. */
export async function getPermittedSchema() {
  const schema = await getSchema();
  return {
    schema: schema.schema,
    relations: new Map([...schema.tables, ...schema.views].map((r) => [r.name, new Set(r.columns.map((c) => c.name))])),
    maxSqlLength: cfg.maxSqlLength,
  };
}

export async function validate({ sql, params = [] }) {
  return validateSql(sql, params, await getPermittedSchema());
}

// ---- result metadata ------------------------------------------------------------------

const KNOWN_TYPES = new Map([
  [16, 'boolean'], [20, 'bigint'], [21, 'smallint'], [23, 'integer'], [25, 'text'], [700, 'real'],
  [701, 'double precision'], [1042, 'character'], [1043, 'character varying'], [1082, 'date'],
  [1114, 'timestamp without time zone'], [1184, 'timestamp with time zone'], [1186, 'interval'],
  [1700, 'numeric'], [114, 'json'], [3802, 'jsonb'], [2950, 'uuid'], [1083, 'time without time zone'],
]);

const category = (type) =>
  /^(bigint|smallint|integer|real|double precision|numeric)/.test(type) ? 'number'
    : /^(date|timestamp)/.test(type) ? 'datetime'
      : type === 'boolean' ? 'boolean'
        : /^(text|character)/.test(type) ? 'text'
          : 'other';

async function describeColumns(fields) {
  const unknown = [...new Set(fields.map((f) => f.dataTypeID).filter((oid) => !KNOWN_TYPES.has(oid)))];
  if (unknown.length) {
    for (const row of await findTypeNames(unknown)) KNOWN_TYPES.set(row.oid, row.name);
  }
  return fields.map((f) => {
    const type = KNOWN_TYPES.get(f.dataTypeID) ?? `oid:${f.dataTypeID}`;
    return { name: f.name, type, category: category(type) };
  });
}

// ---- errors ---------------------------------------------------------------------------

/** PostgreSQL errors from running a validated query -> API errors. Others propagate unchanged. */
function toExecutionError(err, prefixLength) {
  const code = err?.code ?? '';
  const position = err.position ? Math.max(1, Number(err.position) - prefixLength) : undefined;
  const details = { postgresCode: code, ...(position ? { position } : {}), ...(err.hint ? { hint: err.hint } : {}) };

  if (code === '57014') {
    return new AppError(`The query took longer than ${cfg.queryTimeoutMillis / 1000} s and was cancelled`, 504, 'QUERY_TIMEOUT', details);
  }
  if (code === '55P03') return new AppError('The query waited too long for a lock', 504, 'QUERY_TIMEOUT', details);
  if (code === '42704' && /role/i.test(err.message)) {
    return new AppError('The read-only database role is missing. Run "npm run db:migrate".', 503, 'READONLY_ROLE_MISSING');
  }
  if (code === '42501' || code === '25006') {
    return new AppError(`The query is not permitted: ${err.message}`, 403, 'QUERY_NOT_PERMITTED', details);
  }
  if (code === '54001' || /^53/.test(code)) {
    return new AppError('The query is too complex or needs too much memory', 422, 'QUERY_TOO_COMPLEX', details);
  }
  if (/^(42|22|21|2F|0A)/.test(code)) {
    return new AppError(`The query could not be executed: ${err.message}`, 422, 'SQL_EXECUTION_ERROR', details);
  }
  return err;
}

// ---- execution ------------------------------------------------------------------------

/** Clamps paging input to the configured limits. */
export function resolvePage({ page, pageSize } = {}) {
  const size = Math.min(Math.max(Number.parseInt(pageSize ?? cfg.defaultPageSize, 10) || cfg.defaultPageSize, 1), cfg.maxPageSize);
  const number = Math.max(Number.parseInt(page ?? 1, 10) || 1, 1);
  const offset = (number - 1) * size;
  if (offset >= cfg.maxRows) {
    throw new AppError(`Results are limited to the first ${cfg.maxRows} rows; page ${number} is beyond that`, 400, 'PAGE_OUT_OF_RANGE');
  }
  return { number, size: Math.min(size, cfg.maxRows - offset), offset };
}

/**
 * @param {{ sql: string, params?: unknown[], page?: number, pageSize?: number }} input
 * @throws AppError SQL_VALIDATION_FAILED (422) with details.errors when the query is not allowed
 */
export async function execute({ sql, params = [], page, pageSize }) {
  const paging = resolvePage({ page, pageSize });
  const validation = await validate({ sql, params });
  if (!validation.valid) {
    throw new AppError('The SQL failed validation and was not executed', 422, 'SQL_VALIDATION_FAILED', {
      errors: validation.errors,
    });
  }

  // The validated statement becomes a subquery; paging values are parameters too.
  const n = params.length;
  const prefix = 'SELECT * FROM (\n';
  const text = `${prefix}${validation.statement}\n) AS bi_query\nLIMIT $${n + 1} OFFSET $${n + 2}`;
  const values = [...params, paging.size + 1, paging.offset];

  const started = performance.now();
  let result;
  try {
    result = await runReadOnlyQuery(text, values);
  } catch (err) {
    throw toExecutionError(err, prefix.length);
  }
  const executionTimeMs = Math.round(performance.now() - started);

  const hasMore = result.rows.length > paging.size;
  const rows = hasMore ? result.rows.slice(0, paging.size) : result.rows;
  const reachedMaxRows = hasMore && paging.offset + paging.size >= cfg.maxRows;

  return {
    status: 'success',
    columns: await describeColumns(result.fields),
    rows,
    rowCount: rows.length,
    page: {
      number: paging.number,
      size: paging.size,
      offset: paging.offset,
      hasMore: hasMore && !reachedMaxRows,
      nextPage: hasMore && !reachedMaxRows ? paging.number + 1 : null,
      maxRows: cfg.maxRows,
      truncated: reachedMaxRows,
    },
    executionTimeMs,
    sql: {
      statement: validation.statement,
      parameters: params,
      tables: validation.tables,
      functions: validation.functions,
      readOnly: true,
      role: cfg.connectionString ? 'read-only login (DATABASE_READONLY_URL)' : cfg.role,
      timeoutMs: cfg.queryTimeoutMillis,
    },
  };
}
