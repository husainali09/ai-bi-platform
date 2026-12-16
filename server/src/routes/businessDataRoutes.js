import { Router } from 'express';
import * as c from '../controllers/businessDataController.js';

/** Read-only endpoints over the dummy e-commerce datasets. */
const router = Router();

router.get('/overview', c.overview);
router.get('/categories', c.listCategories);
router.get('/products', c.listProducts);
router.get('/products/:id', c.getProduct);
router.get('/customers', c.listCustomers);
router.get('/customers/:id', c.getCustomer);
router.get('/orders', c.listOrders);
router.get('/orders/:id', c.getOrder);
router.get('/payments', c.listPayments);

export default router;
