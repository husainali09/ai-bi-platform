import { randomUUID } from 'node:crypto';
import { END, START, StateGraph } from '@langchain/langgraph';
import { getCheckpointer, conversationThread } from './checkpointer.js';
import { serviceDeps } from './deps.js';
import { createNodes, finalReply } from './nodes.js';
import { NODES as N, afterCheckAnswer, afterExecute, afterGenerate, afterUnderstand, afterValidate } from './routing.js';
import { WorkflowState, runInput } from './state.js';

/**
 * The BI workflow as a LangGraph state graph (Step 10):
 *
 *   understand ─┬─ query ──────────► retrieveSchema ─► generateSql ─┬─ ready ─► validateSql ─┬─ valid ─► executeSql ─┬─ rows ─► analyzeResults ─► generateChart ─► respond
 *               ├─ rechart ─► validateSql (earlier turn's SQL)       │                        │                      ├─ rows (rechart) ─► generateChart
 *               ├─ answer_from_context ─► checkAnswer ─┬─► respond   │                        └─ invalid ─┐          └─ failed ─┐
 *               │                                      └─► retrieveSchema (untraced number)  ▲            │                     │
 *               └─ clarify / out_of_scope ─► respond                 │                        └── regenerate with the errors (max 3 attempts), else respond
 *                                                                    └─ clarify / unanswerable ─► respond
 */

/** Database outages are retried by the graph; SQL errors are not (they are routed to regeneration). */
const DB_RETRY = {
  maxAttempts: 3,
  initialInterval: 500,
  retryOn: (err) => ['DATABASE_UNAVAILABLE', 'DATABASE_TIMEOUT'].includes(err?.code),
};

export function buildWorkflow({ deps = serviceDeps, checkpointer, limits } = {}) {
  const n = createNodes(deps, limits);
  return new StateGraph(WorkflowState)
    .addNode(N.understand, n.understand)
    .addNode(N.checkAnswer, n.checkAnswer)
    .addNode(N.retrieveSchema, n.retrieveSchema, { retryPolicy: DB_RETRY })
    .addNode(N.generateSql, n.generateSql)
    .addNode(N.validateSql, n.validateSql, { retryPolicy: DB_RETRY })
    .addNode(N.executeSql, n.executeSql, { retryPolicy: DB_RETRY })
    .addNode(N.analyzeResults, n.analyzeResults)
    .addNode(N.generateChart, n.generateChart, { retryPolicy: DB_RETRY })
    .addNode(N.respond, n.respond)
    .addEdge(START, N.understand)
    .addConditionalEdges(N.understand, afterUnderstand, [N.retrieveSchema, N.validateSql, N.checkAnswer, N.respond])
    .addConditionalEdges(N.checkAnswer, afterCheckAnswer, [N.retrieveSchema, N.respond])
    .addEdge(N.retrieveSchema, N.generateSql)
    .addConditionalEdges(N.generateSql, afterGenerate, [N.validateSql, N.respond])
    .addConditionalEdges(N.validateSql, (s) => afterValidate(s, limits), [N.executeSql, N.generateSql, N.respond])
    .addConditionalEdges(N.executeSql, (s) => afterExecute(s, limits), [N.analyzeResults, N.generateChart, N.generateSql, N.respond])
    .addEdge(N.analyzeResults, N.generateChart)
    .addEdge(N.generateChart, N.respond)
    .addEdge(N.respond, END)
    .compile({ checkpointer, name: 'bi-workflow' });
}

let compiled;
async function conversationWorkflow() {
  compiled ??= getCheckpointer().then(({ saver, store }) => ({ graph: buildWorkflow({ checkpointer: saver }), saver, store }));
  return compiled;
}
let single;

/**
 * One conversation turn through the workflow. The conversation's checkpoint thread keeps the state
 * of every node; each turn starts from a reset state (runInput) with the earlier turns as input.
 */
export async function runConversationTurn({ conversationId, message, provider, turns, dataRange }) {
  const { graph, store } = await conversationWorkflow();
  const runId = randomUUID();
  const threadId = conversationThread(conversationId);
  const state = await graph.invoke(runInput({ runId, mode: 'conversation', message, provider, turns, dataRange }), {
    configurable: { thread_id: threadId },
  });
  const reply = finalReply(state);
  reply.payload.workflow = { ...reply.payload.workflow, threadId, checkpoints: store };
  return reply;
}

/** A single question through the workflow (no history, no checkpoints): returns the reply and the final state. */
export async function runSingleQuestion({ question, provider }) {
  return runUncheckpointed({ mode: 'single', message: question, provider });
}

/**
 * A run without checkpoints. Used by the evaluation (Step 11), which replays conversations from its
 * own scripted turns instead of a stored conversation.
 */
export async function runUncheckpointed({ mode = 'single', message, provider, turns = [], dataRange = null }) {
  single ??= buildWorkflow();
  const state = await single.invoke(runInput({ runId: randomUUID(), mode, message, provider, turns, dataRange }));
  return { reply: finalReply(state), state };
}

/** The checkpointed workflow state of a conversation: the latest values and the node-by-node history. */
export async function conversationCheckpoints(conversationId, { limit = 30 } = {}) {
  const { graph, store } = await conversationWorkflow();
  const config = { configurable: { thread_id: conversationThread(conversationId) } };
  const latest = await graph.getState(config);
  const history = [];
  for await (const snap of graph.getStateHistory(config, { limit })) {
    history.push({
      checkpointId: snap.config.configurable?.checkpoint_id ?? null,
      createdAt: snap.createdAt ?? null,
      step: snap.metadata?.step ?? null,
      source: snap.metadata?.source ?? null,
      runId: snap.values?.runId ?? null,
      next: snap.next,
      lastNode: snap.values?.trace?.at(-1)?.node ?? null,
    });
  }
  return { threadId: config.configurable.thread_id, store, latest: latest.values ?? null, next: latest.next ?? [], history };
}

/** Removes a conversation's checkpoints (when the conversation is deleted). */
export async function deleteConversationCheckpoints(conversationId) {
  const { saver } = await conversationWorkflow();
  await saver.deleteThread(conversationThread(conversationId));
}

/** The graph's nodes and edges (from LangGraph itself) and a Mermaid diagram of it. */
export async function describeWorkflow() {
  single ??= buildWorkflow();
  const g = await single.getGraphAsync();
  return {
    nodes: Object.keys(g.nodes),
    edges: g.edges.map((e) => ({ from: e.source, to: e.target, conditional: Boolean(e.conditional) })),
    mermaid: g.drawMermaid(),
  };
}
