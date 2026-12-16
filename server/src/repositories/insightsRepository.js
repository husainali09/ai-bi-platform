import { query } from '../db/pool.js';

/**
 * Evidence queries for the business insights engine (Step 8).
 * Fixed, parameterized SQL written by us (never by a model) over the analytics views.
 *
 * Periods are whole calendar months. `periods` is
 *   { current: { from, to }, previous: { from, to }, lastYear: { from, to } }
 * with month-start dates ('YYYY-MM-01', both inclusive).
 */

const PERIOD_CASE = `CASE
  WHEN order_month BETWEEN $1::date AND $2::date THEN 'current'
  WHEN order_month BETWEEN $3::date AND $4::date THEN 'previous'
  WHEN order_month BETWEEN $5::date AND $6::date THEN 'lastYear'
END`;
const PERIOD_FILTER = `(order_month BETWEEN $1::date AND $2::date
  OR order_month BETWEEN $3::date AND $4::date
  OR order_month BETWEEN $5::date AND $6::date)`;
const periodParams = (p) => [p.current.from, p.current.to, p.previous.from, p.previous.to, p.lastYear.from, p.lastYear.to];

/** Every month: paid revenue, orders, customers, AOV and refunds. */
export function monthlyMetrics() {
  return query(`
    SELECT to_char(order_month, 'YYYY-MM')                              AS month,
           coalesce(sum(total) FILTER (WHERE is_revenue), 0)            AS revenue,
           count(*) FILTER (WHERE is_revenue)::int                      AS orders,
           count(DISTINCT customer_id) FILTER (WHERE is_revenue)::int   AS customers,
           round(coalesce(avg(total) FILTER (WHERE is_revenue), 0), 2)  AS aov,
           count(*)::int                                                AS "allOrders",
           count(*) FILTER (WHERE order_status = 'refunded')::int       AS refunds
    FROM order_facts
    GROUP BY order_month
    ORDER BY order_month`);
}

/** Revenue, units and gross profit per category and period. */
export function categoryByPeriod(periods) {
  return query(`
    SELECT category_name AS name, ${PERIOD_CASE} AS period,
           sum(line_total) AS revenue, sum(quantity)::int AS units, sum(line_gross_profit) AS profit
    FROM sales_line_facts
    WHERE is_revenue AND ${PERIOD_FILTER}
    GROUP BY 1, 2
    ORDER BY 1, 2`, periodParams(periods));
}

/** Revenue, units, gross profit and orders per product and period. */
export function productByPeriod(periods) {
  return query(`
    SELECT product_name AS name, category_name AS category, ${PERIOD_CASE} AS period,
           sum(line_total) AS revenue, sum(quantity)::int AS units, sum(line_gross_profit) AS profit,
           count(DISTINCT order_id)::int AS orders
    FROM sales_line_facts
    WHERE is_revenue AND ${PERIOD_FILTER}
    GROUP BY 1, 2, 3
    ORDER BY 1, 3`, periodParams(periods));
}

/** Revenue and orders per sales channel, customer segment and region, by period. */
export function dimensionsByPeriod(periods) {
  const part = (dim, col) => `
    SELECT '${dim}' AS dimension, ${col}::text AS name, ${PERIOD_CASE} AS period,
           sum(total) AS revenue, count(*)::int AS orders
    FROM order_facts WHERE is_revenue AND ${PERIOD_FILTER} GROUP BY 1, 2, 3`;
  return query(`${part('channel', 'channel')} UNION ALL ${part('segment', 'customer_segment')} UNION ALL ${part('region', 'customer_region')}
    ORDER BY 1, 2, 3`, periodParams(periods));
}

/**
 * Customer revenue distribution over a window: one row per paying customer (revenue, orders),
 * highest first. Concentration and repeat-purchase figures are computed from these in code.
 */
export function customerRevenue({ from, to }) {
  return query(`
    SELECT customer_id AS id, sum(total) AS revenue, count(*)::int AS orders
    FROM order_facts
    WHERE is_revenue AND order_month BETWEEN $1::date AND $2::date
    GROUP BY customer_id
    ORDER BY revenue DESC, customer_id`, [from, to]);
}

/** Paid revenue and orders for every day of a window (days without orders included as 0). */
export function dailyRevenue({ from, to }) {
  return query(`
    SELECT to_char(d, 'YYYY-MM-DD') AS day, extract(isodow FROM d)::int AS dow,
           coalesce(sum(f.total), 0) AS revenue, count(f.order_id)::int AS orders
    FROM generate_series($1::date, ($2::date + interval '1 month' - interval '1 day')::date, interval '1 day') AS d
    LEFT JOIN order_facts f ON f.is_revenue AND (f.order_date AT TIME ZONE 'UTC')::date = d::date
    GROUP BY d
    ORDER BY d`, [from, to]);
}

/** The last day with an order (UTC), 'YYYY-MM-DD'. */
export async function lastOrderDay() {
  const rows = await query(`SELECT to_char(max(order_date AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day FROM orders`);
  return rows[0]?.day ?? null;
}

/** Catalog status per product: list price, current stock and whether it is active. */
export function productCatalog() {
  return query(`SELECT name, price, stock_quantity AS stock, is_active AS "isActive" FROM products`);
}
