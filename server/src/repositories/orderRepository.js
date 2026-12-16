import { query, queryOne } from '../db/pool.js';
import { Where } from './filters.js';

const COLUMNS = `
  o.id, o.customer_id AS "customerId", o.order_date AS "orderDate", o.status, o.channel, o.currency,
  o.discount_code AS "discountCode", o.subtotal, o.discount, o.shipping_fee AS "shippingFee", o.tax, o.total,
  o.shipping_city AS "shippingCity", o.shipping_state AS "shippingState", o.shipping_country AS "shippingCountry"`;

const filters = ({ status, customerId, from, to }) =>
  new Where().eq('o.status', status).eq('o.customer_id', customerId).dateRange('o.order_date', { from, to });

export async function findOrders({ limit, offset, ...filter }) {
  const where = filters(filter);
  const countWhere = filters(filter);
  const [rows, total] = await Promise.all([
    query(
      `SELECT ${COLUMNS} FROM orders o ${where}
       ORDER BY o.order_date DESC, o.id DESC
       LIMIT ${where.param(limit)} OFFSET ${where.param(offset)}`,
      where.params,
    ),
    queryOne(`SELECT count(*)::int AS n FROM orders o ${countWhere}`, countWhere.params),
  ]);
  return { rows, total: total.n };
}

export function findOrderById(id) {
  return queryOne(`SELECT ${COLUMNS} FROM orders o WHERE o.id = $1`, [id]);
}

export function findOrderItems(orderId) {
  return query(
    `SELECT i.id, i.order_id AS "orderId", i.product_id AS "productId", p.name AS "productName",
            i.quantity, i.unit_price AS "unitPrice", i.line_total AS "lineTotal"
     FROM order_items i JOIN products p ON p.id = i.product_id
     WHERE i.order_id = $1
     ORDER BY i.id`,
    [orderId],
  );
}
