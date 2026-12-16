import { Router } from 'express';
import * as c from '../controllers/workflowController.js';
import rateLimit from '../middleware/rateLimit.js';

/** LangGraph BI workflow (Step 10). */
const router = Router();
const runLimit = rateLimit({ windowMs: 60_000, max: 20, name: 'workflow runs' });

router.get('/graph', c.graph);
router.post('/run', runLimit, c.run);

export default router;
