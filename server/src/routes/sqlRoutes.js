import { Router } from 'express';
import * as c from '../controllers/sqlController.js';
import rateLimit from '../middleware/rateLimit.js';

/** SQL validation and read-only execution. */
const router = Router();
const limit = rateLimit({ windowMs: 60_000, max: 60, name: 'SQL requests' });

router.post('/validate', limit, c.validate);
router.post('/execute', limit, c.execute);

export default router;
