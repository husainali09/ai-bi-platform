import { Router } from 'express';
import * as c from '../controllers/evaluationController.js';
import rateLimit from '../middleware/rateLimit.js';

/** AI evaluation (Step 11): suites, cases, runs and results. */
const router = Router();
const startLimit = rateLimit({ windowMs: 60_000, max: 5, name: 'evaluation runs' });

router.get('/suites', c.suites);
router.get('/cases', c.cases);
router.get('/runs', c.runs);
router.post('/runs', startLimit, c.start);
router.get('/runs/:id', c.run);
router.delete('/runs/:id', c.remove);

export default router;
