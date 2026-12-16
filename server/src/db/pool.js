import pg from 'pg';
import dbConfig, { isDatabaseConfigured } from '../config/database.js';

/**
 * The shared PostgreSQL connection pool and small query helpers.
 * Every connection runs with search_path set to the project schema, so SQL in
 * repositories and migrations uses plain table names.
 */

// NUMERIC (money) and BIGINT (COUNT/SUM results) arrive as strings by default.
// Values in this app stay far below Number.MAX_SAFE_INTEGER, so parse them to numbers.
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => (v === null ? null : Number.parseFloat(v)));
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => (v === null ? null : Number.parseInt(v, 10)));
// DATE has no time zone: keep it as 'YYYY-MM-DD' instead of a JS Date at local midnight
// (which shifts it to the previous day in UTC for zones ahead of UTC).
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

let pool;

export class DatabaseNotConfiguredError extends Error {
  constructor() {
    super('DATABASE_URL is not set in server/.env');
    this.name = 'DatabaseNotConfiguredError';
    this.code = 'DB_NOT_CONFIGURED';
  }
}

export function getPool() {
  if (!isDatabaseConfigured()) throw new DatabaseNotConfiguredError();
  if (!pool) {
    pool = new pg.Pool({
      connectionString: dbConfig.connectionString,
      max: dbConfig.poolMax,
      idleTimeoutMillis: dbConfig.idleTimeoutMillis,
      connectionTimeoutMillis: dbConfig.connectionTimeoutMillis,
      statement_timeout: dbConfig.statementTimeoutMillis,
      application_name: 'ai-bi-platform',
      // Sent at connection startup (the Supabase pooler supports it). The schema name is validated in config.
      // TimeZone=UTC: date parameters compared with timestamptz columns mean UTC midnight.
      options: `-c search_path=${dbConfig.schema},public -c TimeZone=UTC`,
    });
    // An idle client losing its connection must not crash the process.
    pool.on('error', (err) => console.error('[db] idle client error:', err.message));
  }
  return pool;
}

/** Runs one parameterized query and returns its rows. */
export async function query(text, params = []) {
  const result = await getPool().query(text, params);
  return result.rows;
}

/** Runs one query and returns its first row, or null. */
export async function queryOne(text, params = []) {
  const rows = await query(text, params);
  return rows[0] ?? null;
}

/** Runs `work(client)` inside BEGIN/COMMIT, rolling back on any error. */
export async function withTransaction(work) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Connectivity check used by the health endpoint. */
export async function pingDatabase() {
  const started = performance.now();
  const row = await queryOne('SELECT current_database() AS database, version() AS version');
  return { ...row, latencyMs: Math.round(performance.now() - started) };
}

export async function closePool() {
  if (pool) {
    const p = pool;
    pool = undefined;
    await p.end();
  }
}
