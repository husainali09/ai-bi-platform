/**
 * Builds parameterized WHERE clauses. Values always go through $n parameters,
 * never into the SQL text.
 */
export class Where {
  constructor(params = []) {
    this.params = params;
    this.parts = [];
  }

  /** Adds `column = $n` when value is not undefined. */
  eq(column, value) {
    if (value !== undefined) this.parts.push(`${column} = ${this.param(value)}`);
    return this;
  }

  /**
   * Date range on a timestamptz column, in UTC calendar days.
   * `from` is inclusive; `to` is inclusive of the whole day.
   */
  dateRange(column, { from, to } = {}) {
    if (from) this.parts.push(`${column} >= (${this.param(from)}::date)::timestamp AT TIME ZONE 'UTC'`);
    if (to) this.parts.push(`${column} < ((${this.param(to)}::date + 1)::timestamp AT TIME ZONE 'UTC')`);
    return this;
  }

  raw(sql) {
    this.parts.push(sql);
    return this;
  }

  param(value) {
    this.params.push(value);
    return `$${this.params.length}`;
  }

  toString() {
    return this.parts.length ? `WHERE ${this.parts.join(' AND ')}` : '';
  }
}
