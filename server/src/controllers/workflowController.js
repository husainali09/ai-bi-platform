import { PROVIDERS } from '../config/ai.js';
import AppError from '../utils/AppError.js';
import { describeWorkflow, runSingleQuestion } from '../workflow/graph.js';

/** POST /api/workflow/run { question, provider? }: one question through the whole workflow (no history). */
export async function run(req, res) {
  const body = req.body ?? {};
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (question.length < 3 || question.length > 1000) throw AppError.badRequest('"question" must be 3 to 1000 characters');
  if (body.provider !== undefined && body.provider !== null && !PROVIDERS.includes(body.provider)) {
    throw AppError.badRequest(`"provider" must be one of: ${PROVIDERS.join(', ')}`);
  }
  const { reply } = await runSingleQuestion({ question, provider: body.provider ?? undefined });
  res.json(reply);
}

/** GET /api/workflow/graph: the nodes and edges of the workflow, plus a Mermaid diagram. */
export async function graph(_req, res) {
  res.json(await describeWorkflow());
}
