/**
 * Regenerates the synthetic e-commerce datasets in src/data/*.json.
 * Deterministic (seeded PRNG): re-running produces identical files.
 *
 *   npm run data:generate     then   npm run db:seed   to load them into PostgreSQL
 *
 * Shapes the data so analytics are meaningful:
 *   - Jan 2024 – Nov 2026, ~20%/yr growth, Nov/Dec holiday peaks, summer dip
 *   - repeat buyers: a minority of customers place most orders
 *   - uneven product popularity (best sellers and long tail)
 * Money is computed in integer cents and written as dollars with 2 decimals.
 */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data');

// ---- seeded helpers -------------------------------------------------------
let seed = 20260101;
const rand = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (min, max) => min + Math.floor(rand() * (max - min + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const weighted = (pairs) => {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [value, w] of pairs) if ((r -= w) < 0) return value;
  return pairs.at(-1)[0];
};
/** Picks from `items` using precomputed cumulative weights (binary search). */
const weightedPicker = (items, weights) => {
  const cumulative = [];
  weights.reduce((sum, w, i) => (cumulative[i] = sum + w), 0);
  const total = cumulative.at(-1);
  return (limit = items.length) => {
    const max = limit === items.length ? total : cumulative[limit - 1];
    const r = rand() * max;
    let lo = 0;
    let hi = limit - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid] > r) hi = mid;
      else lo = mid + 1;
    }
    return items[lo];
  };
};
const pad = (n, width) => String(n).padStart(width, '0');
const dollars = (cents) => Math.round(cents) / 100;
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

// ---- categories -----------------------------------------------------------
const categoryDefs = [
  ['Electronics', 'Headphones, speakers, chargers and small gadgets'],
  ['Home & Kitchen', 'Cookware, storage and home essentials'],
  ['Apparel', 'Everyday clothing for men and women'],
  ['Sports & Outdoors', 'Fitness gear and outdoor equipment'],
  ['Beauty & Personal Care', 'Skincare, haircare and grooming'],
  ['Books & Stationery', 'Notebooks, planners and bestselling books'],
  ['Toys & Games', 'Board games, puzzles and kids toys'],
  ['Pet Supplies', 'Food, toys and accessories for pets'],
  ['Furniture', 'Desks, chairs and storage furniture'],
  ['Grocery & Gourmet', 'Coffee, tea, snacks and pantry staples'],
  ['Health & Wellness', 'Supplements, monitors and recovery gear'],
  ['Office Supplies', 'Desk accessories, printers and paper'],
];
const categories = categoryDefs.map(([name, description], i) => ({
  id: `CAT-${pad(i + 1, 3)}`,
  name,
  slug: name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-'),
  description,
  createdAt: '2021-12-01T09:00:00Z',
}));

