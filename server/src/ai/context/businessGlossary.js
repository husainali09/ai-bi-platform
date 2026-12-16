/**
 * Business definitions the database can't express by itself. They are part of
 * every Text-to-SQL prompt, so "revenue", "top customer" etc. mean the same
 * thing in every generated query (and match the /api/analytics endpoints).
 */
export const BUSINESS_DESCRIPTION = `Northwind Outfitters is a fictional US e-commerce store (synthetic data) selling
electronics, home goods, apparel, furniture and more to consumers and businesses. All money is in USD.`;

export const DEFINITIONS = [
  ['Revenue order', 'An order whose payment status is \'completed\'. order_facts.is_revenue = true marks these. Pending, voided (cancelled orders) and refunded payments are NOT revenue.'],
  ['Net revenue', 'SUM(orders.total) over revenue orders (after discounts, including shipping and tax). Use SUM(order_facts.total) WHERE is_revenue.'],
  ['Gross sales', 'SUM(orders.subtotal) over revenue orders (item value before discounts, shipping and tax).'],
  ['Product / category revenue', 'SUM(order_items.line_total) over lines of revenue orders - sales_line_facts.line_total WHERE is_revenue. This is before order-level discounts, so it does not add up to net revenue.'],
  ['Units sold', 'SUM(order_items.quantity) over lines of revenue orders.'],
  ['Gross profit', 'Item level: SUM(sales_line_facts.line_gross_profit) WHERE is_revenue (line_total minus products.cost x quantity).'],
  ['Average order value (AOV)', 'AVG(orders.total) over revenue orders.'],
  ['Top customers', 'Ranked by net revenue from their revenue orders, unless the question says otherwise (e.g. by order count).'],
  ['Top / best-selling products', 'Ranked by product revenue unless the question says "units" or "quantity".'],
  ['Refund rate', 'Refunded payments / all payments (or refunded orders / all orders), as a percentage.'],
  ['Cancellation rate', 'Orders with status \'cancelled\' / all orders.'],
  ['Active product', 'products.is_active = true.'],
  ['Customer tenure / new customers', 'Based on customers.signup_date.'],
];

export const STATUS_MEANINGS = [
  ['orders.status', "pending (awaiting payment), processing, shipped, delivered, cancelled (payment voided), refunded (payment refunded)"],
  ['payments.status', "pending (not yet paid, paid_at is NULL), completed (counts as revenue), voided (order cancelled), refunded (refunded_at is set)"],
  ['payments.method', 'credit_card, debit_card, paypal, apple_pay, bank_transfer'],
  ['orders.channel', 'web, mobile_app, marketplace'],
  ['customers.segment', 'consumer, small_business, corporate'],
  ['customers.region', 'Northeast, Midwest, South, West (US census regions)'],
  ['customers.acquisition_channel', 'organic_search, paid_ads, social, referral, email'],
];

export const CONVENTIONS = [
  'All timestamps are TIMESTAMPTZ stored in UTC. Group by calendar periods in UTC: date_trunc(\'month\', order_date AT TIME ZONE \'UTC\'). order_facts already has order_month (date) and order_year (int).',
  'An order\'s date is orders.order_date. A payment\'s date is payments.paid_at (NULL while pending).',
  'Money columns are NUMERIC(12,2); round averages and ratios with round(x, 2).',
  'Relative dates ("last month", "this year") are relative to the current date given with the question, unless the data ends earlier - then say so in assumptions.',
  'Customer names are first_name || \' \' || last_name.',
];

/**
 * Worked examples (verified against the database) that show the conventions in use:
 * parameter placeholders, half-open date ranges, the revenue rule and the result description.
 * Relative dates are resolved against the example's own "asked on" date.
 */
export const EXAMPLES = [
  {
    question: 'What was our net revenue in 2025?',
    askedOn: '2026-03-10',
    sql: `SELECT round(sum(total), 2) AS net_revenue
FROM bi.order_facts
WHERE is_revenue
  AND order_date >= $1::date
  AND order_date < $2::date`,
    parameters: [
      ['start_date', 'date', '2025-01-01', 'First day of 2025 (inclusive)'],
      ['end_date', 'date', '2026-01-01', 'Day after the last day of 2025 (exclusive)'],
    ],
    result: 'single_value: net_revenue numeric (USD)',
  },
  {
    question: 'Top 5 products by revenue last month',
    askedOn: '2026-03-10',
    sql: `SELECT product_id,
       product_name,
       category_name,
       sum(quantity) AS units_sold,
       round(sum(line_total), 2) AS revenue
FROM bi.sales_line_facts
WHERE is_revenue
  AND order_date >= $1::date
  AND order_date < $2::date
GROUP BY product_id, product_name, category_name
ORDER BY revenue DESC, product_id
LIMIT $3::integer`,
    parameters: [
      ['start_date', 'date', '2026-02-01', 'First day of last month (inclusive)'],
      ['end_date', 'date', '2026-03-01', 'First day of this month (exclusive)'],
      ['limit', 'integer', '5', 'Number of products to return'],
    ],
    result: 'table, up to 5 rows (one per product): product_id integer, product_name text, category_name text, units_sold bigint, revenue numeric (USD)',
  },
  {
    question: 'Monthly revenue and paid orders for the last 6 months from customers acquired through paid ads',
    askedOn: '2026-03-10',
    sql: `SELECT f.order_month,
       count(*) AS paid_orders,
       round(sum(f.total), 2) AS revenue
FROM bi.order_facts AS f
JOIN bi.customers AS c ON c.id = f.customer_id
WHERE f.is_revenue
  AND c.acquisition_channel = $1::text
  AND f.order_date >= $2::date
  AND f.order_date < $3::date
GROUP BY f.order_month
ORDER BY f.order_month`,
    parameters: [
      ['acquisition_channel', 'text', 'paid_ads', 'How the customer was acquired'],
      ['start_date', 'date', '2025-09-01', 'First day of the 6 full months before this month (inclusive)'],
      ['end_date', 'date', '2026-03-01', 'First day of this month (exclusive)'],
    ],
    result: 'time_series, up to 6 rows (one per month): order_month date, paid_orders bigint, revenue numeric (USD)',
  },
];
