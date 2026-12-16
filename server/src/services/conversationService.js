import { buildTurns, titleFrom } from '../agent/context.js';
import * as repo from '../repositories/conversationRepository.js';
import AppError from '../utils/AppError.js';
import { conversationCheckpoints, deleteConversationCheckpoints, runConversationTurn } from '../workflow/graph.js';
import { getSchema } from './schemaService.js';

/**
 * Conversational BI agent (Step 9), run as a LangGraph workflow (Step 10).
 *
 * For each user message:
 *  1. Load the stored conversation and build its context: earlier questions, how they were understood,
 *     their SQL and the first rows of their results.
 *  2. Run the workflow (workflow/graph.js): understand the message (rewrite it as a self-contained
 *     question), retrieve the schema, generate SQL, validate it, execute it read-only (regenerating the
 *     SQL with the error when it fails), analyse the result, choose a chart and build the reply - or
 *     answer from an earlier result, re-chart it, ask for clarification, or reply directly.
 *     The workflow state is checkpointed after every node in the conversation's thread.
 *  3. Store the user message and the reply (with its SQL, result rows, analysis, chart and run trace).
 */

const toDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : undefined);
export async function dataRange() {
  const facts = (await getSchema()).dataFacts ?? {};
  return { firstOrderDate: toDate(facts.firstOrderDate), lastOrderDate: toDate(facts.lastOrderDate) };
}

// ---- public API -----------------------------------------------------------------------------

export async function createConversation({ title, provider } = {}) {
  return repo.createConversation({ title: title ? titleFrom(title) : 'New conversation', provider });
}

export const listConversations = () => repo.listConversations();

export async function getConversation(id) {
  const conversation = await repo.findConversation(id);
  if (!conversation) throw AppError.notFound('Conversation not found');
  return { ...conversation, messages: await repo.findMessages(id) };
}

export async function deleteConversation(id) {
  if (!(await repo.deleteConversation(id))) throw AppError.notFound('Conversation not found');
  await deleteConversationCheckpoints(id).catch(() => undefined); // the conversation is gone either way
}

/**
 * Handles one user message and stores the turn.
 * @param {{ conversationId: string, content: string, provider?: string }} input
 */
export async function sendMessage({ conversationId, content, provider: requested }) {
  const conversation = await repo.findConversation(conversationId);
  if (!conversation) throw AppError.notFound('Conversation not found');
  const provider = requested ?? conversation.provider ?? undefined;
  const turns = buildTurns(await repo.findMessages(conversationId));

  // A model or database outage throws here: nothing is stored and the user can send the message again.
  const reply = await runConversationTurn({ conversationId, message: content, provider, turns, dataRange: await dataRange() });

  const saved = await repo.saveTurn(conversationId, {
    user: { content, kind: 'text', payload: { provider: provider ?? null } },
    assistant: reply,
    title: turns.length === 0 && conversation.title === 'New conversation' ? titleFrom(content) : null,
  });
  return { conversation: await repo.findConversation(conversationId), ...saved };
}

/** The conversation's workflow checkpoints: the latest state and the node-by-node history. */
export async function getWorkflowState(id) {
  if (!(await repo.findConversation(id))) throw AppError.notFound('Conversation not found');
  return conversationCheckpoints(id);
}