// ---- products: [name, priceCents, popularity 1-10] -------------------------
const productDefs = {
  'CAT-001': [['Wireless Earbuds Pro', 7999, 10], ['Bluetooth Speaker Mini', 3999, 7], ['USB-C Fast Charger 65W', 2999, 9], ['Smart Fitness Band', 5999, 6], ['Noise-Cancelling Headphones', 14999, 6], ['Portable Power Bank 20000mAh', 4499, 7], ['4K Streaming Stick', 4999, 5], ['Mechanical Keyboard', 8999, 4]],
  'CAT-002': [['Nonstick Frying Pan 28cm', 3499, 6], ['Glass Food Storage Set', 2799, 5], ['Electric Kettle 1.7L', 3999, 5], ["Chef Knife 8\"", 4999, 4], ['Bamboo Cutting Board', 1999, 4], ['Air Fryer 5L', 8999, 8], ['Pour-Over Coffee Set', 3299, 3]],
  'CAT-003': [['Organic Cotton T-Shirt', 1999, 9], ['Slim Fit Chinos', 4499, 5], ['Hooded Sweatshirt', 3999, 6], ['Rain Jacket', 7999, 3], ['Merino Wool Socks (3-pack)', 2499, 6], ['Denim Jacket', 6999, 3], ['Running Shorts', 2499, 4]],
  'CAT-004': [['Yoga Mat 6mm', 2999, 6], ['Adjustable Dumbbells Pair', 12999, 3], ['Insulated Water Bottle 1L', 2499, 8], ['Camping Hammock', 3999, 2], ['Resistance Bands Set', 1999, 5], ['Trail Running Backpack', 6999, 2]],
  'CAT-005': [['Vitamin C Serum', 2499, 7], ['Hydrating Face Moisturizer', 1999, 6], ['Argan Oil Shampoo', 1499, 5], ['Electric Beard Trimmer', 4999, 3], ['SPF 50 Sunscreen', 1299, 5]],
  'CAT-006': [['Dotted Notebook A5', 1299, 5], ['Weekly Planner', 1799, 4], ['Fountain Pen Set', 3499, 2], ['The Data Driven Company (Hardcover)', 2899, 3], ['Sticky Notes Mega Pack', 899, 3]],
  'CAT-007': [['Strategy Board Game', 3999, 4], ['1000-Piece Jigsaw Puzzle', 1999, 4], ['Building Blocks Starter Kit', 4999, 5], ['Remote Control Car', 5499, 3], ['Plush Bear', 1799, 2]],
  'CAT-008': [['Grain-Free Dog Food 5kg', 3999, 6], ['Cat Scratching Post', 2999, 3], ['Interactive Dog Toy', 1499, 4], ['Orthopedic Pet Bed', 5999, 2]],
  'CAT-009': [['Ergonomic Office Chair', 24999, 3], ['Standing Desk Frame', 29999, 2], ['Bookshelf 5-Tier', 8999, 2], ['Bedside Table', 6999, 1]],
  'CAT-010': [['Single-Origin Coffee Beans 1kg', 2999, 7], ['Matcha Green Tea Powder', 2299, 3], ['Dark Chocolate Gift Box', 1999, 3], ['Organic Honey 500g', 1299, 2]],
  'CAT-011': [['Whey Protein 2kg', 5499, 5], ['Digital Blood Pressure Monitor', 4999, 2], ['Massage Gun', 9999, 4], ['Multivitamin 90 Tablets', 1999, 4]],
  'CAT-012': [['Wireless Mouse', 2499, 6], ['Laser Printer', 17999, 1], ['Copy Paper (5 reams)', 3499, 2], ['Monitor Stand with Drawer', 3999, 3]],
};
const products = [];
const productWeights = [];
for (const [categoryId, defs] of Object.entries(productDefs)) {
  for (const [name, priceCents, popularity] of defs) {
    const n = products.length + 1;
    const costCents = Math.round(priceCents * (0.38 + rand() * 0.25));
    products.push({
      id: `PRD-${pad(n, 4)}`,
      sku: `SKU-${categoryId.slice(4)}-${pad(n, 4)}`,
      name,
      categoryId,
      price: dollars(priceCents),
      cost: dollars(costCents),
      stockQuantity: int(0, 400),
      isActive: rand() > 0.04,
      createdAt: iso(Date.UTC(2022, int(0, 4), int(1, 28), 10)),
    });
    productWeights.push(popularity);
  }
}
const priceCents = new Map(products.map((p) => [p.id, Math.round(p.price * 100)]));
const activeIdx = products.map((p, i) => (p.isActive ? i : -1)).filter((i) => i >= 0);
const pickProduct = weightedPicker(activeIdx.map((i) => products[i]), activeIdx.map((i) => productWeights[i]));

// ---- customers ------------------------------------------------------------
const firstNames = ['Olivia', 'Liam', 'Emma', 'Noah', 'Ava', 'Ethan', 'Sophia', 'Mason', 'Isabella', 'Lucas', 'Mia', 'Aiden', 'Amelia', 'Elijah', 'Harper', 'James', 'Aria', 'Benjamin', 'Zara', 'Omar', 'Priya', 'Arjun', 'Mei', 'Hiroshi', 'Fatima', 'Diego', 'Lucia', 'Kwame', 'Nadia', 'Sven', 'Chloe', 'Daniel', 'Grace', 'Henry', 'Leila', 'Mateo', 'Nora', 'Ravi', 'Sara', 'Yusuf'];
const lastNames = ['Smith', 'Johnson', 'Garcia', 'Brown', 'Patel', 'Nguyen', 'Kim', 'Martinez', 'Lee', 'Wilson', 'Khan', 'Anderson', 'Thomas', 'Lopez', 'Chen', 'Okafor', 'Rossi', 'Novak', 'Silva', 'Haddad', 'Murphy', 'Cohen', 'Schmidt', 'Ali', 'Tanaka'];
const locations = [
  ['New York', 'NY', 'US', 'Northeast', 6], ['Boston', 'MA', 'US', 'Northeast', 3], ['Philadelphia', 'PA', 'US', 'Northeast', 3],
  ['Chicago', 'IL', 'US', 'Midwest', 4], ['Minneapolis', 'MN', 'US', 'Midwest', 2], ['Columbus', 'OH', 'US', 'Midwest', 2], ['Detroit', 'MI', 'US', 'Midwest', 2],
  ['Austin', 'TX', 'US', 'South', 3], ['Houston', 'TX', 'US', 'South', 3], ['Atlanta', 'GA', 'US', 'South', 3], ['Miami', 'FL', 'US', 'South', 3], ['Nashville', 'TN', 'US', 'South', 2],
  ['Seattle', 'WA', 'US', 'West', 3], ['San Francisco', 'CA', 'US', 'West', 3], ['Denver', 'CO', 'US', 'West', 2], ['Los Angeles', 'CA', 'US', 'West', 5], ['Phoenix', 'AZ', 'US', 'West', 2],
];
const pickLocation = weightedPicker(locations, locations.map((l) => l[4]));

