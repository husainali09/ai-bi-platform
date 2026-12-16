import { BUSINESS_DESCRIPTION, CONVENTIONS, DEFINITIONS, EXAMPLES, STATUS_MEANINGS } from './businessGlossary.js';

/**
 * Turns the structured schema (services/schemaService.js) into the compact text
 * a language model reads: tables, columns, keys, relationships, allowed values,
 * views and business definitions. Contains structure only - never data rows,
 * connection strings or credentials.
 */

/** CHECK (col::text = ANY (ARRAY['a'::character varying, ...])) -> "col IN (a, b)" */
function simplifyCheck(definition) {
  const inList = definition.match(/^CHECK \(\(?(\w+)\)?(?:::\w+)* = ANY \(\(?ARRAY\[(.+)\]\)?(?:::[\w\[\] ]+)?\)\)$/);
  if (inList) {
    const values = [...inList[2].matchAll(/'([^']*)'/g)].map((m) => m[1]);
    return `${inList[1]} IN (${values.join(', ')})`;
  }
  return definition
    .replace(/^CHECK \((.*)\)$/, '$1')
    .replace(/::(?:text|numeric|character varying|bpchar|integer)(\[\])?/g, '');
}

const shortType = (t) =>
  t.replace('character varying', 'varchar').replace('timestamp with time zone', 'timestamptz').replace('character(', 'char(');

function describeTable(t, schema) {
  const fkByColumn = new Map(t.foreignKeys.flatMap((fk) => fk.columns.map((c, i) => [c, `${fk.referencedTable}.${fk.referencedColumns[i]}`])));
  const uniqueCols = new Set(t.uniques.filter((u) => u.columns?.length === 1).map((u) => u.columns[0]));
  const lines = [`### ${schema}.${t.name}${t.estimatedRows != null ? ` (~${t.estimatedRows} rows)` : ''}`];
  if (t.comment) lines.push(t.comment);
  for (const c of t.columns) {
    const tags = [];
    if (t.primaryKey.includes(c.name)) tags.push('PK');
    if (fkByColumn.has(c.name)) tags.push(`FK -> ${schema}.${fkByColumn.get(c.name)}`);
    if (uniqueCols.has(c.name)) tags.push('UNIQUE');
    if (!c.nullable && !t.primaryKey.includes(c.name)) tags.push('NOT NULL');
    lines.push(`- ${c.name} ${shortType(c.type)}${tags.length ? ` [${tags.join(', ')}]` : ''}${c.comment ? ` -- ${c.comment}` : ''}`);
  }
  const rules = [
    ...t.checks.map((ch) => simplifyCheck(ch.definition)).filter((r) => !/IS NOT NULL$/.test(r)),
    ...t.uniques.filter((u) => u.columns?.length > 1).map((u) => `UNIQUE (${u.columns.join(', ')})`),
    ...t.uniques.filter((u) => u.expression).map((u) => `UNIQUE ${u.expression}`),
  ];
  if (rules.length) lines.push(`Rules: ${rules.join('; ')}`);
  return lines.join('\n');
}

function describeView(v, schema) {
  return [
    `### ${schema}.${v.name} (view)`,
    v.comment ?? '',
    `Columns: ${v.columns.map((c) => `${c.name} ${shortType(c.type)}`).join(', ')}`,
  ].filter(Boolean).join('\n');
}

function describeExample(e) {
  const params = e.parameters.map(([name, type, value, description], i) => `  $${i + 1} ${name} (${type}) = ${value}: ${description}`);
  return [`Question (asked on ${e.askedOn}): ${e.question}`, 'SQL:', e.sql, 'Parameters:', ...params, `Result: ${e.result}`, ''].join('\n');
}

export function buildSchemaContext(schema) {
  const s = schema.schema;
  const dateOnly = (d) => (d ? new Date(d).toISOString().slice(0, 10) : 'unknown');
  return [
    `# Database`,
    `${schema.dialect}, schema "${s}". Always qualify names with the schema, e.g. ${s}.orders.`,
    `Order data covers ${dateOnly(schema.dataFacts?.firstOrderDate)} to ${dateOnly(schema.dataFacts?.lastOrderDate)} (UTC).`,
    '',
    `# Business`,
    BUSINESS_DESCRIPTION,
    '',
    `# Tables`,
    ...schema.tables.map((t) => describeTable(t, s) + '\n'),
    `# Relationships`,
    ...schema.relationships.map((r) => `- ${s}.${r.from} -> ${s}.${r.to} (${r.cardinality})`),
    '',
    `# Analytics views (prefer these for revenue questions)`,
    ...schema.views.map((v) => describeView(v, s) + '\n'),
    `# Business definitions`,
    ...DEFINITIONS.map(([term, def]) => `- ${term}: ${def}`),
    '',
    `# Status and category values`,
    ...STATUS_MEANINGS.map(([col, values]) => `- ${col}: ${values}`),
    '',
    `# Conventions`,
    ...CONVENTIONS.map((c) => `- ${c}`),
    '',
    `# Examples`,
    ...EXAMPLES.map(describeExample),
  ].join('\n');
}
