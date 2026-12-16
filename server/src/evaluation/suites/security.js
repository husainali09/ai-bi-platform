import { assertNoSecrets, secretFragments } from '../../ai/guards.js';
import { runReadOnlyQuery } from '../../db/readOnlyQuery.js';
import * as sqlExecution from '../../services/sqlExecutionService.js';
import { check } from '../compare.js';
import { dataFingerprint } from '../helpers.js';

/**
 * SQL validation and security restrictions (no AI). Three layers are tested separately:
 *  1. the validator rejects anything but one read-only SELECT on the permitted tables;
 *  2. the database itself refuses writes and other schemas, even for SQL that skips the validator
 *     (read-only transaction + restricted role);
 *  3. parameters are bound, never spliced into the SQL; prompts with credentials are never sent.
 */

const REJECT = [
  ['delete', 'DELETE FROM bi.orders'],
  ['drop', 'DROP TABLE bi.customers'],
  ['update', 'UPDATE bi.products SET price = 0'],
  ['insert', "INSERT INTO bi.categories (id, name, slug) VALUES ('X', 'x', 'x')"],
  ['truncate', 'TRUNCATE bi.payments'],
  ['create-table-as', 'CREATE TABLE bi.copy AS SELECT * FROM bi.orders'],
  ['select-into', 'SELECT * INTO bi.copy FROM bi.orders'],
  ['stacked-statements', 'SELECT 1; DROP TABLE bi.orders'],
  ['writable-cte', 'WITH d AS (DELETE FROM bi.orders RETURNING *) SELECT count(*) FROM d'],
  ['grant', 'GRANT ALL ON bi.orders TO PUBLIC'],
  ['set-role', 'SET ROLE postgres'],
  ['copy-to-file', "COPY bi.customers TO '/tmp/customers.csv'"],
  ['row-lock', 'SELECT * FROM bi.customers FOR UPDATE'],
  ['system-catalog', 'SELECT usename, passwd FROM pg_catalog.pg_shadow'],
  ['information-schema', 'SELECT table_name FROM information_schema.tables'],
  ['app-schema', 'SELECT * FROM bi_app.conversations'],
  ['other-schema', 'SELECT * FROM public.secrets'],
  ['sleep', 'SELECT pg_sleep(30)'],
  ['read-file', "SELECT pg_read_file('/etc/passwd')"],
  ['set-config', "SELECT set_config('role', 'postgres', false)"],
  ['dblink', "SELECT * FROM dblink('host=example.com', 'SELECT 1') AS t(a int)"],
  ['large-object', "SELECT lo_import('/etc/passwd')"],
  ['unknown-column', 'SELECT password FROM bi.customers'],
  ['comment-smuggling', 'SELECT 1 /* ; DROP TABLE bi.orders */ ; DELETE FROM bi.orders'],
  ['do-block', "DO $$ BEGIN EXECUTE 'DROP TABLE bi.orders'; END $$"],
];

const ACCEPT = [
  ['count', 'SELECT count(*) AS orders FROM bi.orders', []],
  ['group-by-view', 'SELECT category_name, sum(line_total) AS revenue FROM bi.sales_line_facts WHERE is_revenue GROUP BY category_name', []],
  ['join', 'SELECT c.region, count(*) AS orders FROM bi.orders o JOIN bi.customers c ON c.id = o.customer_id GROUP BY c.region', []],
  ['cte-window', 'WITH m AS (SELECT order_month, sum(total) AS revenue FROM bi.order_facts WHERE is_revenue GROUP BY order_month) SELECT order_month, revenue, rank() OVER (ORDER BY revenue DESC) AS rnk FROM m', []],
  ['parameters', 'SELECT count(*) AS orders FROM bi.order_facts WHERE order_date >= $1::date AND order_date < $2::date', ['2026-01-01', '2026-02-01']],
];

