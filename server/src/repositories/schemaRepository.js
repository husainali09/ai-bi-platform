import { query } from '../db/pool.js';

/**
 * Reads structure (never data or credentials) from PostgreSQL's catalog for one schema.
 * Internal bookkeeping tables are excluded.
 */
const INTERNAL_TABLES = ['schema_migrations'];

export function findRelations(schema) {
  return query(
    `SELECT c.relname AS name,
            CASE c.relkind WHEN 'v' THEN 'view' WHEN 'm' THEN 'view' ELSE 'table' END AS kind,
            obj_description(c.oid, 'pg_class') AS comment,
            CASE WHEN c.relkind = 'r' THEN greatest(c.reltuples, 0)::bigint END AS "estimatedRows"
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = $1 AND c.relkind IN ('r', 'v', 'm') AND NOT (c.relname = ANY($2))
     ORDER BY c.relkind, c.relname`,
    [schema, INTERNAL_TABLES],
  );
}

export function findColumns(schema) {
  return query(
    `SELECT c.relname AS "table", a.attname AS name, a.attnum AS position,
            format_type(a.atttypid, a.atttypmod) AS type,
            a.attnotnull AS "notNull",
            pg_get_expr(d.adbin, d.adrelid) AS "default",
            col_description(c.oid, a.attnum) AS comment
     FROM pg_attribute a
     JOIN pg_class c ON c.oid = a.attrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE n.nspname = $1 AND c.relkind IN ('r', 'v', 'm') AND a.attnum > 0 AND NOT a.attisdropped
       AND NOT (c.relname = ANY($2))
     ORDER BY c.relname, a.attnum`,
    [schema, INTERNAL_TABLES],
  );
}

/** Primary keys, foreign keys, unique and check constraints, as readable definitions. */
export function findConstraints(schema) {
  return query(
    `SELECT c.relname AS "table", con.conname AS name,
            CASE con.contype WHEN 'p' THEN 'primary_key' WHEN 'f' THEN 'foreign_key'
                             WHEN 'u' THEN 'unique' WHEN 'c' THEN 'check' END AS type,
            (SELECT array_agg(a.attname ORDER BY k.ord)
               FROM unnest(con.conkey) WITH ORDINALITY k(attnum, ord)
               JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum) AS columns,
            ref.relname AS "referencedTable",
            (SELECT array_agg(a.attname ORDER BY k.ord)
               FROM unnest(con.confkey) WITH ORDINALITY k(attnum, ord)
               JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.attnum) AS "referencedColumns",
            pg_get_constraintdef(con.oid, true) AS definition
     FROM pg_constraint con
     JOIN pg_class c ON c.oid = con.conrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     LEFT JOIN pg_class ref ON ref.oid = con.confrelid
     WHERE n.nspname = $1 AND con.contype IN ('p', 'f', 'u', 'c') AND NOT (c.relname = ANY($2))
     ORDER BY c.relname, con.contype, con.conname`,
    [schema, INTERNAL_TABLES],
  );
}

/** Unique indexes that aren't constraints (e.g. unique lower(email)). */
export function findUniqueIndexes(schema) {
  return query(
    `SELECT t.relname AS "table", i.relname AS name, pg_get_indexdef(i.oid) AS definition
     FROM pg_index x
     JOIN pg_class i ON i.oid = x.indexrelid
     JOIN pg_class t ON t.oid = x.indrelid
     JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = $1 AND x.indisunique AND NOT x.indisprimary
       AND NOT EXISTS (SELECT 1 FROM pg_constraint con WHERE con.conindid = i.oid)
       AND NOT (t.relname = ANY($2))
     ORDER BY t.relname, i.relname`,
    [schema, INTERNAL_TABLES],
  );
}

/** Data facts that help a model interpret dates ("last month", "this year"). */
export async function findDataFacts() {
  const [row] = await query(
    `SELECT min(order_date) AS "firstOrderDate", max(order_date) AS "lastOrderDate" FROM orders`,
  );
  return row;
}

/** PostgreSQL type names for type OIDs (result column metadata). */
export function findTypeNames(oids) {
  return query(`SELECT oid::int AS oid, format_type(oid, NULL) AS name FROM pg_type WHERE oid = ANY($1::oid[])`, [oids]);
}
