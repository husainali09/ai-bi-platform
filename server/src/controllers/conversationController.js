import { PROVIDERS } from '../config/ai.js';
import AppError from '../utils/AppError.js';
import * as service from '../services/conversationService.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function conversationId(req) {
  if (!UUID.test(req.params.id ?? '')) throw AppError.notFound('Conversation not found');
  return req.params.id;
}

function parseProvider(value) {
  if (value === undefined || value === null || value === '') return undefined;
  if (!PROVIDERS.includes(value)) throw AppError.badRequest(`"provider" must be one of: ${PROVIDERS.join(', ')}`);
  return value;
}

export async function list(_req, res) {
  res.json({ data: await service.listConversations() });
}

export async function create(req, res) {
  const body = req.body ?? {};
  if (body.title !== undefined && (typeof body.title !== 'string' || body.title.length > 200)) {
    throw AppError.badRequest('"title" must be text of at most 200 characters');
  }
  res.status(201).json(await service.createConversation({ title: body.title?.trim() || undefined, provider: parseProvider(body.provider) }));
}

export async function get(req, res) {
  res.json(await service.getConversation(conversationId(req)));
}

export async function remove(req, res) {
  await service.deleteConversation(conversationId(req));
  res.status(204).end();
}

/** POST /api/conversations/:id/messages { content, provider? }: one turn with the BI agent. */
export async function sendMessage(req, res) {
  const id = conversationId(req);
  const body = req.body ?? {};
  const content = typeof body.content === 'string' ? body.content.trim() : '';
  if (content.length < 1 || content.length > 1000) throw AppError.badRequest('"content" must be 1 to 1000 characters');
  res.json(await service.sendMessage({ conversationId: id, content, provider: parseProvider(body.provider) }));
}

/** GET /api/conversations/:id/workflow: the LangGraph checkpoints of the conversation (Step 10). */
export async function workflowState(req, res) {
  const data = await service.getWorkflowState(conversationId(req));
  // The schema description is large and the same for every run: send its size, not the text.
  if (data.latest?.schema) data.latest = { ...data.latest, schema: { ...data.latest.schema, context: undefined } };
  res.json(data);
}
