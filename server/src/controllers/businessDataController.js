import * as service from '../services/businessDataService.js';
import { parseDateRange, parseEnum, parseId, parsePagination } from '../utils/query.js';

// Express 5 forwards rejected promises from async handlers to the error middleware.

export const ORDER_STATUSES = ['pending', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'];
export const PAYMENT_STATUSES = ['pending', 'completed', 'voided', 'refunded'];
export const PAYMENT_METHODS = ['credit_card', 'debit_card', 'paypal', 'apple_pay', 'bank_transfer'];
export const SEGMENTS = ['consumer', 'small_business', 'corporate'];
export const REGIONS = ['Northeast', 'Midwest', 'South', 'West'];

const BOOLEAN = { true: true, false: false };

export async function overview(_req, res) {
  res.json(await service.getOverview());
}

export async function listCategories(_req, res) {
  const data = await service.listCategories();
  res.json({ data, meta: { total: data.length } });
}

export async function listProducts(req, res) {
  const active = parseEnum(req.query.active, 'active', ['true', 'false']);
  const data = await service.listProducts({
    categoryId: parseId(req.query.categoryId, 'categoryId'),
    isActive: active === undefined ? undefined : BOOLEAN[active],
  });
  res.json({ data, meta: { total: data.length } });
}

export async function getProduct(req, res) {
  res.json(await service.getProduct(req.params.id));
}

export async function listCustomers(req, res) {
  res.json(
    await service.listCustomers({
      segment: parseEnum(req.query.segment, 'segment', SEGMENTS),
      region: parseEnum(req.query.region, 'region', REGIONS),
      ...parsePagination(req.query),
    }),
  );
}

export async function getCustomer(req, res) {
  res.json(await service.getCustomer(req.params.id));
}

export async function listOrders(req, res) {
  res.json(
    await service.listOrders({
      status: parseEnum(req.query.status, 'status', ORDER_STATUSES),
      customerId: parseId(req.query.customerId, 'customerId'),
      ...parseDateRange(req.query),
      ...parsePagination(req.query),
    }),
  );
}

export async function getOrder(req, res) {
  res.json(await service.getOrder(req.params.id));
}

export async function listPayments(req, res) {
  res.json(
    await service.listPayments({
      status: parseEnum(req.query.status, 'status', PAYMENT_STATUSES),
      method: parseEnum(req.query.method, 'method', PAYMENT_METHODS),
      ...parsePagination(req.query),
    }),
  );
}
