import * as analytics from '../repositories/analyticsRepository.js';

/**
 * Business analytics built on the analytics repository. Revenue = orders whose
 * payment completed (see migration 002). Ranges are UTC days, inclusive.
 */

const pctChange = (current, previous) =>
  previous ? Math.round(((current - previous) / previous) * 10000) / 100 : null;

const withGrowth = (rows) =>
  rows.map((row, i) => ({ ...row, revenueGrowthPct: i === 0 ? null : pctChange(row.revenue, rows[i - 1].revenue) }));

export async function getSummary(range) {
  return { range, ...(await analytics.revenueSummary(range)) };
}

export async function getMonthlySales(range) {
  return { range, data: withGrowth(await analytics.salesByPeriod('month', range)) };
}

export async function getYearlySales(range) {
  return { range, data: withGrowth(await analytics.salesByPeriod('year', range)) };
}

export async function getTopProducts({ limit, sortBy, ...range }) {
  return { range, sortBy, data: await analytics.topProducts({ limit, sortBy, ...range }) };
}

export async function getTopCustomers({ limit, ...range }) {
  return { range, data: await analytics.topCustomers({ limit, ...range }) };
}

export async function getRevenueByCategory(range) {
  return { range, data: await analytics.revenueByCategory(range) };
}

export async function getOrderBreakdown(range) {
  return { range, ...(await analytics.orderBreakdown(range)) };
}

export async function getPaymentBreakdown(range) {
  return { range, ...(await analytics.paymentBreakdown(range)) };
}
