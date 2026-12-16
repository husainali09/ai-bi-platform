import pg from 'pg';
import dbConfig from '../config/database.js';
import { getPool } from './pool.js';

/**
 * Runs ONE already-validated SELECT with the least privilege the database offers:
 *
 *   BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY   -- no writes, consistent snapshot for paging
 *   SET LOCAL ROLE bi_readonly                         -- SELECT on the bi tables/views only
 *   SET LOCAL statement_timeout / lock_timeout / idle_in_transaction_session_timeout
 *   SET LOCAL search_path = <schema>, pg_catalog
 *   <query, sent as a parameterized statement>
 *   ROLLBACK                                           -- always; nothing is ever committed
 *
 * With DATABASE_READONLY_URL set, a separate pool connects as a read-only login role instead,
 * and the SET ROLE step is skipped. All settings are transaction-local, so a pooled connection
 * returns to its normal state afterwards.
 */
const cfg = dbConfig.readOnly;
let readOnlyPool;

function getReadOnlyPool() {
  if (!cfg.connectionString) return getPool();
  readOnlyPool ??= new pg.Pool({
    connectionString: cfg.connectionString,
    max: Math.min(dbConfig.poolMax, 5),
    idleTimeoutMillis: dbConfig.idleTimeoutMillis,
    connectionTimeoutMillis: dbConfig.connectionTimeoutMillis,
    application_name: 'ai-bi-platform-readonly',
    options: `-c search_path=${dbConfig.schema},pg_catalog -c TimeZone=UTC -c default_transaction_read_only=on`,
  });
  readOnlyPool.on('error', (err) => console.error('[db:readonly] idle client error:', err.message));
  return readOnlyPool;
}

const SETUP_SQL = [
  'BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY',
  ...(cfg.connectionString ? [] : [`SET LOCAL ROLE ${pg.escapeIdentifier(cfg.role)}`]),
  `SET LOCAL statement_timeout = ${Number(cfg.queryTimeoutMillis)}`,
  `SET LOCAL lock_timeout = ${Math.min(2_000, Number(cfg.queryTimeoutMillis))}`,
  `SET LOCAL idle_in_transaction_session_timeout = ${Number(cfg.queryTimeoutMillis) + 5_000}`,
  `SET LOCAL search_path = ${pg.escapeIdentifier(dbConfig.schema)}, pg_catalog`,
].join(';\n');

/**
 * @param {string} text  validated SQL; must contain only the statement (it is sent as-is)
 * @param {unknown[]} values  parameter values for $1..$n
 * @returns {Promise<{ fields: import('pg').FieldDef[], rows: unknown[][] }>}
 */
export async function runReadOnlyQuery(text, values) {
  const client = await getReadOnlyPool().connect();
  let broken = false;
  try {
    // One round trip for the whole setup. This string is built only from config values
    // (validated role/schema names and integers), never from request input.
    await client.query(SETUP_SQL);

    // rowMode 'array': results keep duplicate column names apart. Passing values always uses the
    // extended protocol, which by itself refuses more than one statement.
    const result = await client.query({ text, values, rowMode: 'array' });
    return { fields: result.fields, rows: result.rows };
  } catch (err) {
    broken = !err.code || /^08/.test(err.code); // connection-level failure: don't reuse the client
    throw err;
  } finally {
    await client.query('ROLLBACK').catch(() => {
      broken = true;
    });
    client.release(broken ? true : undefined);
  }
}

export async function closeReadOnlyPool() {
  if (readOnlyPool) {
    const p = readOnlyPool;
    readOnlyPool = undefined;
    await p.end();
  }
}
