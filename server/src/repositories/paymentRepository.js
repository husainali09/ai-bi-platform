import { query, queryOne } from '../db/pool.js';
import { Where } from './filters.js';

const COLUMNS = `
  p.id, p.order_id AS "orderId", p.amount, p.currency, p.method, p.status,
  p.transaction_ref AS "transactionRef", p.paid_at AS "paidAt", p.refunded_at AS "refundedAt"`;

const filters = ({ status, method }) => new Where().eq('p.status', status).eq('p.method', method);

export async function findPayments({ limit, offset, ...filter }) {
  const where = filters(filter);
  const countWhere = filters(filter);
  const [rows, total] = await Promise.all([
    query(
      `SELECT ${COLUMNS} FROM payments p ${where}
       ORDER BY p.paid_at DESC NULLS FIRST, p.id DESC
       LIMIT ${where.param(limit)} OFFSET ${where.param(offset)}`,
      where.params,
    ),
    queryOne(`SELECT count(*)::int AS n FROM payments p ${countWhere}`, countWhere.params),
  ]);
  return { rows, total: total.n };
}

export function findPaymentByOrderId(orderId) {
  return queryOne(`SELECT ${COLUMNS} FROM payments p WHERE p.order_id = $1`, [orderId]);
}
