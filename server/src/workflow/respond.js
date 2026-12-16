import { formatValue, unitFor } from '../analysis/resultFacts.js';
import { WORKFLOW_LIMITS } from './state.js';

/**
 * Response generation (Step 10): turns the final workflow state into the reply that is shown and
 * stored. Pure: every number in the text comes from the query result or the analysis, which the
 * server computed; nothing here calls a model.
 */

/** A plain answer built from the result itself, used when the analysis is unavailable. */
export function describeResult(ex) {
  const label = (name) => name.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  const show = (v, col) => (typeof v === 'number' ? formatValue(v, unitFor(col.name)) : v === null ? 'none' : String(v).slice(0, 80));
  const pairs = (row) => ex.columns.map((c, i) => `${label(c.name)}: ${show(row[i], c)}`).join(', ');
  if (!ex.rowCount) return 'The query returned no rows.';
  if (ex.rowCount === 1) return `${pairs(ex.rows[0])}.`;
  return `The query returned ${ex.rowCount} rows. The first is ${pairs(ex.rows[0])}.`;
}

/** Keep the stored result small: the first rows plus counts. */
export function previewExecution(ex, rows = WORKFLOW_LIMITS.previewRows) {
  if (!ex || ex.status !== 'success') return ex ?? null;
  return { ...ex, rows: ex.rows.slice(0, rows), previewRows: Math.min(rows, ex.rows.length) };
}

/** What the reply records about the run: the path taken, SQL attempts and timings. */
export function workflowSummary(s) {
  return {
    runId: s.runId,
    path: s.trace.map((t) => t.node),
    trace: s.trace.map(({ node, ms, outcome }) => ({ node, ms, outcome })),
    sqlAttempts: s.sqlAttempts,
    failedAttempts: s.failedAttempts,
  };
}

const attemptsNote = (s) => (s.sqlAttempts > 1 ? ` (after ${s.sqlAttempts} attempts)` : '');

/** @returns {{ kind: string, content: string, payload: object }} */
export function buildResponse(s) {
  const base = {
    action: s.action,
    interpretation: s.interpretation,
    standaloneQuestion: s.standaloneQuestion,
    contextTurns: s.contextTurns,
  };
  const g = s.generation;
  const sqlInfo = s.sql
    ? {
        sql: s.sql,
        parameters: s.parameters,
        ...(g ? { explanation: g.explanation, assumptions: g.assumptions } : {}),
        validation: s.validation,
      }
    : {};

  switch (s.action) {
    case 'clarify':
      return {
        kind: 'clarify',
        content: s.clarifyingQuestion || 'Could you say which one you mean?',
        payload: { ...base, options: s.options.slice(0, 4), source: 'agent' },
      };
    case 'out_of_scope':
      return {
        kind: 'text',
        content: s.answer || 'I can help with questions about sales, orders, products, customers and payments.',
        payload: { action: 'out_of_scope', interpretation: s.interpretation },
      };
    case 'answer_from_context':
      return {
        kind: 'answer',
        content: s.answer,
        payload: { ...base, sourceTurn: s.sourceTurn, grounding: s.grounding },
      };
    default:
  }

  // query or rechart: something was generated and/or run.
  if (s.action === 'query' && g && g.status === 'needs_clarification') {
    return {
      kind: 'clarify',
      content: g.clarifyingQuestion ?? 'Could you say a bit more about what you need?',
      payload: { ...base, action: 'clarify', options: g.suggestedQuestions ?? [], source: 'text_to_sql' },
    };
  }
  if (s.action === 'query' && g && g.status === 'unanswerable') {
    return { kind: 'text', content: g.explanation, payload: { ...base, action: 'out_of_scope', options: g.suggestedQuestions ?? [] } };
  }

  const ex = s.execution;
  if (s.validation && !s.validation.valid) {
    return {
      kind: 'error',
      content: `I wrote a query for this, but it did not pass the SQL safety checks${attemptsNote(s)}, so it was not run. Try rephrasing the question.`,
      payload: { ...base, ...sqlInfo, execution: { status: 'rejected', reason: 'The SQL failed validation', errors: s.validation.errors } },
    };
  }
  if (!ex || ex.status !== 'success') {
    const reason = ex?.error?.message ?? 'the database could not run it';
    return {
      kind: 'error',
      content: `I wrote a query for this, but it failed${attemptsNote(s)}: ${reason}. Try rephrasing the question.`,
      payload: { ...base, ...sqlInfo, execution: ex ?? null },
    };
  }

  if (s.action === 'rechart') {
    const type = s.chartType === 'none' ? 'table' : s.chartType;
    const content = s.chartErrors.length
      ? `A ${type} chart does not suit the result from turn ${s.sourceTurn} (${s.chartErrors[0]}). Here is the most suitable view instead.`
      : `Here is the result from turn ${s.sourceTurn} ${type === 'table' ? 'as a table' : `as a ${type} chart`}.`;
    return {
      kind: 'chart',
      content,
      payload: {
        ...base, sourceTurn: s.sourceTurn, requestedChart: type, ...sqlInfo,
        execution: previewExecution(ex), visualization: s.visualization, chartErrors: s.chartErrors,
      },
    };
  }

  const a = s.analysis;
  const content = a && a.status !== 'failed'
    ? `${a.headline} ${a.summary}`.trim()
    : `${describeResult(ex)}${a?.status === 'failed' ? ' (The written explanation is not available right now; the figures above come straight from the query result.)' : ''}`;
  return {
    kind: 'query',
    content,
    payload: {
      ...base, ...sqlInfo, execution: previewExecution(ex), analysis: a ?? null, visualization: s.visualization ?? null,
      ...(s.fallback ? { fallback: s.fallback } : {}),
    },
  };
}
