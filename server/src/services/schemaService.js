import dbConfig from '../config/database.js';
import * as repo from '../repositories/schemaRepository.js';

/**
 * Database schema retrieval: builds a structured description of every table and
 * view in the project schema from PostgreSQL's catalog. Structure only - no rows,
 * no connection details. Cached in memory because the schema changes only with migrations.
 */
const CACHE_TTL_MS = 10 * 60 * 1000;
let cache = null;

const pgArray = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? v.replace(/[{}]/g, '').split(',').filter(Boolean) : []);

async function loadSchema() {
  const schema = dbConfig.schema;
  const [relations, columns, constraints, uniqueIndexes, facts] = await Promise.all([
    repo.findRelations(schema),
    repo.findColumns(schema),
    repo.findConstraints(schema),
    repo.findUniqueIndexes(schema),
    repo.findDataFacts(),
  ]);

  const byName = new Map(
    relations.map((r) => [r.name, { ...r, columns: [], primaryKey: [], foreignKeys: [], uniques: [], checks: [] }]),
  );

  for (const col of columns) {
    byName.get(col.table)?.columns.push({
      name: col.name,
      type: col.type,
      nullable: !col.notNull,
      default: col.default,
      comment: col.comment,
    });
  }

  for (const con of constraints) {
    const rel = byName.get(con.table);
    if (!rel) continue;
    const cols = pgArray(con.columns);
    if (con.type === 'primary_key') rel.primaryKey = cols;
    else if (con.type === 'foreign_key') {
      rel.foreignKeys.push({
        name: con.name,
        columns: cols,
        referencedTable: con.referencedTable,
        referencedColumns: pgArray(con.referencedColumns),
        definition: con.definition,
      });
    } else if (con.type === 'unique') rel.uniques.push({ name: con.name, columns: cols });
    else if (con.type === 'check') rel.checks.push({ name: con.name, definition: con.definition });
  }
  for (const idx of uniqueIndexes) {
    byName.get(idx.table)?.uniques.push({ name: idx.name, expression: idx.definition.replace(/^.* USING \w+ /, '') });
  }

  const all = [...byName.values()];
  const relationships = all.flatMap((t) =>
    t.foreignKeys.map((fk) => ({
      from: `${t.name}.${fk.columns.join(', ')}`,
      to: `${fk.referencedTable}.${fk.referencedColumns.join(', ')}`,
      // A unique FK column makes it one-to-one (payments.order_id)
      cardinality: t.uniques.some((u) => u.columns?.join() === fk.columns.join()) ? 'one-to-one' : 'many-to-one',
    })),
  );

  return {
    schema,
    dialect: 'PostgreSQL',
    tables: all.filter((r) => r.kind === 'table'),
    views: all.filter((r) => r.kind === 'view'),
    relationships,
    dataFacts: facts,
    retrievedAt: new Date().toISOString(),
  };
}

export async function getSchema({ refresh = false } = {}) {
  if (refresh || !cache || Date.now() - cache.at > CACHE_TTL_MS) {
    const promise = loadSchema();
    cache = { at: Date.now(), promise };
    promise.catch(() => {
      if (cache?.promise === promise) cache = null; // don't cache failures
    });
  }
  return cache.promise;
}
