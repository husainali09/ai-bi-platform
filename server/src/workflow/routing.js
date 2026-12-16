import { WORKFLOW_LIMITS } from './state.js';

/**
 * Conditional routing of the BI workflow (Step 10). Pure functions of the state, each returning
 * the name of the next node. See graph.js for the edges and test/workflow.test.js for the cases.
 */

export const NODES = {
  understand: 'understand',
  checkAnswer: 'checkAnswer',
  retrieveSchema: 'retrieveSchema',
  generateSql: 'generateSql',
  validateSql: 'validateSql',
  executeSql: 'executeSql',
  analyzeResults: 'analyzeResults',
  generateChart: 'generateChart',
  respond: 'respond',
};

/** A failed generated query may be regenerated while attempts remain; an earlier turn's SQL is never rewritten. */
export const canRegenerate = (s, limits = WORKFLOW_LIMITS) => s.sqlSource === 'generated' && s.sqlAttempts < limits.maxSqlAttempts;

/** After understanding: a new query, an earlier result to re-chart or quote, or a direct reply. */
export function afterUnderstand(s) {
  switch (s.action) {
    case 'query':
      return NODES.retrieveSchema;
    case 'rechart':
      return s.sql ? NODES.validateSql : NODES.retrieveSchema; // no earlier result: query instead
    case 'answer_from_context':
      return NODES.checkAnswer;
    default:
      return NODES.respond; // clarify, out_of_scope
  }
}

/** An answer from earlier results with an untraceable number becomes a new query. */
export const afterCheckAnswer = (s) => (s.action === 'query' ? NODES.retrieveSchema : NODES.respond);

/** Only SQL the model marked ready is validated; clarification or "unanswerable" goes to the reply. */
export const afterGenerate = (s) => (s.generation?.status === 'ready' && s.sql ? NODES.validateSql : NODES.respond);

/** Valid SQL runs; rejected SQL is regenerated with the validator's errors, or reported. */
export function afterValidate(s, limits = WORKFLOW_LIMITS) {
  if (s.validation?.valid) return NODES.executeSql;
  return canRegenerate(s, limits) ? NODES.generateSql : NODES.respond;
}

/** A result goes to analysis (or straight to the chart for a re-chart); a failed query is regenerated or reported. */
export function afterExecute(s, limits = WORKFLOW_LIMITS) {
  if (s.execution?.status === 'success') return s.sqlSource === 'earlier_turn' ? NODES.generateChart : NODES.analyzeResults;
  return canRegenerate(s, limits) ? NODES.generateSql : NODES.respond;
}
