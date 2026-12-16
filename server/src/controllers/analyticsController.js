import * as service from '../services/analyticsService.js';
import { parseDateRange, parseEnum, parseLimit } from '../utils/query.js';

export async function summary(req, res) {
  res.json(await service.getSummary(parseDateRange(req.query)));
}

export async function monthlySales(req, res) {
  res.json(await service.getMonthlySales(parseDateRange(req.query)));
}

export async function yearlySales(req, res) {
  res.json(await service.getYearlySales(parseDateRange(req.query)));
}

export async function topProducts(req, res) {
  res.json(
    await service.getTopProducts({
      limit: parseLimit(req.query),
      sortBy: parseEnum(req.query.sortBy, 'sortBy', ['revenue', 'units']) ?? 'revenue',
      ...parseDateRange(req.query),
    }),
  );
}

export async function topCustomers(req, res) {
  res.json(await service.getTopCustomers({ limit: parseLimit(req.query), ...parseDateRange(req.query) }));
}

export async function revenueByCategory(req, res) {
  res.json(await service.getRevenueByCategory(parseDateRange(req.query)));
}

export async function orderBreakdown(req, res) {
  res.json(await service.getOrderBreakdown(parseDateRange(req.query)));
}

export async function paymentBreakdown(req, res) {
  res.json(await service.getPaymentBreakdown(parseDateRange(req.query)));
}
