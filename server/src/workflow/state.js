import { Annotation } from '@langchain/langgraph';

/**
 * Shared state of the BI workflow (Step 10). Every node reads what it needs from this state and
 * returns only the fields it changes. The state is checkpointed after each node, so a run can be
 * inspected step by step (and a conversation's runs share one checkpoint thread).
 *
 * The state never holds database credentials or connection details: only the question, the
 * conversation context, the schema description the models are allowed to see, the SQL, its
 * parameters and results, and the reply.
 */

export const WORKFLOW_LIMITS = {
  /** SQL generations per run: the first one plus up to two regenerations after a failure. */
  maxSqlAttempts: 3,
  /** Result rows kept in the state and stored with a reply (the full result can be re-run). */
  previewRows: 25,
};

/** Replace on update (the default for most fields). */
const value = (initial = null) => Annotation({ reducer: (_old, next) => next, default: () => initial });

/**
 * Append-only within one run; a new run (another runId) starts a fresh list, so a conversation's
 * checkpoint thread does not carry one turn's steps into the next.
 */
const perRunList = () =>
  Annotation({
    reducer: (old, next) => {
      const items = Array.isArray(next) ? next : [next];
      if (!items.length) return old;
      return items[0].runId !== old.at(-1)?.runId ? items : old.concat(items);
    },
    default: () => [],
  });

export const WorkflowState = Annotation.Root({
  // ---- input ----
  runId: value(''),
  /** 'conversation' (the BI agent) or 'single' (one question, no history). */
  mode: value('single'),
  message: value(''),
  provider: value(null),
  /** Earlier turns of the conversation (agent/context.js buildTurns). */
  turns: value([]),
  dataRange: value(null),

  // ---- understanding ----
  /** query | answer_from_context | rechart | clarify | out_of_scope */
  action: value(null),
  standaloneQuestion: value(''),
  interpretation: value(''),
  contextTurns: value([]),
  /** The router's reply for answer_from_context / out_of_scope. */
  answer: value(''),
  chartType: value('none'),
  clarifyingQuestion: value(''),
  options: value([]),
  /** Why an answer from earlier results was replaced by a new query. */
  fallback: value(null),
  grounding: value(null),

  // ---- schema ----
  schema: value(null),

  // ---- SQL ----
  /** generated: written for this message. earlier_turn: an earlier turn's SQL, re-run (rechart). */
  sqlSource: value(null),
  sourceTurn: value(null),
  generation: value(null),
  sql: value(''),
  parameters: value([]),
  /** Failed attempts, fed back to the model when it regenerates the SQL. */
  failedAttempts: value([]),
  sqlAttempts: value(0),
  validation: value(null),
  execution: value(null),

  // ---- results ----
  analysis: value(null),
  visualization: value(null),
  chartErrors: value([]),

  // ---- output ----
  response: value(null),
  /** One entry per node run: { runId, node, ms, outcome }. */
  trace: perRunList(),
  /** One entry per model call: { runId, step, provider, model, latencyMs }. */
  aiCalls: perRunList(),
});

/** Input for a new run: every per-run field is reset, so nothing leaks from the previous turn. */
export function runInput({ runId, mode, message, provider, turns = [], dataRange = null }) {
  return {
    runId, mode, message, provider: provider ?? null, turns, dataRange,
    action: null, standaloneQuestion: '', interpretation: '', contextTurns: [], answer: '', chartType: 'none',
    clarifyingQuestion: '', options: [], fallback: null, grounding: null, schema: null,
    sqlSource: null, sourceTurn: null, generation: null, sql: '', parameters: [], failedAttempts: [], sqlAttempts: 0,
    validation: null, execution: null, analysis: null, visualization: null, chartErrors: [], response: null,
  };
}
