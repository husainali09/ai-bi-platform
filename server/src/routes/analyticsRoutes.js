import { Router } from 'express';
import * as c from '../controllers/analyticsController.js';

/**
 * Business analytics. All accept ?from=YYYY-MM-DD&to=YYYY-MM-DD or ?year=YYYY.
 */
const router = Router();

router.get('/summary', c.summary);
router.get('/sales/monthly', c.monthlySales);
router.get('/sales/yearly', c.yearlySales);
router.get('/top-products', c.topProducts);
router.get('/top-customers', c.topCustomers);
router.get('/revenue-by-category', c.revenueByCategory);
router.get('/orders', c.orderBreakdown);
router.get('/payments', c.paymentBreakdown);

export default router;
