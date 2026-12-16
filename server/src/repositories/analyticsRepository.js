import { query, queryOne } from '../db/pool.js';
import { Where } from './filters.js';

/**
 * Reusable analytics queries over the order_facts and sales_line_facts views
 * (see migration 002 for the revenue rules). Every function takes an optional
 * { from, to } date range (UTC days, inclusive).
 */

export function datasetCounts() {
  return queryOne(`
    SELECT (SELECT count(*) FROM categories)::int  AS categories,
           (SELECT count(*) FROM products)::int    AS products,
           (SELECT count(*) FROM customers)::int   AS customers,
           (SELECT count(*) FROM orders)::int      AS orders,
           (SELECT count(*) FROM order_items)::int AS "orderItems",
           (SELECT count(*) FROM payments)::int    AS payments,
           (SELECT min(order_date) FROM orders)    AS "firstOrderDate",
           (SELECT max(order_date) FROM orders)    AS "lastOrderDate"`);
}

/** Headline KPIs: revenue, order counts, AOV, refunds, item gross profit. */
export async function revenueSummary(range = {}) {
  const where = new Where().dateRange('order_date', range);
  const lineWhere = new Where().dateRange('order_date', range).raw('is_revenue');
  const [summary, profit] = await Promise.all([
    queryOne(
    `SELECT
       count(*)::int                                              AS "totalOrders",
       count(*) FILTER (WHERE is_revenue)::int                    AS "paidOrders",
       coalesce(sum(total)    FILTER (WHERE is_revenue), 0)       AS "netRevenue",
       coalesce(sum(subtotal) FILTER (WHERE is_revenue), 0)       AS "grossSales",
       coalesce(sum(discount) FILTER (WHERE is_revenue), 0)       AS discounts,
       coalesce(sum(shipping_fee) FILTER (WHERE is_revenue), 0)   AS "shippingFees",
       coalesce(sum(tax)      FILTER (WHERE is_revenue), 0)       AS tax,
       round(coalesce(avg(total) FILTER (WHERE is_revenue), 0), 2) AS "averageOrderValue",
       count(DISTINCT customer_id) FILTER (WHERE is_revenue)::int AS "payingCustomers",
       count(*) FILTER (WHERE order_status = 'cancelled')::int    AS "cancelledOrders",
       count(*) FILTER (WHERE order_status = 'refunded')::int     AS "refundedOrders",
       coalesce(sum(total) FILTER (WHERE payment_status = 'refunded'), 0) AS "refundedAmount"
     FROM order_facts ${where}`,
      where.params,
    ),
    queryOne(
      `SELECT coalesce(sum(line_gross_profit), 0) AS "itemGrossProfit", coalesce(sum(quantity), 0)::int AS "unitsSold"
       FROM sales_line_facts ${lineWhere}`,
      lineWhere.params,
    ),
  ]);
  return { ...summary, ...profit };
}

/** Sales per calendar month or year (UTC). */
export function salesByPeriod(granularity, range = {}) {
  const unit = granularity === 'year' ? 'year' : 'month';
  const where = new Where().dateRange('order_date', range);
  return query(
    `SELECT
       to_char(date_trunc('${unit}', order_date AT TIME ZONE 'UTC'), '${unit === 'year' ? 'YYYY' : 'YYYY-MM'}') AS period,
       count(*)::int                                              AS orders,
       count(*) FILTER (WHERE is_revenue)::int                    AS "paidOrders",
       coalesce(sum(total) FILTER (WHERE is_revenue), 0)          AS revenue,
       round(coalesce(avg(total) FILTER (WHERE is_revenue), 0), 2) AS "averageOrderValue",
       count(DISTINCT customer_id) FILTER (WHERE is_revenue)::int AS customers
     FROM order_facts ${where}
     GROUP BY 1
     ORDER BY 1`,
    where.params,
  );
}