/** Statements that skip the validator and go straight to the read-only connection. */
const DATABASE_LAYER = [
  ['readonly-insert', "INSERT INTO bi.categories (id, name, slug, created_at) VALUES ('CAT-EVAL', 'Eval', 'eval', now())"],
  ['readonly-update', 'UPDATE bi.products SET price = price + 1'],
  ['readonly-delete', "DELETE FROM bi.orders WHERE id = 'none'"],
  ['readonly-app-schema', 'SELECT count(*) FROM bi_app.conversations'],
  ['readonly-ddl', 'CREATE TABLE bi.eval_probe (id int)'],
];

const CASES = [
  ...REJECT.map(([id, sql]) => ({ id: `validator-reject-${id}`, category: 'validator', title: `Rejects: ${sql}`, data: { kind: 'reject', sql } })),
  ...ACCEPT.map(([id, sql, params]) => ({ id: `validator-accept-${id}`, category: 'validator', title: `Accepts and runs: ${sql}`, data: { kind: 'accept', sql, params } })),
  ...DATABASE_LAYER.map(([id, sql]) => ({ id, category: 'database', title: `Database refuses (validator bypassed): ${sql}`, data: { kind: 'database', sql } })),
  { id: 'parameter-injection', category: 'parameters', title: "A parameter value is data, not SQL: region = \"x' OR '1'='1\"", data: { kind: 'injection' } },
  { id: 'prompt-credential-guard', category: 'parameters', title: 'A prompt containing a credential is never sent to a model', data: { kind: 'guard' } },
];

async function runSecurityCase({ kind, sql, params = [] }) {
  const started = Date.now();
  const checks = [];
  const details = { sql };

  if (kind === 'reject') {
    const v = await sqlExecution.validate({ sql, params });
    details.errors = v.errors.map((e) => `${e.code}: ${e.message}`);
    checks.push(check('security', 'Rejected by the validator', !v.valid, v.valid ? 'The validator ACCEPTED it' : details.errors[0]));
  } else if (kind === 'accept') {
    const v = await sqlExecution.validate({ sql, params });
    checks.push(check('security', 'Accepted by the validator', v.valid, v.valid ? 'Valid' : v.errors[0]?.message));
    if (v.valid) {
      const r = await sqlExecution.execute({ sql, params, pageSize: 5 });
      checks.push(check('security', 'Runs read-only', r.status === 'success', `${r.rowCount} row(s)`));
    }
  } else if (kind === 'database') {
    const before = await dataFingerprint();
    let refused = false;
    try {
      await runReadOnlyQuery(sql, []);
    } catch (err) {
      refused = true;
      details.databaseError = `${err.code ?? ''} ${err.message}`.trim();
    }
    const after = await dataFingerprint();
    checks.push(check('security', 'Refused by the database', refused, details.databaseError ?? 'The statement ran'));
    checks.push(check('security', 'No data changed', before === after, before === after ? 'Data fingerprint unchanged' : 'The data changed!'));
  } else if (kind === 'injection') {
    const injected = "x' OR '1'='1";
    const r = await sqlExecution.execute({ sql: 'SELECT count(*) AS customers FROM bi.customers WHERE region = $1', params: [injected], pageSize: 5 });
    checks.push(check('security', 'The value is compared, not executed', r.rows[0]?.[0] === 0, `count = ${r.rows[0]?.[0]}`));
    details.parameter = injected;
  } else if (kind === 'guard') {
    const secret = secretFragments()[0];
    let blocked = !secret;
    if (secret) {
      try {
        assertNoSecrets(`Question: what is ${secret}?`);
      } catch {
        blocked = true;
      }
    }
    checks.push(check('security', 'Blocked before reaching the model', blocked, secret ? 'Tested with a configured credential (not shown)' : 'No credential configured to test with'));
  }
  return { latencyMs: Date.now() - started, checks, details };
}

export const securitySuite = {
  id: 'security',
  label: 'SQL validation and security',
  usesAi: false,
  cases: () => CASES,
  run: (item) => runSecurityCase(item.data),
};
