import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateSql } from '../src/sql/sqlValidator.js';

/** The real bi schema (tables, views and their columns), exported from GET /api/ai/schema. */
const fixture = JSON.parse(readFileSync(new URL('./fixtures.permittedSchema.json', import.meta.url), 'utf8'));
const permitted = {
  schema: fixture.schema,
  relations: new Map(Object.entries(fixture.relations).map(([name, cols]) => [name, new Set(cols)])),
};

const check = (sql, params = []) => validateSql(sql, params, permitted);
const codes = (r) => r.errors.map((e) => e.code);

async function rejects(sql, code, params = []) {
  const r = await check(sql, params);
  assert.equal(r.valid, false, `expected rejection: ${sql}`);
  assert.ok(codes(r).includes(code), `expected ${code}, got ${JSON.stringify(r.errors)}`);
  return r;
}

async function accepts(sql, params = []) {
  const r = await check(sql, params);
  assert.deepEqual(r.errors, [], `expected acceptance: ${sql}`);
  assert.equal(r.valid, true);
  return r;
}

describe('accepted queries', () => {
  test('aggregate with date parameters', async () => {
    const r = await accepts(
      `SELECT round(sum(total), 2) AS net_revenue FROM bi.order_facts
       WHERE is_revenue AND order_date >= $1::date AND order_date < $2::date`,
      ['2025-01-01', '2026-01-01'],
    );
    assert.deepEqual(r.tables, ['bi.order_facts']);
    assert.equal(r.parameterCount, 2);
  });

  test('joins, group by, having, order by, limit parameter', () =>
    accepts(
      `SELECT c.region, count(DISTINCT o.id) AS orders, round(sum(oi.line_total), 2) AS revenue
       FROM bi.orders AS o
       JOIN bi.customers AS c ON c.id = o.customer_id
       LEFT JOIN bi.order_items oi ON oi.order_id = o.id
       WHERE o.status <> 'cancelled'
       GROUP BY c.region
       HAVING sum(oi.line_total) > $1::numeric
       ORDER BY revenue DESC
       LIMIT $2::integer`,
      [1000, 5],
    ));

  test('CTE, window function, lag and nullif', () =>
    accepts(`WITH monthly AS (
               SELECT order_month, sum(total) AS revenue FROM bi.order_facts WHERE is_revenue GROUP BY order_month
             )
             SELECT order_month, revenue,
                    round((revenue - lag(revenue) OVER (ORDER BY order_month)) / nullif(lag(revenue) OVER (ORDER BY order_month), 0) * 100, 2) AS growth_pct
             FROM monthly ORDER BY order_month`));

  test('subqueries, IN / NOT IN, EXISTS, UNION', () =>
    accepts(`SELECT c.id FROM bi.customers c
             WHERE c.id IN (SELECT customer_id FROM bi.sales_line_facts WHERE category_name = $1::text)
               AND NOT EXISTS (SELECT 1 FROM bi.orders o WHERE o.customer_id = c.id AND o.status = 'refunded')
             UNION
             SELECT customer_id FROM bi.orders WHERE total > 1000`, ['Electronics']));

  test('date functions, EXTRACT, AT TIME ZONE, generate_series, CASE, COALESCE', () =>
    accepts(`SELECT d::date AS day, coalesce(sum(f.total), 0) AS revenue,
                    extract(dow FROM d) AS weekday,
                    CASE WHEN count(f.order_id) > 10 THEN 'busy' ELSE 'quiet' END AS level
             FROM generate_series($1::date, $2::date, interval '1 day') AS d
             LEFT JOIN bi.order_facts f ON date_trunc('day', f.order_date AT TIME ZONE 'UTC') = d
             GROUP BY d ORDER BY d`, ['2026-01-01', '2026-01-31']));

  test('trailing semicolon and comments are stripped from the statement', async () => {
    const r = await accepts('SELECT count(*) AS n FROM bi.orders; -- done');
    assert.equal(r.statement, 'SELECT count(*) AS n FROM bi.orders');
  });

  test('string literals that look like SQL are just data', () =>
    accepts(`SELECT name FROM bi.products WHERE name <> 'x''; DROP TABLE bi.orders; --'`));

  test('unqualified table names in the permitted schema', () => accepts('SELECT sku FROM products LIMIT 5'));
});

describe('statement types', () => {
  for (const [sql, label] of [
    ['INSERT INTO bi.orders (id) VALUES (1)', 'INSERT'],
    ["UPDATE bi.orders SET total = 0", 'UPDATE'],
    ['DELETE FROM bi.orders', 'DELETE'],
    ['DROP TABLE bi.orders', 'DROP'],
    ['ALTER TABLE bi.orders ADD COLUMN x int', 'ALTER TABLE'],
    ['TRUNCATE bi.orders', 'TRUNCATE'],
    ['CREATE TABLE bi.x (a int)', 'CREATE TABLE'],
    ['GRANT SELECT ON bi.orders TO public', 'GRANT'],
    ["COPY bi.orders TO '/tmp/x'", 'COPY'],
    ['MERGE INTO bi.orders o USING bi.payments p ON o.id = p.order_id WHEN MATCHED THEN DELETE', 'MERGE'],
    ["DO $$ BEGIN PERFORM 1; END $$", 'DO'],
    ['SET ROLE postgres', 'SET'],
    ['RESET ROLE', 'SET'],
    ['BEGIN', 'transaction control'],
    ['EXPLAIN ANALYZE DELETE FROM bi.orders', 'EXPLAIN'],
    ['CALL some_proc()', 'CALL'],
    ['VACUUM bi.orders', 'VACUUM'],
  ]) {
    test(`rejects ${label}: ${sql.slice(0, 40)}`, () => rejects(sql, 'STATEMENT_NOT_ALLOWED'));
  }

  test('rejects a data-modifying CTE', () =>
    rejects('WITH gone AS (DELETE FROM bi.orders RETURNING id) SELECT count(*) FROM gone', 'STATEMENT_NOT_ALLOWED'));
  test('rejects SELECT INTO', () => rejects('SELECT * INTO bi.copy FROM bi.orders', 'CONSTRUCT_NOT_ALLOWED'));
  test('rejects FOR UPDATE', () => rejects('SELECT id FROM bi.orders FOR UPDATE', 'CONSTRUCT_NOT_ALLOWED'));
});

