import { Router } from 'express';
import healthRoutes from './healthRoutes.js';
import analyticsRoutes from './analyticsRoutes.js';
import aiRoutes from './aiRoutes.js';
import sqlRoutes from './sqlRoutes.js';
import businessDataRoutes from './businessDataRoutes.js';
import insightsRoutes from './insightsRoutes.js';
import conversationRoutes from './conversationRoutes.js';
import workflowRoutes from './workflowRoutes.js';
import evaluationRoutes from './evaluationRoutes.js';

const api = Router();

api.use('/health', healthRoutes);
api.use('/analytics', analyticsRoutes);
api.use('/ai', aiRoutes);
api.use('/sql', sqlRoutes);
api.use('/insights', insightsRoutes);
api.use('/conversations', conversationRoutes);
api.use('/workflow', workflowRoutes);
api.use('/evaluation', evaluationRoutes);
api.use('/', businessDataRoutes);

export default api;