const CUSTOMER_COUNT = 500;
const SIGNUP_START = Date.UTC(2022, 5, 1);
const SIGNUP_END = Date.UTC(2026, 9, 31);
const usedEmails = new Set();
const customers = [];
const customerWeights = [];
for (let i = 0; i < CUSTOMER_COUNT; i++) {
  const firstName = pick(firstNames);
  const lastName = pick(lastNames);
  let email = `${firstName}.${lastName}`.toLowerCase() + '@example.com';
  for (let k = 2; usedEmails.has(email); k++) email = `${firstName}.${lastName}${k}`.toLowerCase() + '@example.com';
  usedEmails.add(email);
  const [city, state, country, region] = pickLocation();
  // Sign-ups grow over time (more recent sign-ups are more likely)
  const signup = SIGNUP_START + Math.floor(rand() ** 0.8 * (SIGNUP_END - SIGNUP_START));
  const segment = weighted([['consumer', 72], ['small_business', 20], ['corporate', 8]]);
  customers.push({
    id: '', // assigned after sorting by signup date
    firstName,
    lastName,
    email,
    phone: `+1-555-${pad(int(100, 999), 3)}-${pad(int(0, 9999), 4)}`,
    city,
    state,
    country,
    region,
    segment,
    acquisitionChannel: weighted([['organic_search', 35], ['paid_ads', 25], ['social', 20], ['referral', 12], ['email', 8]]),
    signupDate: iso(signup),
  });
  // Purchase frequency: heavy-tailed, businesses buy more often
  customerWeights.push((1 / (0.12 + rand()) ** 1.1) * (segment === 'consumer' ? 1 : segment === 'small_business' ? 1.8 : 2.5));
}
// Sort by sign-up so ids follow sign-up order; keep weights aligned
const order = customers.map((_, i) => i).sort((a, b) => customers[a].signupDate.localeCompare(customers[b].signupDate));
const sortedCustomers = order.map((i, n) => ({ ...customers[i], id: `CUS-${pad(n + 1, 4)}` }));
const sortedWeights = order.map((i) => customerWeights[i]);
const signupMs = sortedCustomers.map((c) => Date.parse(c.signupDate));
const pickCustomer = weightedPicker(sortedCustomers, sortedWeights);

// ---- orders, order items, payments ----------------------------------------
const START = Date.UTC(2024, 0, 1);
const END = Date.UTC(2026, 10, 30, 23, 59, 59); // through Nov 2026
const BASE_ORDERS_PER_MONTH = 85;
const SEASONALITY = [0.85, 0.8, 0.95, 0.95, 1.0, 0.9, 0.85, 0.9, 1.0, 1.05, 1.45, 1.7]; // Jan..Dec
const YEARLY_GROWTH = 1.22;
const SHIPPING_THRESHOLD_CENTS = 10_000;
const SHIPPING_FEE_CENTS = 799;
const TAX_RATE = 0.08;

const drafts = [];
for (let y = 2024; y <= 2026; y++) {
  for (let m = 0; m < 12; m++) {
    const monthStart = Date.UTC(y, m, 1);
    if (monthStart > END) break;
    const monthEnd = Math.min(Date.UTC(y, m + 1, 1) - 1000, END);
    const yearsIn = (monthStart - START) / (365.25 * DAY);
    const expected = BASE_ORDERS_PER_MONTH * SEASONALITY[m] * YEARLY_GROWTH ** yearsIn;
    const count = Math.round(expected * (0.92 + rand() * 0.16));
    for (let k = 0; k < count; k++) {
      let ts = monthStart + Math.floor(rand() * (monthEnd - monthStart));
      // Only customers who signed up at least a day earlier can order
      let eligible = 0;
      while (eligible < signupMs.length && signupMs[eligible] < ts - DAY) eligible++;
      if (eligible === 0) continue;
      drafts.push({ ts, customer: pickCustomer(eligible) });
    }
  }
}
drafts.sort((a, b) => a.ts - b.ts);

