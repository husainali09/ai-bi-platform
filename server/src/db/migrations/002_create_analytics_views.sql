-- 002: analytics views. They define "revenue" once, so every query (and later the
-- AI layer) uses the same rules:
--   * An order counts as revenue when its payment status is 'completed'.
--     Pending, voided (cancelled orders) and refunded payments are excluded.
--   * Net revenue = orders.total (after discount, incl. shipping and tax).
--   * Product / category revenue = order_items.line_total (gross item sales,
--     before order-level discounts, shipping and tax).

CREATE VIEW order_facts AS
SELECT
  o.id                                   AS order_id,
  o.customer_id,
  o.order_date,
  date_trunc('month', o.order_date AT TIME ZONE 'UTC')::date AS order_month,
  extract(year FROM o.order_date AT TIME ZONE 'UTC')::int    AS order_year,
  o.status                               AS order_status,
  o.channel,
  o.subtotal,
  o.discount,
  o.shipping_fee,
  o.tax,
  o.total,
  p.status                               AS payment_status,
  p.method                               AS payment_method,
  (p.status = 'completed')               AS is_revenue,
  c.segment                              AS customer_segment,
  c.region                               AS customer_region
FROM orders o
JOIN customers c ON c.id = o.customer_id
LEFT JOIN payments p ON p.order_id = o.id;

CREATE VIEW sales_line_facts AS
SELECT
  oi.id                                  AS order_item_id,
  oi.order_id,
  f.order_date,
  f.order_month,
  f.order_year,
  f.customer_id,
  f.is_revenue,
  oi.product_id,
  pr.name                                AS product_name,
  pr.category_id,
  cat.name                               AS category_name,
  oi.quantity,
  oi.unit_price,
  oi.line_total,
  (pr.cost * oi.quantity)::numeric(12,2) AS line_cost,
  (oi.line_total - pr.cost * oi.quantity)::numeric(12,2) AS line_gross_profit
FROM order_items oi
JOIN order_facts f ON f.order_id = oi.order_id
JOIN products pr   ON pr.id = oi.product_id
JOIN categories cat ON cat.id = pr.category_id;

COMMENT ON VIEW order_facts IS 'Orders joined with payment and customer attributes; is_revenue marks orders whose payment completed.';
COMMENT ON VIEW sales_line_facts IS 'Order lines with product, category, cost and the parent order revenue flag.';
