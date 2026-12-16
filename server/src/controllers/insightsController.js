import AppError from '../utils/AppError.js';
import { generateInsights, getSignals } from '../services/insightsService.js';

/** months / asOf from a query string or a JSON body. */
function parseWindow(src = {}) {
  const out = {};
  if (src.months !== undefined && src.months !== '') {
    const n = Number(src.months);
    if (!Number.isInteger(n)) throw AppError.badRequest('"months" must be a whole number from 1 to 6');
    out.months = n;
  }
  if (src.asOf !== undefined && src.asOf !== '') {
    if (typeof src.asOf !== 'string') throw AppError.badRequest('"asOf" must be a month: YYYY-MM');
    out.asOf = src.asOf;
  }
  return out;
}

/** GET /api/insights/signals: the signals and evidence measured in the data (no AI). */
export async function signals(req, res) {
  res.json(await getSignals(parseWindow(req.query)));
}

/** POST /api/ai/insights: evidence-based insights and recommendations written by the model. */
export async function insights(req, res) {
  const body = req.body ?? {};
  const window = parseWindow(body);
  if (body.provider !== undefined && body.provider !== '' && !['gemini', 'claude'].includes(body.provider)) {
    throw AppError.badRequest('"provider" must be one of: gemini, claude');
  }
  if (body.focus !== undefined && (typeof body.focus !== 'string' || body.focus.length > 300)) {
    throw AppError.badRequest('"focus" must be text of at most 300 characters');
  }
  res.json(await generateInsights({ ...window, provider: body.provider || undefined, focus: body.focus?.trim() || undefined }));
}