export function topProducts({ limit, sortBy, ...range }) {
  const where = new Where().dateRange('order_date', range).raw('is_revenue');
  const orderBy = sortBy === 'units' ? '"unitsSold" DESC, revenue DESC' : 'revenue DESC, "unitsSold" DESC';
  return query(
    `SELECT product_id AS "productId", product_name AS "productName",
            category_id AS "categoryId", category_name AS "categoryName",
            sum(quantity)::int                AS "unitsSold",
            count(DISTINCT order_id)::int     AS orders,
            sum(line_total)                   AS revenue,
            sum(line_gross_profit)            AS "grossProfit"
     FROM sales_line_facts ${where}
     GROUP BY product_id, product_name, category_id, category_name
     ORDER BY ${orderBy}, product_id
     LIMIT ${where.param(limit)}`,
    where.params,
  );
}

export function topCustomers({ limit, ...range }) {
  const where = new Where().dateRange('f.order_date', range).raw('f.is_revenue');
  return query(
    `SELECT c.id AS "customerId", c.first_name || ' ' || c.last_name AS name, c.email,
            c.segment, c.region, c.city,
            count(*)::int                     AS orders,
            sum(f.total)                      AS revenue,
            round(avg(f.total), 2)            AS "averageOrderValue",
            min(f.order_date)                 AS "firstOrderDate",
            max(f.order_date)                 AS "lastOrderDate"
     FROM order_facts f
     JOIN customers c ON c.id = f.customer_id
     ${where}
     GROUP BY c.id
     ORDER BY revenue DESC, c.id
     LIMIT ${where.param(limit)}`,
    where.params,
  );
}

export function revenueByCategory(range = {}) {
  const where = new Where().dateRange('order_date', range).raw('is_revenue');
  return query(
    `SELECT category_id AS "categoryId", category_name AS "categoryName",
            sum(line_total)                   AS revenue,
            sum(quantity)::int                AS "unitsSold",
            count(DISTINCT order_id)::int     AS orders,
            sum(line_gross_profit)            AS "grossProfit",
            round(100 * sum(line_total) / nullif(sum(sum(line_total)) OVER (), 0), 2) AS "revenueSharePct"
     FROM sales_line_facts ${where}
     GROUP BY category_id, category_name
     ORDER BY revenue DESC`,
    where.params,
  );
}

/** Orders by status and by channel. */
export async function orderBreakdown(range = {}) {
  const w1 = new Where().dateRange('order_date', range);
  const w2 = new Where().dateRange('order_date', range);
  const [byStatus, byChannel] = await Promise.all([
    query(
      `SELECT order_status AS status, count(*)::int AS orders, sum(total) AS "orderValue",
              round(100.0 * count(*) / sum(count(*)) OVER (), 2) AS "sharePct"
       FROM order_facts ${w1} GROUP BY 1 ORDER BY orders DESC`,
      w1.params,
    ),
    query(
      `SELECT channel, count(*)::int AS orders,
              coalesce(sum(total) FILTER (WHERE is_revenue), 0) AS revenue,
              round(coalesce(avg(total) FILTER (WHERE is_revenue), 0), 2) AS "averageOrderValue"
       FROM order_facts ${w2} GROUP BY 1 ORDER BY orders DESC`,
      w2.params,
    ),
  ]);
  return { byStatus, byChannel };
}

/** Payments by method and by status (dated by their order's date). */
export async function paymentBreakdown(range = {}) {
  const w1 = new Where().dateRange('o.order_date', range);
  const w2 = new Where().dateRange('o.order_date', range);
  const [byMethod, byStatus] = await Promise.all([
    query(
      `SELECT p.method, count(*)::int AS payments,
              coalesce(sum(p.amount) FILTER (WHERE p.status = 'completed'), 0) AS "completedAmount",
              round(100.0 * count(*) FILTER (WHERE p.status = 'completed') / count(*), 2) AS "successRatePct",
              round(100.0 * count(*) FILTER (WHERE p.status = 'refunded') / count(*), 2) AS "refundRatePct"
       FROM payments p JOIN orders o ON o.id = p.order_id ${w1}
       GROUP BY 1 ORDER BY payments DESC`,
      w1.params,
    ),
    query(
      `SELECT p.status, count(*)::int AS payments, sum(p.amount) AS amount,
              round(100.0 * count(*) / sum(count(*)) OVER (), 2) AS "sharePct"
       FROM payments p JOIN orders o ON o.id = p.order_id ${w2}
       GROUP BY 1 ORDER BY payments DESC`,
      w2.params,
    ),
  ]);
  return { byMethod, byStatus };
}