const orders = [];
const orderItems = [];
const payments = [];

drafts.forEach(({ ts, customer }, idx) => {
  const id = `ORD-${pad(idx + 1, 5)}`;
  const ageDays = (END - ts) / DAY;
  let status = weighted([['delivered', 84], ['cancelled', 5], ['refunded', 5], ['shipped', 3], ['processing', 2], ['pending', 1]]);
  if (ageDays < 3) status = weighted([['pending', 30], ['processing', 40], ['shipped', 30]]);
  else if (ageDays < 10 && status === 'delivered') status = weighted([['shipped', 50], ['delivered', 50]]);
  else if (ageDays > 21 && ['pending', 'processing', 'shipped'].includes(status)) status = 'delivered';

  // Businesses buy bigger baskets
  const big = customer.segment !== 'consumer';
  const lineCount = weighted(big ? [[1, 30], [2, 30], [3, 25], [4, 15]] : [[1, 50], [2, 30], [3, 14], [4, 6]]);
  const chosen = new Set();
  while (chosen.size < lineCount) chosen.add(pickProduct().id);
  let subtotal = 0;
  for (const productId of chosen) {
    const quantity = weighted(big ? [[1, 45], [2, 25], [3, 15], [5, 10], [10, 5]] : [[1, 75], [2, 19], [3, 6]]);
    const unit = priceCents.get(productId);
    const line = unit * quantity;
    subtotal += line;
    orderItems.push({
      id: `ITM-${pad(orderItems.length + 1, 6)}`,
      orderId: id,
      productId,
      quantity,
      unitPrice: dollars(unit),
      lineTotal: dollars(line),
    });
  }

  const month = new Date(ts).getUTCMonth();
  const promo = month === 10 ? 2.5 : 1; // Black Friday month: more discounts
  const discountPct = weighted([[0, 75], [10, 15 * promo], [15, 7 * promo], [20, 3 * promo]]);
  const discount = Math.round((subtotal * discountPct) / 100);
  const shippingFee = subtotal >= SHIPPING_THRESHOLD_CENTS ? 0 : SHIPPING_FEE_CENTS;
  const tax = Math.round((subtotal - discount) * TAX_RATE);
  const total = subtotal - discount + shippingFee + tax;

  orders.push({
    id,
    customerId: customer.id,
    orderDate: iso(ts),
    status,
    channel: weighted([['web', 58 - (ts - START) / (100 * DAY)], ['mobile_app', 35 + (ts - START) / (100 * DAY)], ['marketplace', 7]]),
    currency: 'USD',
    discountCode: discountPct ? `SAVE${discountPct}` : null,
    subtotal: dollars(subtotal),
    discount: dollars(discount),
    shippingFee: dollars(shippingFee),
    tax: dollars(tax),
    total: dollars(total),
    shippingCity: customer.city,
    shippingState: customer.state,
    shippingCountry: customer.country,
  });

  const paymentStatus = { cancelled: 'voided', refunded: 'refunded', pending: 'pending' }[status] ?? 'completed';
  const paidAt = ts + int(0, 15) * 60_000;
  payments.push({
    id: `PAY-${pad(payments.length + 1, 5)}`,
    orderId: id,
    amount: dollars(total),
    currency: 'USD',
    method: weighted(big
      ? [['credit_card', 45], ['bank_transfer', 25], ['debit_card', 10], ['paypal', 15], ['apple_pay', 5]]
      : [['credit_card', 55], ['paypal', 18], ['debit_card', 15], ['apple_pay', 9], ['bank_transfer', 3]]),
    status: paymentStatus,
    transactionRef: `TXN-${pad(idx + 1, 6)}-${pad(int(0, 9999), 4)}`,
    paidAt: paymentStatus === 'pending' ? null : iso(paidAt),
    // Refunds land 2-20 days after payment, but never after the end of the data window
    refundedAt: paymentStatus === 'refunded' ? iso(Math.min(paidAt + int(2, 20) * DAY, END)) : null,
  });
});

// ---- write ----------------------------------------------------------------
const datasets = { categories, products, customers: sortedCustomers, orders, orderItems, payments };
for (const [name, rows] of Object.entries(datasets)) {
  await writeFile(path.join(DATA_DIR, `${name}.json`), JSON.stringify(rows, null, 2) + '\n');
  console.log(`${name}.json: ${rows.length} records`);
}
