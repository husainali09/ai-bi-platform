import { Router } from 'express';
import * as c from '../controllers/insightsController.js';

/** Business signals measured in the data (Step 8). The AI insights live under /api/ai/insights. */
const router = Router();
router.get('/signals', c.signals);
export default router;