describe('multiple statements and syntax', () => {
  test('rejects stacked statements', () => rejects('SELECT 1; DROP TABLE bi.orders', 'MULTIPLE_STATEMENTS'));
  test('rejects two selects', () => rejects('SELECT 1; SELECT 2', 'MULTIPLE_STATEMENTS'));
  test('reports syntax errors with a position', async () => {
    const r = await rejects('SELEC id FROM bi.orders', 'SYNTAX_ERROR');
    assert.equal(typeof r.errors[0].position, 'number');
  });
  test('rejects empty input', () => rejects('   ', 'EMPTY_QUERY'));
  test('rejects comment-only input', () => rejects('-- nothing', 'EMPTY_QUERY'));
  test('rejects an over-long query', () => rejects(`SELECT 1 ${'-'.repeat(25_000)}`, 'QUERY_TOO_LONG'));
});

describe('tables and columns', () => {
  test('rejects other schemas', () => rejects('SELECT * FROM payment_ops.payments', 'TABLE_NOT_ALLOWED'));
  test('rejects system catalogs', () => rejects('SELECT rolname, rolpassword FROM pg_authid', 'TABLE_NOT_ALLOWED'));
  test('rejects pg_catalog qualified', () => rejects('SELECT * FROM pg_catalog.pg_user', 'TABLE_NOT_ALLOWED'));
  test('rejects information_schema', () => rejects('SELECT table_name FROM information_schema.tables', 'TABLE_NOT_ALLOWED'));
  test('rejects the migrations table', () => rejects('SELECT * FROM bi.schema_migrations', 'TABLE_NOT_ALLOWED'));
  test('rejects unknown tables', () => rejects('SELECT * FROM bi.employees', 'TABLE_NOT_ALLOWED'));
  test('rejects tables hidden in subqueries', () =>
    rejects('SELECT id FROM bi.orders WHERE id IN (SELECT usesysid FROM pg_user)', 'TABLE_NOT_ALLOWED'));
  test('rejects unknown qualified columns', () => rejects('SELECT o.password FROM bi.orders o', 'UNKNOWN_COLUMN'));
  test('rejects unknown unqualified columns', () => rejects('SELECT salary FROM bi.customers', 'UNKNOWN_COLUMN'));
  test('rejects system columns', () => rejects('SELECT ctid, xmin FROM bi.orders', 'UNKNOWN_COLUMN'));
  test('rejects unknown aliases', () => rejects('SELECT x.id FROM bi.orders o', 'UNKNOWN_TABLE'));
  test('rejects cross-database names', () => rejects('SELECT * FROM otherdb.bi.orders', 'TABLE_NOT_ALLOWED'));
});

describe('functions and casts', () => {
  for (const fn of [
    "pg_sleep(10)",
    "pg_read_file('/etc/passwd')",
    "set_config('role', 'postgres', true)",
    "current_setting('data_directory')",
    "dblink('host=evil', 'select 1')",
    "lo_import('/etc/passwd')",
    "pg_terminate_backend(1)",
    "query_to_xml('select 1', true, true, '')",
    "txid_current()",
  ]) {
    test(`rejects ${fn.split('(')[0]}`, () => rejects(`SELECT ${fn}`, 'FUNCTION_NOT_ALLOWED'));
  }
  test('rejects schema-qualified functions outside pg_catalog', () =>
    rejects('SELECT public.my_func(1)', 'FUNCTION_NOT_ALLOWED'));
  test('rejects disallowed functions in FROM', () =>
    rejects("SELECT * FROM pg_ls_dir('.') AS f", 'FUNCTION_NOT_ALLOWED'));
  test('rejects reg* casts', () => rejects("SELECT 'pg_authid'::regclass", 'TYPE_NOT_ALLOWED'));
  test('rejects oid casts', () => rejects("SELECT 1::oid", 'TYPE_NOT_ALLOWED'));
});

describe('parameters', () => {
  test('rejects missing values', () => rejects('SELECT id FROM bi.orders WHERE total > $1::numeric', 'INVALID_PARAMETERS'));
  test('rejects extra values', () => rejects('SELECT id FROM bi.orders', 'INVALID_PARAMETERS', [5]));
  test('rejects gaps', () =>
    rejects('SELECT id FROM bi.orders WHERE total > $2::numeric', 'INVALID_PARAMETERS', [1, 2]));
  test('rejects non-scalar values', () =>
    rejects('SELECT id FROM bi.orders WHERE status = $1::text', 'INVALID_PARAMETERS', [{ toString: 'x' }]));
  test('rejects a non-array', async () => {
    const r = await validateSql('SELECT 1', 'x', permitted);
    assert.ok(codes(r).includes('INVALID_PARAMETERS'));
  });
  test('an injection attempt in a value stays a value', () =>
    accepts('SELECT id FROM bi.customers WHERE email = $1::text', ["x' OR '1'='1'; DROP TABLE bi.orders; --"]));
});
