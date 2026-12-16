/**
 * Checks the data inside PostgreSQL (not the JSON files): row counts plus the
 * cross-table rules that a CHECK constraint can't express.
 *
 *   npm run db:verify
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closePool, query } from './pool.js';

const CHECKS = [
  ['orders without items', `SELECT count(*)::int AS n FROM orders o WHERE NOT EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id)`],
  ['orders whose subtotal != sum of line totals', `
    SELECT count(*)::int AS n FROM orders o
    JOIN (SELECT order_id, sum(line_total) AS s FROM order_items GROUP BY order_id) i ON i.order_id = o.id
    WHERE i.s <> o.subtotal`],
  ['order lines priced differently from the product', `
    SELECT count(*)::int AS n FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.unit_price <> p.price`],
  ['orders without exactly one payment', `
    SELECT count(*)::int AS n FROM orders o WHERE (SELECT count(*) FROM payments p WHERE p.order_id = o.id) <> 1`],
  ['payments not equal to the order total', `
    SELECT count(*)::int AS n FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.amount <> o.total`],
  ['payment status not matching order status', `
    SELECT count(*)::int AS n FROM payments p JOIN orders o ON o.id = p.order_id
    WHERE p.status <> CASE o.status WHEN 'cancelled' THEN 'voided' WHEN 'refunded' THEN 'refunded'
                                    WHEN 'pending' THEN 'pending' ELSE 'completed' END`],
  ['orders placed before the customer signed up', `
    SELECT count(*)::int AS n FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.order_date < c.signup_date`],
  ['payments made before their order', `
    SELECT count(*)::int AS n FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.paid_at < o.order_date`],
];

export async function verify({ log = console.log } = {}) {
  const counts = await query(`
    SELECT 'categories' AS t, count(*)::int AS n FROM categories UNION ALL
    SELECT 'products', count(*)::int FROM products UNION ALL
    SELECT 'customers', count(*)::int FROM customers UNION ALL
    SELECT 'orders', count(*)::int FROM orders UNION ALL
    SELECT 'order_items', count(*)::int FROM order_items UNION ALL
    SELECT 'payments', count(*)::int FROM payments`);
  log(counts.map((r) => `${r.t}=${r.n}`).join(' '));

  let failures = 0;
  for (const [label, sql] of CHECKS) {
    const [{ n }] = await query(sql);
    if (n > 0) failures++;
    log(`${n === 0 ? 'ok  ' : 'FAIL'} ${label}${n ? `: ${n}` : ''}`);
  }
  return failures;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const failures = await verify();
    console.log(failures ? `${failures} check(s) failed.` : 'All database consistency checks passed.');
    if (failures) process.exitCode = 1;
  } catch (err) {
    console.error(`Verification failed: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
