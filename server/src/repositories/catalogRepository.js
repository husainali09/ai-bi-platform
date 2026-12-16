import { query, queryOne } from '../db/pool.js';
import { Where } from './filters.js';

/** Categories and products. */

export function findCategories() {
  return query(`
    SELECT c.id, c.name, c.slug, c.description, c.created_at AS "createdAt",
           count(p.id)::int AS "productCount"
    FROM categories c
    LEFT JOIN products p ON p.category_id = c.id
    GROUP BY c.id
    ORDER BY c.name`);
}

const PRODUCT_COLUMNS = `
  p.id, p.sku, p.name, p.category_id AS "categoryId", c.name AS "categoryName",
  p.price, p.cost, p.stock_quantity AS "stockQuantity", p.is_active AS "isActive", p.created_at AS "createdAt"`;

export function findProducts({ categoryId, isActive } = {}) {
  const where = new Where().eq('p.category_id', categoryId).eq('p.is_active', isActive);
  return query(
    `SELECT ${PRODUCT_COLUMNS} FROM products p JOIN categories c ON c.id = p.category_id ${where} ORDER BY p.id`,
    where.params,
  );
}

export function findProductById(id) {
  return queryOne(`SELECT ${PRODUCT_COLUMNS} FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = $1`, [id]);
}
