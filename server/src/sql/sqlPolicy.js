/**
 * What a query may use. Everything not listed here is rejected by the validator.
 * Kept separate from the validator so the policy can be reviewed on its own.
 */

/** Functions a query may call (lower case). Schema qualification is allowed only as pg_catalog.<name>. */
export const ALLOWED_FUNCTIONS = new Set([
  // aggregates
  'count', 'sum', 'avg', 'min', 'max', 'string_agg', 'array_agg', 'bool_and', 'bool_or', 'every',
  'stddev', 'stddev_pop', 'stddev_samp', 'variance', 'var_pop', 'var_samp',
  'percentile_cont', 'percentile_disc', 'mode', 'corr', 'covar_pop', 'covar_samp',
  'regr_slope', 'regr_intercept', 'regr_r2', 'regr_count',
  'json_agg', 'jsonb_agg', 'json_object_agg', 'jsonb_object_agg',
  // window functions
  'row_number', 'rank', 'dense_rank', 'percent_rank', 'cume_dist', 'ntile',
  'lag', 'lead', 'first_value', 'last_value', 'nth_value',
  // math
  'abs', 'round', 'ceil', 'ceiling', 'floor', 'trunc', 'sign', 'sqrt', 'cbrt', 'power', 'pow', 'exp',
  'ln', 'log', 'log10', 'mod', 'div', 'width_bucket', 'greatest', 'least', 'numeric', 'float8', 'int4', 'int8',
  // text
  'lower', 'upper', 'initcap', 'length', 'char_length', 'character_length', 'octet_length',
  'substring', 'substr', 'left', 'right', 'trim', 'btrim', 'ltrim', 'rtrim', 'lpad', 'rpad',
  'replace', 'translate', 'concat', 'concat_ws', 'position', 'strpos', 'split_part', 'starts_with',
  'reverse', 'repeat', 'overlay', 'regexp_replace', 'regexp_match', 'regexp_like', 'regexp_count', 'format',
  'to_char', 'to_number', 'to_date', 'to_timestamp',
  // dates and times
  'date_trunc', 'date_part', 'extract', 'age', 'now', 'make_date', 'make_time', 'make_interval',
  'make_timestamp', 'make_timestamptz', 'date_bin', 'date_add', 'date_subtract', 'timezone',
  'justify_days', 'justify_hours', 'justify_interval', 'isfinite', 'generate_series',
  'current_date', 'statement_timestamp', 'transaction_timestamp', 'clock_timestamp',
  // arrays, json, conditionals
  'coalesce', 'nullif', 'cardinality', 'array_length', 'array_position', 'array_to_string', 'unnest',
  'json_build_object', 'jsonb_build_object', 'json_build_array', 'jsonb_build_array', 'to_json', 'to_jsonb',
]);

/**
 * Cast targets that are never allowed: reg* types turn strings into catalog lookups
 * (e.g. 'pg_authid'::regclass) and pg_* types expose internals.
 */
export const isBlockedType = (typeName) => /^reg/.test(typeName) || /^pg_/.test(typeName) || typeName === 'oid';

/** Parse-tree nodes that are rejected wherever they appear (beyond non-SELECT statements). */
export const BLOCKED_NODES = new Map([
  ['RangeTableFunc', 'XMLTABLE is not allowed'],
  ['RangeTableFuncCol', 'XMLTABLE is not allowed'],
  ['JsonTable', 'JSON_TABLE is not allowed'],
  ['IntoClause', 'SELECT ... INTO is not allowed (it creates a table)'],
  ['LockingClause', 'Row locking (FOR UPDATE / FOR SHARE) is not allowed'],
]);

/** Readable names for rejected statement types. */
export const STATEMENT_NAMES = {
  InsertStmt: 'INSERT', UpdateStmt: 'UPDATE', DeleteStmt: 'DELETE', MergeStmt: 'MERGE',
  CreateStmt: 'CREATE TABLE', CreateTableAsStmt: 'CREATE TABLE AS', DropStmt: 'DROP', AlterTableStmt: 'ALTER TABLE',
  TruncateStmt: 'TRUNCATE', GrantStmt: 'GRANT', GrantRoleStmt: 'GRANT', CopyStmt: 'COPY', CallStmt: 'CALL',
  DoStmt: 'DO', VariableSetStmt: 'SET', VariableShowStmt: 'SHOW', TransactionStmt: 'transaction control',
  ExplainStmt: 'EXPLAIN', ViewStmt: 'CREATE VIEW', IndexStmt: 'CREATE INDEX', CreateFunctionStmt: 'CREATE FUNCTION',
  RenameStmt: 'ALTER ... RENAME', VacuumStmt: 'VACUUM', LockStmt: 'LOCK', NotifyStmt: 'NOTIFY', ListenStmt: 'LISTEN',
  PrepareStmt: 'PREPARE', ExecuteStmt: 'EXECUTE', DeallocateStmt: 'DEALLOCATE', DiscardStmt: 'DISCARD',
  CreateRoleStmt: 'CREATE ROLE', AlterRoleStmt: 'ALTER ROLE', DropRoleStmt: 'DROP ROLE', CreateSchemaStmt: 'CREATE SCHEMA',
  CreateExtensionStmt: 'CREATE EXTENSION', LoadStmt: 'LOAD', CheckPointStmt: 'CHECKPOINT', ReindexStmt: 'REINDEX',
  ClusterStmt: 'CLUSTER', RefreshMatViewStmt: 'REFRESH MATERIALIZED VIEW', CommentStmt: 'COMMENT',
};
