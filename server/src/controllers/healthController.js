import { getHealth } from '../services/healthService.js';

export async function health(_req, res) {
  const report = await getHealth();
  res.status(report.status === 'ok' ? 200 : 503).json(report);
}
