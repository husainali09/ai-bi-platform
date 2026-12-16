/**
 * Structural checks on generated SQL, so the response is consistent and self-describing:
 * placeholders vs. parameters, typed parameter values, and which SQL features the query uses.
 *
 * This is NOT the security layer. Nothing here makes a query safe to run; parsing,
 * allow-listing and read-only execution are Step 5. Findings are returned as warnings.
 */

/** The SQL with string literals, quoted identifiers and comments blanked out (same length). */
function codeOnly(sql) {
  let out = '';
  let i = 0;
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  while (i < sql.length) {
    const rest = sql.slice(i);
    const m =
      rest.match(/^--[^\n]*/) ||
      rest.match(/^\/\*[\s\S]*?(\*\/|$)/) ||
      rest.match(/^'(?:[^']|'')*('|$)/) ||
      rest.match(/^"(?:[^"]|"")*("|$)/) ||
      rest.match(/^\$(\w*)\$[\s\S]*?(\$\1\$|$)/); // dollar-quoted string
    if (m && !/^\$\d/.test(rest)) {
      out += blank(m[0]);
      i += m[0].length;
    } else {
      out += sql[i];
      i += 1;
    }
  }
  return out;
}

/** Placeholder numbers used in the SQL ($1, $2, ...), sorted and unique. */
export function findPlaceholders(sql) {
  const nums = [...codeOnly(sql).matchAll(/\$(\d+)\b/g)].map((m) => Number(m[1]));
  return [...new Set(nums)].sort((a, b) => a - b);
}

/** Text value from the model -> typed value for the driver. Returns { value, error? }. */
export function coerceParameter(type, raw) {
  const text = String(raw ?? '').trim();
  switch (type) {
    case 'integer':
      return /^-?\d+$/.test(text) ? { value: Number.parseInt(text, 10) } : { value: text, error: 'is not an integer' };
    case 'numeric':
      return text !== '' && Number.isFinite(Number(text)) ? { value: Number(text) } : { value: text, error: 'is not a number' };
    case 'boolean':
      return /^(true|false)$/i.test(text) ? { value: text.toLowerCase() === 'true' } : { value: text, error: 'is not true/false' };
    case 'date': {
      const ok = /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`)) &&
        new Date(`${text}T00:00:00Z`).toISOString().startsWith(text);
      return ok ? { value: text } : { value: text, error: 'is not a valid YYYY-MM-DD date' };
    }
    case 'timestamptz':
      return Number.isNaN(Date.parse(text)) ? { value: text, error: 'is not a valid timestamp' } : { value: new Date(text).toISOString() };
    default:
      return { value: String(raw ?? '') };
  }
}

const FEATURES = [
  ['cte', /^\s*WITH\b/i],
  ['join', /\bJOIN\b/i],
  ['aggregate', /\b(sum|count|avg|min|max|string_agg|array_agg|percentile_cont|stddev)\s*\(/i],
  ['group_by', /\bGROUP\s+BY\b/i],
  ['having', /\bHAVING\b/i],
  ['window_function', /\bOVER\s*\(/i],
  ['subquery', /\(\s*SELECT\b/i],
  ['order_by', /\bORDER\s+BY\b/i],
  ['limit', /\bLIMIT\b/i],
];

/**
 * @param {string} sql
 * @param {Array<{ name: string, type: string, value: string, description: string }>} parameters
 */
export function inspectSql(sql, parameters) {
  const warnings = [];
  const code = codeOnly(sql);

  const firstWord = code.trim().match(/^\(*\s*(\w+)/)?.[1]?.toUpperCase();
  if (firstWord !== 'SELECT' && firstWord !== 'WITH') warnings.push(`The query starts with ${firstWord ?? 'nothing'}, not SELECT or WITH.`);
  if (/;\s*\S/.test(code)) warnings.push('The SQL appears to contain more than one statement.');

  const used = findPlaceholders(sql);
  const highest = used.at(-1) ?? 0;
  if (highest !== parameters.length) {
    warnings.push(`The SQL uses placeholders up to $${highest} but ${parameters.length} parameter value(s) were returned.`);
  }
  for (let n = 1; n <= Math.max(highest, parameters.length); n += 1) {
    if (!used.includes(n) && n <= parameters.length) warnings.push(`Parameter $${n} (${parameters[n - 1].name}) is not used in the SQL.`);
  }

  const typed = parameters.map((p, i) => {
    const { value, error } = coerceParameter(p.type, p.value);
    if (error) warnings.push(`Parameter $${i + 1} (${p.name}) value "${p.value}" ${error}.`);
    return { position: i + 1, placeholder: `$${i + 1}`, name: p.name, type: p.type, value, description: p.description };
  });

  const features = FEATURES.filter(([, re]) => re.test(code)).map(([name]) => name);
  const dateParam = parameters.some((p) => p.type === 'date' || p.type === 'timestamptz');
  if (dateParam || /\b(order_date|paid_at|refunded_at|signup_date|created_at|order_month|order_year)\s*(>=|<=|<|>|=|BETWEEN)/i.test(code)) {
    features.push('date_filter');
  }

  return { parameters: typed, features, warnings };
}
