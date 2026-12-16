import { Router } from 'express';
import * as c from '../controllers/conversationController.js';
import rateLimit from '../middleware/rateLimit.js';

/** Conversational BI agent (Step 9): sessions and their messages. */
const router = Router();
const messageLimit = rateLimit({ windowMs: 60_000, max: 20, name: 'conversation messages' });

router.get('/', c.list);
router.post('/', c.create);
router.get('/:id', c.get);
router.delete('/:id', c.remove);
router.post('/:id/messages', messageLimit, c.sendMessage);
router.get('/:id/workflow', c.workflowState);

export default router;
