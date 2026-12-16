import { query, queryOne } from '../db/pool.js';
import { Where } from './filters.js';

const COLUMNS = `
  c.id, c.first_name AS "firstName", c.last_name AS "lastName", c.email, c.phone, c.city, c.state,
  c.country, c.region, c.segment, c.acquisition_channel AS "acquisitionChannel", c.signup_date AS "signupDate"`;

const filters = ({ segment, region }) => new Where().eq('c.segment', segment).eq('c.region', region);

export async function findCustomers({ limit, offset, ...filter }) {
  const where = filters(filter);
  const countWhere = filters(filter);
  const [rows, total] = await Promise.all([
    query(
      `SELECT ${COLUMNS} FROM customers c ${where} ORDER BY c.id LIMIT ${where.param(limit)} OFFSET ${where.param(offset)}`,
      where.params,
    ),
    queryOne(`SELECT count(*)::int AS n FROM customers c ${countWhere}`, countWhere.params),
  ]);
  return { rows, total: total.n };
}

/** One customer with lifetime order stats (paid orders only count as revenue). */
export function findCustomerById(id) {
  return queryOne(
    `SELECT ${COLUMNS},
       count(f.order_id)::int                                   AS "orderCount",
       count(f.order_id) FILTER (WHERE f.is_revenue)::int       AS "paidOrderCount",
       coalesce(sum(f.total) FILTER (WHERE f.is_revenue), 0)    AS "lifetimeRevenue",
       min(f.order_date)                                        AS "firstOrderDate",
       max(f.order_date)                                        AS "lastOrderDate"
     FROM customers c
     LEFT JOIN order_facts f ON f.customer_id = c.id
     WHERE c.id = $1
     GROUP BY c.id`,
    [id],
  );
}
