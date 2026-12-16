import { parse } from 'libpg-query';
import { ALLOWED_FUNCTIONS, BLOCKED_NODES, STATEMENT_NAMES, isBlockedType } from './sqlPolicy.js';

/**
 * SQL validation (Step 5). Parses the query with PostgreSQL's own parser (libpg-query,
 * PostgreSQL 17) and checks the parse tree against an allow-list:
 *
 * - exactly one statement, and it is a SELECT (WITH ... SELECT, UNION etc. included);
 *   any other statement anywhere in the tree (e.g. a DELETE inside a CTE) is rejected
 * - no SELECT INTO, row locking, XMLTABLE / JSON_TABLE
 * - every table / view is in the permitted schema (or is a CTE defined in the query)
 * - every column reference exists in the permitted tables or is defined by the query itself
 * - every function is on the allow-list; no casts to reg* / pg_* types
 * - parameters are referenced as $1..$n, all of them used, and the values are plain scalars
 *
 * The validator never runs anything. It returns { valid, errors, ... }; errors carry a
 * code, a message and the character position in the SQL when known.
 */

const MAX_DEPTH = 200;
const MAX_PARAMS = 50;
const MAX_PARAM_LENGTH = 1000;

/** Node-type keys in the libpg-query JSON are PascalCase; field names are snake/camelCase. */
const isNodeKey = (key) => /^[A-Z]/.test(key);
const str = (n) => n?.String?.sval;

/** Calls visit(type, node, depth) for every node in the tree. */
function walk(value, visit, depth = 0) {
  if (depth > MAX_DEPTH) throw Object.assign(new Error('Query is nested too deeply'), { code: 'QUERY_TOO_COMPLEX' });
  if (Array.isArray(value)) {
    for (const v of value) walk(v, visit, depth + 1);
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (isNodeKey(key) && child && typeof child === 'object' && !Array.isArray(child)) visit(key, child, depth);
    walk(child, visit, depth + 1);
  }
}

/**
 * Name a SELECT-list entry defines for use elsewhere in the query: its alias, or the
 * function name PostgreSQL uses for an unaliased call (count, sum, ...). A plain column
 * (SELECT region) defines nothing new: it must exist in a permitted table itself.
 */
function outputName(resTarget) {
  if (resTarget.name) return resTarget.name;
  const v = resTarget.val ?? {};
  if (v.FuncCall) return str(v.FuncCall.funcname.at(-1));
  return undefined;
}

/**
 * @param {string} sql
 * @param {unknown[]} params
 * @param {{ schema: string, relations: Map<string, Set<string>>, maxSqlLength?: number }} permitted
 *   relations: permitted table/view name -> its column names
 */
