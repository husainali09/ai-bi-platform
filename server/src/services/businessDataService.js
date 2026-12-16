import AppError from '../utils/AppError.js';
import * as catalog from '../repositories/catalogRepository.js';
import * as customers from '../repositories/customerRepository.js';
import * as orders from '../repositories/orderRepository.js';
import * as payments from '../repositories/paymentRepository.js';
import { datasetCounts } from '../repositories/analyticsRepository.js';

const page = ({ rows, total }, { limit, offset }) => ({ data: rows, meta: { total, limit, offset } });
const orNotFound = (row, label, id) => {
  if (!row) throw AppError.notFound(`${label} not found: ${id}`);
  return row;
};

export async function getOverview() {
  const { firstOrderDate, lastOrderDate, ...counts } = await datasetCounts();
  return {
    business: 'Northwind Outfitters (fictional e-commerce store)',
    counts,
    orderDateRange: { from: firstOrderDate, to: lastOrderDate },
  };
}

export const listCategories = () => catalog.findCategories();
export const listProducts = (filter) => catalog.findProducts(filter);
export const getProduct = async (id) => orNotFound(await catalog.findProductById(id), 'Product', id);

export const listCustomers = async (q) => page(await customers.findCustomers(q), q);
export const getCustomer = async (id) => orNotFound(await customers.findCustomerById(id), 'Customer', id);

export const listOrders = async (q) => page(await orders.findOrders(q), q);

/** One order with its line items and payment embedded. */
export async function getOrder(id) {
  const order = orNotFound(await orders.findOrderById(id), 'Order', id);
  const [items, payment] = await Promise.all([orders.findOrderItems(id), payments.findPaymentByOrderId(id)]);
  return { ...order, items, payment };
}

export const listPayments = async (q) => page(await payments.findPayments(q), q);
