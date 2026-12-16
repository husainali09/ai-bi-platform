import './env.js';

/**
 * Database configuration only: no queries or business logic here.
 * Values come from server/.env (see .env.example).
 */
const SCHEMA_PATTERN = /^[a-z_][a-z0-9_]{0,62}$/;

const toInt = (value, fallback) => {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

const schema = (process.env.DB_SCHEMA || 'bi').trim();
if (!SCHEMA_PATTERN.test(schema)) {
  throw new Error(`DB_SCHEMA "${schema}" is invalid: use lowercase letters, digits and underscores`);
}

const readOnlyRole = (process.env.DB_READONLY_ROLE || 'bi_readonly').trim();
if (!SCHEMA_PATTERN.test(readOnlyRole)) {
  throw new Error(`DB_READONLY_ROLE "${readOnlyRole}" is invalid: use lowercase letters, digits and underscores`);
}

const dbConfig = Object.freeze({
  connectionString: process.env.DATABASE_URL || '',
  /** Every table of this project lives in this schema, so it can share a database safely. */
  schema,
  /** Application data (conversations): kept apart so the AI and the read-only role never see it (migration 004). */
  appSchema: `${schema}_app`,
  poolMax: toInt(process.env.DB_POOL_MAX, 5),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: toInt(process.env.DB_CONNECT_TIMEOUT_MS, 10_000),
  statementTimeoutMillis: toInt(process.env.DB_STATEMENT_TIMEOUT_MS, 15_000),

  /**
   * Executing validated user / AI queries (Step 5). Each query runs in a READ ONLY
   * transaction as the read-only role. By default the app switches to the NOLOGIN role
   * (created by migration 003) with SET LOCAL ROLE. Set DATABASE_READONLY_URL to connect as a
   * separate read-only login role instead (strongest isolation; then no role switch is needed).
   */
  readOnly: Object.freeze({
    connectionString: process.env.DATABASE_READONLY_URL || '',
    role: readOnlyRole,
    queryTimeoutMillis: toInt(process.env.SQL_QUERY_TIMEOUT_MS, 10_000),
    defaultPageSize: toInt(process.env.SQL_DEFAULT_PAGE_SIZE, 100),
    maxPageSize: toInt(process.env.SQL_MAX_PAGE_SIZE, 500),
    /** No page may reach past this row number (offset + page size). */
    maxRows: toInt(process.env.SQL_MAX_ROWS, 10_000),
    maxSqlLength: toInt(process.env.SQL_MAX_LENGTH, 20_000),
  }),
});

export const isDatabaseConfigured = () => Boolean(dbConfig.connectionString);
export default dbConfig;