export async function validateSql(sql, params, permitted) {
  const errors = [];
  const fail = (code, message, position) => errors.push(position === undefined ? { code, message } : { code, message, position });
  const result = (extra = {}) => ({ valid: errors.length === 0, errors, ...extra });

  // ---- input shape ------------------------------------------------------------------
  if (typeof sql !== 'string' || sql.trim() === '') {
    fail('EMPTY_QUERY', 'The SQL is empty');
    return result();
  }
  const maxLength = permitted.maxSqlLength ?? 20_000;
  if (sql.length > maxLength) {
    fail('QUERY_TOO_LONG', `The SQL is longer than ${maxLength} characters`);
    return result();
  }
  if (sql.includes('\u0000')) {
    fail('INVALID_CHARACTERS', 'The SQL contains a NUL character');
    return result();
  }
  if (!Array.isArray(params)) {
    fail('INVALID_PARAMETERS', 'Parameters must be an array');
    params = [];
  } else {
    if (params.length > MAX_PARAMS) fail('INVALID_PARAMETERS', `At most ${MAX_PARAMS} parameters are allowed`);
    params.forEach((p, i) => {
      const ok = p === null || typeof p === 'boolean' || (typeof p === 'number' && Number.isFinite(p)) || typeof p === 'string';
      if (!ok) fail('INVALID_PARAMETERS', `Parameter $${i + 1} must be a string, number, boolean or null`);
      else if (typeof p === 'string' && p.length > MAX_PARAM_LENGTH) fail('INVALID_PARAMETERS', `Parameter $${i + 1} is longer than ${MAX_PARAM_LENGTH} characters`);
    });
  }

  // ---- syntax: PostgreSQL's own parser ----------------------------------------------
  let tree;
  try {
    tree = await parse(sql);
  } catch (err) {
    const position = err.sqlDetails?.cursorPosition;
    fail('SYNTAX_ERROR', `Syntax error: ${err.message}`, position);
    return result();
  }

  const stmts = tree.stmts ?? [];
  if (stmts.length === 0) {
    fail('EMPTY_QUERY', 'The SQL contains no statement');
    return result();
  }
  if (stmts.length > 1) {
    fail('MULTIPLE_STATEMENTS', `Only one statement is allowed (found ${stmts.length})`);
    return result();
  }

  const [{ stmt, stmt_location: start = 0, stmt_len: len }] = stmts;
  const [topType] = Object.keys(stmt);
  if (topType !== 'SelectStmt') {
    fail('STATEMENT_NOT_ALLOWED', `Only SELECT queries are allowed (got ${STATEMENT_NAMES[topType] ?? topType.replace(/Stmt$/, '').toUpperCase()})`);
    return result();
  }

  // ---- first pass: names the query defines itself ----------------------------------
  const cteNames = new Set();
  const derivedColumns = new Set(); // output names of CTEs, subqueries, functions, SELECT aliases
  const aliases = new Map(); // alias or table name -> [{ relation } | { derived: true }] (a name can be reused in subqueries)
  const addAlias = (name, target) => aliases.set(name, [...(aliases.get(name) ?? []), target]);

  try {
    // CTE names first: the WITH clause comes after FROM in the tree, but FROM may use them.
    walk(stmt, (type, node) => {
      if (type === 'CommonTableExpr') cteNames.add(node.ctename);
    });
    walk(stmt, (type, node) => {
      if (type === 'CommonTableExpr') {
        addAlias(node.ctename, { derived: true });
        for (const c of node.aliascolnames ?? []) derivedColumns.add(str(c));
      } else if (type === 'ResTarget') {
        const name = outputName(node);
        if (name) derivedColumns.add(name);
      } else if (type === 'RangeSubselect' || type === 'RangeFunction') {
        if (node.alias?.aliasname) addAlias(node.alias.aliasname, { derived: true });
        for (const c of node.alias?.colnames ?? []) derivedColumns.add(str(c));
        if (type === 'RangeFunction' && !node.alias?.colnames) {
          // generate_series(...) AS d  -> column "d"
          if (node.alias?.aliasname) derivedColumns.add(node.alias.aliasname);
        }
      } else if (type === 'RangeVar') {
        const key = node.alias?.aliasname ?? node.relname;
        const isCte = !node.schemaname && cteNames.has(node.relname);
        addAlias(key, isCte ? { derived: true } : { relation: node.relname });
        if (node.alias?.colnames) for (const c of node.alias.colnames) derivedColumns.add(str(c));
      } else if (type === 'JoinExpr' && node.alias?.aliasname) {
        addAlias(node.alias.aliasname, { derived: true });
      }
    });
  } catch (err) {
    fail(err.code ?? 'QUERY_TOO_COMPLEX', err.message);
    return result();
  }

  // ---- second pass: the checks ------------------------------------------------------
  const tables = new Set();
  const functions = new Set();
  const paramNumbers = new Set();
  const referencedRelations = new Set();

  walk(stmt, (type, node) => {
    if (type !== 'SelectStmt' && /Stmt$/.test(type)) {
      fail('STATEMENT_NOT_ALLOWED', `${STATEMENT_NAMES[type] ?? type} is not allowed inside a query; only SELECT is`, node.location);
      return;
    }
    if (BLOCKED_NODES.has(type)) {
      fail('CONSTRUCT_NOT_ALLOWED', BLOCKED_NODES.get(type), node.location);
      return;
    }
    if (type === 'SelectStmt') {
      if (node.intoClause) fail('CONSTRUCT_NOT_ALLOWED', BLOCKED_NODES.get('IntoClause'));
      if (node.lockingClause?.length) fail('CONSTRUCT_NOT_ALLOWED', BLOCKED_NODES.get('LockingClause'));
      return;
    }

    if (type === 'RangeVar') {
      if (node.catalogname) {
        fail('TABLE_NOT_ALLOWED', `Cross-database reference "${node.catalogname}.${node.schemaname}.${node.relname}" is not allowed`, node.location);
        return;
      }
      if (!node.schemaname && cteNames.has(node.relname)) return;
      if (node.schemaname && node.schemaname !== permitted.schema) {
        fail('TABLE_NOT_ALLOWED', `Schema "${node.schemaname}" is not allowed; only "${permitted.schema}" may be queried`, node.location);
        return;
      }
      if (!permitted.relations.has(node.relname)) {
        fail('TABLE_NOT_ALLOWED', `Table or view "${node.schemaname ? `${node.schemaname}.` : ''}${node.relname}" is not in the permitted schema`, node.location);
        return;
      }
      tables.add(`${permitted.schema}.${node.relname}`);
      referencedRelations.add(node.relname);
      return;
    }

    if (type === 'FuncCall') {
      const names = node.funcname.map(str);
      const name = names.at(-1)?.toLowerCase();
      const qualifier = names.length > 1 ? names.slice(0, -1).join('.') : null;
      if (qualifier && qualifier !== 'pg_catalog') {
        fail('FUNCTION_NOT_ALLOWED', `Function "${names.join('.')}" is not allowed`, node.location);
      } else if (!ALLOWED_FUNCTIONS.has(name)) {
        fail('FUNCTION_NOT_ALLOWED', `Function "${name}" is not allowed`, node.location);
      } else {
        functions.add(name);
      }
      return;
    }

    if (type === 'TypeCast' || type === 'TypeName' || type === 'ColumnDef') {
      const typeName = type === 'TypeCast' ? node.typeName : type === 'ColumnDef' ? node.typeName : node;
      const name = typeName?.names?.map(str).at(-1)?.toLowerCase();
      if (name && isBlockedType(name)) fail('TYPE_NOT_ALLOWED', `Casting to "${name}" is not allowed`, node.location ?? typeName?.location);
      return;
    }

    if (type === 'ParamRef') {
      paramNumbers.add(node.number);
    }
  });

  // Columns are checked after all tables are known.
  const permittedColumnsOf = (relation) => permitted.relations.get(relation) ?? new Set();
  const allReferencedColumns = new Set([...referencedRelations].flatMap((r) => [...permittedColumnsOf(r)]));
  const columns = new Set();

  walk(stmt, (type, node) => {
    if (type !== 'ColumnRef') return;
    const fields = node.fields;
    const last = fields.at(-1);
    if (last?.A_Star) {
      if (fields.length > 1) {
        const qualifier = str(fields.at(-2));
        if (!aliases.has(qualifier)) fail('UNKNOWN_TABLE', `"${qualifier}.*" refers to an unknown table or alias`, node.location);
      }
      return;
    }
    const column = str(last);
    if (fields.length === 1) {
      if (allReferencedColumns.has(column) || derivedColumns.has(column)) {
        columns.add(column);
      } else {
        fail('UNKNOWN_COLUMN', `Column "${column}" is not in the permitted schema or the query`, node.location);
      }
      return;
    }
    // qualified: alias.column or schema.table.column
    const qualifier = str(fields.at(-2));
    const targets = aliases.get(qualifier);
    if (!targets) {
      fail('UNKNOWN_TABLE', `"${qualifier}.${column}" refers to an unknown table or alias "${qualifier}"`, node.location);
      return;
    }
    const match = targets.find((t) =>
      t.derived ? derivedColumns.has(column) || allReferencedColumns.has(column) : permittedColumnsOf(t.relation).has(column));
    if (!match) {
      const base = targets.find((t) => !t.derived);
      fail('UNKNOWN_COLUMN', base
        ? `Column "${column}" does not exist in ${permitted.schema}.${base.relation}`
        : `Column "${qualifier}.${column}" is not defined in the query`, node.location);
    } else {
      columns.add(match.derived ? column : `${match.relation}.${column}`);
    }
  });

  // Parameters: $1..$n, all used, one value each.
  const highest = Math.max(0, ...paramNumbers);
  for (let n = 1; n <= highest; n += 1) {
    if (!paramNumbers.has(n)) fail('INVALID_PARAMETERS', `Parameter $${n} is never used (placeholders must be $1..$${highest} without gaps)`);
  }
  if (highest !== params.length) {
    fail('INVALID_PARAMETERS', `The query uses ${highest} parameter(s) but ${params.length} value(s) were given`);
  }

  // The statement exactly as parsed: no trailing semicolon, whitespace or comments after it.
  const statement = sql.slice(start, len === undefined ? undefined : start + len).trim();

  return result({
    statement,
    statementType: 'SELECT',
    tables: [...tables].sort(),
    columns: [...columns].sort(),
    functions: [...functions].sort(),
    parameterCount: highest,
  });
}
