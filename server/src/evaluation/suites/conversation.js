import { buildTurns } from '../../agent/context.js';
import { dataRange } from '../../services/conversationService.js';
import { runUncheckpointed } from '../../workflow/graph.js';
import { CONVERSATION_CASES } from '../cases.js';
import { check, compareResults } from '../compare.js';
import { preview, referenceResult, usageOf, withAiRetry } from '../helpers.js';

/**
 * Scripted conversations: each follow-up must be understood from the earlier turns (the right
 * action, and for new queries the right result). The conversation is replayed in memory, exactly
 * as the agent builds its context from stored messages, so nothing is written to the database.
 */
export async function runConversationCase(c, { provider, cache }) {
  const messages = [];
  const replies = [];
  const checks = [];
  const turnsDetail = [];
  let state;
  let executionErrors = 0;
  let regenerations = 0;
  const range = await dataRange();
  const started = Date.now();

  for (const [i, t] of c.turns.entries()) {
    const n = i + 1;
    const turns = buildTurns(messages);
    ({ state } = await withAiRetry(() => runUncheckpointed({ mode: 'conversation', message: t.message, provider, turns, dataRange: range })));
    const reply = state.response;
    const full = { ...reply, payload: { ...reply.payload, steps: state.aiCalls } };
    replies.push(full);
    executionErrors += state.failedAttempts.filter((f) => f.stage === 'execution').length;
    regenerations += Math.max(0, state.sqlAttempts - 1);

    const action = reply.payload.action ?? state.action;
    checks.push(check('conversation', `Turn ${n}: ${t.actions.join(' or ')}`, t.actions.includes(action), `Got ${action}${state.standaloneQuestion && state.standaloneQuestion !== t.message ? ` - understood as "${state.standaloneQuestion}"` : ''}`));

    let expected = null;
    if (t.reference) {
      expected = await referenceResult(t.reference, cache);
      const ex = state.execution;
      const cmp = ex?.status === 'success' ? compareResults(expected, ex, { match: t.match, ordered: t.ordered }) : { match: false, reason: 'No query result' };
      checks.push(check('conversation', `Turn ${n}: result matches`, cmp.match, cmp.reason));
    }
    if (t.chart) {
      const type = state.visualization?.config.type ?? 'none';
      checks.push(check('chart', `Turn ${n}: shown as a ${t.chart} chart`, type === t.chart, `Got ${type}`));
    }
    if (t.mentionReference) {
      const ref = await referenceResult(t.mentionReference, cache);
      const name = String(ref.rows[0]?.[0] ?? '');
      checks.push(check('conversation', `Turn ${n}: names ${name}`, Boolean(name) && reply.content.toLowerCase().includes(name.toLowerCase()), reply.content.slice(0, 160)));
    }

    turnsDetail.push({
      message: t.message, action, standaloneQuestion: state.standaloneQuestion, interpretation: state.interpretation,
      reply: reply.content, sql: state.sql || null, expected: preview(expected), actual: preview(state.execution),
      path: state.trace.map((x) => x.node),
    });
    messages.push({ role: 'user', content: t.message }, { role: 'assistant', content: reply.content, kind: reply.kind, payload: reply.payload });
  }

  return {
    latencyMs: Date.now() - started,
    ...usageOf(replies),
    executionErrors,
    regenerations,
    checks,
    details: { title: c.title, turns: turnsDetail },
  };
}

export const conversationSuite = {
  id: 'conversation',
  label: 'Follow-up questions',
  usesAi: true,
  cases: () => CONVERSATION_CASES.map((c) => ({ id: c.id, category: 'follow-up', title: c.title, data: c })),
  run: (item, ctx) => runConversationCase(item.data, ctx),
};
