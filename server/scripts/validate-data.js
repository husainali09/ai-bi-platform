/**
 * Checks the dummy datasets in src/data/*.json for internal consistency.
 * Exits with code 1 and lists every problem if any check fails.
 *
 *   npm run data:validate
 */
import { loadSeedData } from '../src/db/seeds/seedData.js';

const { categories, products, customers, orders, orderItems, payments } = await loadSeedData();
const errors = [];
const fail = (msg) => errors.push(msg);
const cents = (n) => Math.round(n * 100);
const isMoney = (n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(cents(n) - n * 100) < 1e-6;

const checkUniqueIds = (name, rows) => {
  const ids = new Set();
  for (const row of rows) {
    if (typeof row.id !== 'string' || !row.id) fail(`${name}: record without id`);
    else if (ids.has(row.id)) fail(`${name}: duplicate id ${row.id}`);
    ids.add(row.id);
  }
  return ids;
};

const categoryIds = checkUniqueIds('categories', categories);
const productIds = checkUniqueIds('products', products);
const customerIds = checkUniqueIds('customers', customers);
const orderIds = checkUniqueIds('orders', orders);
checkUniqueIds('orderItems', orderItems);
checkUniqueIds('payments', payments);

const unique = (name, rows, field) => {
  const seen = new Set();
  for (const r of rows) {
    if (seen.has(r[field])) fail(`${name}: duplicate ${field} ${r[field]}`);
    seen.add(r[field]);
  }
};
unique('products', products, 'sku');
unique('customers', customers, 'email');
unique('payments', payments, 'transactionRef');

// products
for (const p of products) {
  if (!categoryIds.has(p.categoryId)) fail(`product ${p.id}: unknown categoryId ${p.categoryId}`);
  if (!isMoney(p.price) || p.price <= 0) fail(`product ${p.id}: bad price ${p.price}`);
  if (!isMoney(p.cost) || p.cost <= 0 || p.cost >= p.price) fail(`product ${p.id}: cost ${p.cost} not below price ${p.price}`);
  if (!Number.isInteger(p.stockQuantity) || p.stockQuantity < 0) fail(`product ${p.id}: bad stockQuantity`);
}
const productById = new Map(products.map((p) => [p.id, p]));
const customerById = new Map(customers.map((c) => [c.id, c]));

// order items
const itemsByOrder = new Map();
for (const item of orderItems) {
  if (!orderIds.has(item.orderId)) fail(`item ${item.id}: unknown orderId ${item.orderId}`);
  const product = productById.get(item.productId);
  if (!product) fail(`item ${item.id}: unknown productId ${item.productId}`);
  else if (cents(item.unitPrice) !== cents(product.price)) fail(`item ${item.id}: unitPrice ${item.unitPrice} != product price ${product.price}`);
  if (!Number.isInteger(item.quantity) || item.quantity < 1) fail(`item ${item.id}: bad quantity`);
  if (cents(item.lineTotal) !== cents(item.unitPrice) * item.quantity) fail(`item ${item.id}: lineTotal != unitPrice x quantity`);
  if (!itemsByOrder.has(item.orderId)) itemsByOrder.set(item.orderId, []);
  itemsByOrder.get(item.orderId).push(item);
}

// orders
for (const o of orders) {
  const customer = customerById.get(o.customerId);
  if (!customer) fail(`order ${o.id}: unknown customerId ${o.customerId}`);
  else if (Date.parse(o.orderDate) < Date.parse(customer.signupDate)) fail(`order ${o.id}: placed before customer signed up`);
  const items = itemsByOrder.get(o.id) ?? [];
  if (items.length === 0) fail(`order ${o.id}: has no items`);
  const productsInOrder = items.map((i) => i.productId);
  if (new Set(productsInOrder).size !== productsInOrder.length) fail(`order ${o.id}: repeats a product across lines`);
  const subtotal = items.reduce((s, i) => s + cents(i.lineTotal), 0);
  if (subtotal !== cents(o.subtotal)) fail(`order ${o.id}: subtotal ${o.subtotal} != sum of items ${subtotal / 100}`);
  for (const f of ['subtotal', 'discount', 'shippingFee', 'tax', 'total']) {
    if (!isMoney(o[f]) || o[f] < 0) fail(`order ${o.id}: bad ${f} ${o[f]}`);
  }
  const expectedTotal = cents(o.subtotal) - cents(o.discount) + cents(o.shippingFee) + cents(o.tax);
  if (expectedTotal !== cents(o.total)) fail(`order ${o.id}: total ${o.total} != subtotal - discount + shipping + tax (${expectedTotal / 100})`);
}

// payments: exactly one per order, for the order total
const statusMap = { cancelled: 'voided', refunded: 'refunded', pending: 'pending' };
const orderById = new Map(orders.map((o) => [o.id, o]));
const paymentsByOrder = new Map();
for (const p of payments) {
  const order = orderById.get(p.orderId);
  if (!order) { fail(`payment ${p.id}: unknown orderId ${p.orderId}`); continue; }
  paymentsByOrder.set(p.orderId, (paymentsByOrder.get(p.orderId) ?? 0) + 1);
  if (cents(p.amount) !== cents(order.total)) fail(`payment ${p.id}: amount ${p.amount} != order total ${order.total}`);
  if (p.currency !== order.currency) fail(`payment ${p.id}: currency mismatch`);
  const expected = statusMap[order.status] ?? 'completed';
  if (p.status !== expected) fail(`payment ${p.id}: status ${p.status} but order is ${order.status} (expected ${expected})`);
  if (p.status === 'pending' ? p.paidAt !== null : Date.parse(p.paidAt) < Date.parse(order.orderDate)) fail(`payment ${p.id}: paidAt inconsistent with order`);
  if ((p.status === 'refunded') !== (p.refundedAt !== null)) fail(`payment ${p.id}: refundedAt inconsistent with status`);
  if (p.refundedAt && Date.parse(p.refundedAt) <= Date.parse(p.paidAt)) fail(`payment ${p.id}: refunded before it was paid`);
}
for (const o of orders) {
  const n = paymentsByOrder.get(o.id) ?? 0;
  if (n !== 1) fail(`order ${o.id}: has ${n} payments (expected 1)`);
}

const counts = { categories, products, customers, orders, orderItems, payments };
console.log(Object.entries(counts).map(([k, v]) => `${k}=${v.length}`).join(' '));
if (errors.length) {
  console.error(`\n${errors.length} consistency problem(s):`);
  for (const e of errors.slice(0, 50)) console.error(` - ${e}`);
  process.exit(1);
}
console.log('All dataset consistency checks passed.');
