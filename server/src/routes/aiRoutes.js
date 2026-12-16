import { Router } from 'express';
import * as c from '../controllers/aiController.js';
import * as insights from '../controllers/insightsController.js';
import rateLimit from '../middleware/rateLimit.js';

/**
 * AI endpoints. /sql generates SQL only; /ask generates, validates and runs it read-only (and can
 * analyze the result); /analyze explains the result of a given query; /chart recommends a chart for it.
 */
const router = Router();

router.get('/providers', c.providers);
router.get('/schema', c.schema);
const aiLimit = rateLimit({ windowMs: 60_000, max: 20, name: 'AI requests' });
router.post('/sql', aiLimit, c.generateSql);
router.post('/ask', aiLimit, c.ask);
router.post('/analyze', aiLimit, c.analyze);
router.post('/chart', aiLimit, c.chart);
router.post('/insights', aiLimit, insights.insights);

export default router;
