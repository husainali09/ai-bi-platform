/**
 * Loads the synthetic datasets from src/data/*.json into PostgreSQL.
 *
 *   npm run db:seed     replaces all business data (empties the tables, then inserts, in one transaction)
 *
 * Refuses to run when NODE_ENV=production unless --force is given.
 * Rows go in foreign-key order, in multi-row INSERT batches.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import env from '../config/env.js';
import dbConfig from '../config/database.js';
import { closePool, withTransaction } from './pool.js';
import { loadSeedData } from './seeds/seedData.js';

const BATCH_SIZE = 1000;

/** [table, JSON dataset, { column: JSON field }] in foreign-key order */
const TABLES = [
  ['categories', 'categories', { id: 'id', name: 'name', slug: 'slug', description: 'description', created_at: 'createdAt' }],
  ['products', 'products', {
    id: 'id', sku: 'sku', name: 'name', category_id: 'categoryId', price: 'price', cost: 'cost',
    stock_quantity: 'stockQuantity', is_active: 'isActive', created_at: 'createdAt',
  }],
  ['customers', 'customers', {
    id: 'id', first_name: 'firstName', last_name: 'lastName', email: 'email', phone: 'phone', city: 'city',
    state: 'state', country: 'country', region: 'region', segment: 'segment',
    acquisition_channel: 'acquisitionChannel', signup_date: 'signupDate',
  }],
  ['orders', 'orders', {
    id: 'id', customer_id: 'customerId', order_date: 'orderDate', status: 'status', channel: 'channel',
    currency: 'currency', discount_code: 'discountCode', subtotal: 'subtotal', discount: 'discount',
    shipping_fee: 'shippingFee', tax: 'tax', total: 'total', shipping_city: 'shippingCity',
    shipping_state: 'shippingState', shipping_country: 'shippingCountry',
  }],
  ['order_items', 'orderItems', {
    id: 'id', order_id: 'orderId', product_id: 'productId', quantity: 'quantity', unit_price: 'unitPrice', line_total: 'lineTotal',
  }],
  ['payments', 'payments', {
    id: 'id', order_id: 'orderId', amount: 'amount', currency: 'currency', method: 'method', status: 'status',
    transaction_ref: 'transactionRef', paid_at: 'paidAt', refunded_at: 'refundedAt',
  }],
];

async function insertRows(client, table, columnMap, rows) {
  const columns = Object.keys(columnMap);
  const fields = Object.values(columnMap);
  for (let start = 0; start < rows.length; start += BATCH_SIZE) {
    const batch = rows.slice(start, start + BATCH_SIZE);
    const values = [];
    const tuples = batch.map((row, r) => {
      for (const f of fields) values.push(row[f] ?? null);
      return `(${columns.map((_, c) => `$${r * columns.length + c + 1}`).join(', ')})`;
    });
    await client.query(`INSERT INTO ${table} (${columns.join(', ')}) VALUES ${tuples.join(', ')}`, values);
  }
}

export async function seed({ log = console.log } = {}) {
  const data = await loadSeedData();
  const started = performance.now();
  const tableList = TABLES.map(([t]) => t).join(', ');

  await withTransaction(async (client) => {
    await client.query(`SET LOCAL search_path TO "${dbConfig.schema}"`);
    await client.query(`TRUNCATE ${tableList}`);
    for (const [table, dataset, columnMap] of TABLES) {
      await insertRows(client, table, columnMap, data[dataset]);
      log(`${table.padEnd(12)} ${data[dataset].length} rows`);
    }
  });
  // Fresh planner statistics after a bulk load
  await withTransaction(async (client) => {
    await client.query(`SET LOCAL search_path TO "${dbConfig.schema}"`);
    await client.query(`ANALYZE ${tableList}`);
  });
  log(`Seeded schema "${dbConfig.schema}" in ${((performance.now() - started) / 1000).toFixed(1)}s`);
}

// CLI
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (env.nodeEnv === 'production' && !process.argv.includes('--force')) {
      throw new Error('Refusing to replace data with NODE_ENV=production (pass --force to override)');
    }
    await seed();
  } catch (err) {
    console.error(`Seeding failed: ${err.message}`);
    if (err.code === '42P01') console.error('Tables are missing: run "npm run db:migrate" first.');
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
