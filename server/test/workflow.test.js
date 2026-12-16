import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { MemorySaver } from '@langchain/langgraph';
import { buildWorkflow } from '../src/workflow/graph.js';
import { finalReply } from '../src/workflow/nodes.js';
import { afterExecute, afterUnderstand, afterValidate, canRegenerate } from '../src/workflow/routing.js';
import { runInput } from '../src/workflow/state.js';
import { buildUserPrompt } from '../src/ai/prompts/textToSql.js';
import AppError from '../src/utils/AppError.js';

// ---- stubs: the services the nodes call ------------------------------------------------------

const result = (rows = [['Electronics', 5200.5], ['Furniture', 3100.25], ['Books', 900]]) => ({
  status: 'success',
  columns: [
    { name: 'category_name', type: 'text', category: 'text' },
    { name: 'revenue', type: 'numeric', category: 'number' },
  ],
  rows,
  rowCount: rows.length,
  page: { number: 1, size: 25, offset: 0, hasMore: false, nextPage: null, maxRows: 1000, truncated: false },
});

const generation = (sql = 'SELECT category_name, revenue FROM bi.x WHERE d >= $1::date', status = 'ready') => ({
  status, sql: status === 'ready' ? sql : '', parameters: status === 'ready' ? [{ name: 'start_date', value: '2026-01-01', type: 'date', position: 1, placeholder: '$1', description: '' }] : [],
  explanation: 'Revenue by category.', assumptions: [], clarifyingQuestion: status === 'needs_clarification' ? 'Which metric?' : null,
  suggestedQuestions: [], provider: 'gemini', model: 'stub', latencyMs: 5,
});

function stubs(overrides = {}) {
  const calls = { generateSql: [], validate: 0, execute: 0, route: 0, analyze: 0 };
  const deps = {
    route: async () => { calls.route++; throw new Error('route not expected'); },
    getSchemaContext: async () => ({ schema: { tables: [1, 2, 3], views: [1] }, context: 'SCHEMA CONTEXT' }),
    generateSql: async (input) => { calls.generateSql.push(input); return generation(); },
    validate: async () => { calls.validate++; return { valid: true, errors: [], tables: ['bi.x'] }; },
    execute: async () => { calls.execute++; return result(); },
    analyze: async () => { calls.analyze++; return { status: 'answered', headline: 'Electronics led.', summary: 'It brought $5,200.50.', provider: 'gemini', model: 'stub', latencyMs: 3, visualization: null }; },
    completeResult: async () => result(),
    ruleVisualization: () => null,
    ...overrides,
  };
  for (const [k, fn] of Object.entries(overrides)) {
    if (k === 'route') deps.route = async (...a) => { calls.route++; return fn(...a); };
    if (k === 'validate') deps.validate = async (...a) => { calls.validate++; return fn(...a); };
    if (k === 'execute') deps.execute = async (...a) => { calls.execute++; return fn(...a); };
    if (k === 'generateSql') deps.generateSql = async (input) => { calls.generateSql.push(input); return fn(input); };
  }
  return { deps, calls };
}

const run = async (deps, input = {}, config) => {
  const graph = buildWorkflow({ deps, checkpointer: config ? config.saver : undefined });
  const state = await graph.invoke(runInput({ runId: input.runId ?? 'r1', mode: 'single', message: 'Revenue by category this year', ...input }), config?.config);
  return { state, reply: finalReply(state), path: state.trace.map((t) => t.node), graph };
};

const routeTo = (data) => () => ({
  data: { standaloneQuestion: '', interpretation: '', contextTurns: [], answer: '', chartType: 'none', clarifyingQuestion: '', options: [], ...data },
  provider: 'gemini', model: 'stub', latencyMs: 4,
});

const earlierTurns = [{
  turn: 1, user: 'Revenue by category this year', kind: 'query', assistant: 'Electronics led with $5,200.50.',
  standaloneQuestion: 'Revenue by category in 2026', sql: 'SELECT category_name, revenue FROM bi.x WHERE d >= $1::date',
  parameters: [{ name: 'start_date', value: '2026-01-01' }],
  result: { columns: ['category_name', 'revenue'], rows: [['Electronics', 5200.5], ['Furniture', 3100.25], ['Books', 900]], rowCount: 3 },
}];

// ---- the graph ------------------------------------------------------------------------------

describe('BI workflow (LangGraph)', () => {
  test('a question goes through every step of the example workflow', async () => {
    const { deps } = stubs();
    const { path, reply, state } = await run(deps);
    assert.deepEqual(path, ['understand', 'retrieveSchema', 'generateSql', 'validateSql', 'executeSql', 'analyzeResults', 'generateChart', 'respond']);
    assert.equal(reply.kind, 'query');
    assert.equal(reply.content, 'Electronics led. It brought $5,200.50.');
    assert.equal(state.sqlAttempts, 1);
    assert.equal(reply.payload.workflow.path.length, 8);
    assert.equal(reply.payload.steps.map((s) => s.step).join(','), 'sql,analysis');
  });

  test('the retrieved schema context is what SQL generation receives', async () => {
    const { deps, calls } = stubs();
    await run(deps);
    assert.equal(calls.generateSql[0].schemaContext, 'SCHEMA CONTEXT');
  });

  test('SQL rejected by the validator is regenerated with the validator errors', async () => {
    let n = 0;
    const { deps, calls } = stubs({
      validate: () => (n++ === 0 ? { valid: false, errors: [{ code: 'UNKNOWN_COLUMN', message: 'Column "revenu" does not exist' }] } : { valid: true, errors: [] }),
    });
    const { path, reply, state } = await run(deps);
    assert.deepEqual(path.slice(2, 7), ['generateSql', 'validateSql', 'generateSql', 'validateSql', 'executeSql']);
    assert.equal(calls.generateSql.length, 2);
    assert.deepEqual(calls.generateSql[0].failedAttempts, []);
    assert.equal(calls.generateSql[1].failedAttempts[0].stage, 'validation');
    assert.match(calls.generateSql[1].failedAttempts[0].errors[0], /UNKNOWN_COLUMN/);
    assert.equal(state.sqlAttempts, 2);
    assert.equal(reply.kind, 'query');
    assert.equal(reply.payload.steps[1].step, 'sql (retry 1)');
  });

  test('a database error triggers regeneration; after 3 attempts the error is reported', async () => {
    const { deps, calls } = stubs({
      execute: () => { throw new AppError('division by zero', 400, 'SQL_EXECUTION_ERROR'); },
    });
    const { path, reply, state } = await run(deps);
    assert.equal(calls.generateSql.length, 3);
    assert.equal(path.filter((p) => p === 'executeSql').length, 3);
    assert.equal(path.at(-1), 'respond');
    assert.equal(state.failedAttempts.length, 3);
    assert.equal(reply.kind, 'error');
    assert.match(reply.content, /after 3 attempts/);
    assert.ok(!path.includes('analyzeResults'));
  });

  test('a database outage is retried by the node retry policy, not by regenerating SQL', async () => {
    let n = 0;
    const { deps, calls } = stubs({
      execute: () => { if (n++ === 0) throw new AppError('The database is unavailable.', 503, 'DATABASE_UNAVAILABLE'); return result(); },
    });
    const { reply } = await run(deps);
    assert.equal(calls.execute, 2);
    assert.equal(calls.generateSql.length, 1);
    assert.equal(reply.kind, 'query');
  });

  test('a model outage stops the run (nothing to store)', async () => {
    const { deps } = stubs({ generateSql: () => { throw new AppError('Gemini rate limit reached.', 429, 'AI_RATE_LIMITED'); } });
    await assert.rejects(() => run(deps), /rate limit/);
  });

  test('an analysis failure keeps the result and states the figures from it', async () => {
    const { deps } = stubs({ analyze: async () => { throw new AppError('Gemini is unavailable', 503, 'AI_UNAVAILABLE'); } });
    const { reply } = await run(deps);
    assert.equal(reply.kind, 'query');
    assert.match(reply.content, /The query returned 3 rows\. The first is Category name: Electronics, Revenue: \$5,200\.50/);
    assert.equal(reply.payload.analysis.status, 'failed');
  });

  test('a question needing clarification is answered without running SQL', async () => {
    const { deps, calls } = stubs({ generateSql: () => generation('', 'needs_clarification') });
    const { path, reply } = await run(deps);
    assert.deepEqual(path, ['understand', 'retrieveSchema', 'generateSql', 'respond']);
    assert.equal(calls.validate, 0);
    assert.equal(reply.kind, 'clarify');
  });

  test('conversation: a re-chart validates and re-runs the earlier SQL without generating new SQL', async () => {
    const { deps, calls } = stubs({ route: routeTo({ action: 'rechart', chartType: 'pie', contextTurns: [1], standaloneQuestion: 'Revenue by category in 2026 as a pie chart' }) });
    const { path, reply } = await run(deps, { mode: 'conversation', message: 'Show that as a pie chart', turns: earlierTurns });
    assert.deepEqual(path, ['understand', 'validateSql', 'executeSql', 'generateChart', 'respond']);
    assert.equal(calls.generateSql.length, 0);
    assert.equal(reply.kind, 'chart');
    assert.equal(reply.payload.visualization.config.type, 'pie');
    assert.equal(reply.payload.sourceTurn, 1);
  });

  test('conversation: an answer from an earlier result is checked against its rows', async () => {
    const ok = stubs({ route: routeTo({ action: 'answer_from_context', contextTurns: [1], answer: 'Electronics, with $5,200.50.', standaloneQuestion: 'Top category in 2026' }) });
    const a = await run(ok.deps, { mode: 'conversation', message: 'Which was top again?', turns: earlierTurns });
    assert.deepEqual(a.path, ['understand', 'checkAnswer', 'respond']);
    assert.equal(a.reply.kind, 'answer');
    assert.equal(a.reply.payload.grounding.verified, true);

    const bad = stubs({ route: routeTo({ action: 'answer_from_context', contextTurns: [1], answer: 'Electronics, with $7,777.', standaloneQuestion: 'Top category in 2026' }) });
    const b = await run(bad.deps, { mode: 'conversation', message: 'Which was top again?', turns: earlierTurns });
    assert.deepEqual(b.path.slice(0, 3), ['understand', 'checkAnswer', 'retrieveSchema']);
    assert.equal(b.reply.kind, 'query');
    assert.match(b.reply.payload.fallback, /7,777/);
  });

  test('conversation: follow-ups get the earlier SQL as context; the first message skips routing', async () => {
    const first = stubs();
    await run(first.deps, { mode: 'conversation', turns: [] });
    assert.equal(first.calls.route, 0);

    const follow = stubs({ route: routeTo({ action: 'query', contextTurns: [1], standaloneQuestion: 'Top 5 products in Electronics in 2026' }) });
    const { reply } = await run(follow.deps, { mode: 'conversation', message: 'Top 5 products in that category', turns: earlierTurns });
    assert.equal(follow.calls.generateSql[0].question, 'Top 5 products in Electronics in 2026');
    assert.equal(follow.calls.generateSql[0].conversation[0].sql, earlierTurns[0].sql);
    assert.equal(reply.payload.steps[0].step, 'route');
  });

  test('checkpoints: a conversation thread keeps every step, and each turn starts from a clean state', async () => {
    const saver = new MemorySaver();
    const config = { configurable: { thread_id: 'conversation:test' } };
    const one = stubs();
    await run(one.deps, { runId: 'turn-1', mode: 'conversation', turns: [] }, { saver, config });
    const two = stubs({ route: routeTo({ action: 'clarify', clarifyingQuestion: 'Which one?', options: ['A?', 'B?'] }) });
    const { state, graph } = await run(two.deps, { runId: 'turn-2', mode: 'conversation', message: 'And the other one?', turns: earlierTurns }, { saver, config });

    assert.deepEqual(state.trace.map((t) => t.node), ['understand', 'respond']); // turn 1's steps are not carried over
    assert.equal(state.execution, null); // nor its result
    assert.equal(state.response.kind, 'clarify');

    const saved = await graph.getState(config);
    assert.equal(saved.values.runId, 'turn-2');
    const history = [];
    for await (const snap of graph.getStateHistory(config)) history.push(snap.values.runId);
    assert.ok(history.filter((r) => r === 'turn-1').length >= 8); // one checkpoint per node of turn 1
    assert.ok(history.includes('turn-2'));
  });
});

// ---- routing and prompts ----------------------------------------------------------------------

describe('workflow routing', () => {
  test('conditional edges', () => {
    assert.equal(afterUnderstand({ action: 'query' }), 'retrieveSchema');
    assert.equal(afterUnderstand({ action: 'rechart', sql: 'SELECT 1' }), 'validateSql');
    assert.equal(afterUnderstand({ action: 'rechart', sql: '' }), 'retrieveSchema');
    assert.equal(afterUnderstand({ action: 'clarify' }), 'respond');
    assert.equal(afterValidate({ validation: { valid: false }, sqlSource: 'generated', sqlAttempts: 1 }), 'generateSql');
    assert.equal(afterValidate({ validation: { valid: false }, sqlSource: 'generated', sqlAttempts: 3 }), 'respond');
    assert.equal(afterValidate({ validation: { valid: false }, sqlSource: 'earlier_turn', sqlAttempts: 0 }), 'respond');
    assert.equal(afterExecute({ execution: { status: 'success' }, sqlSource: 'earlier_turn' }), 'generateChart');
    assert.equal(afterExecute({ execution: { status: 'success' }, sqlSource: 'generated' }), 'analyzeResults');
    assert.equal(canRegenerate({ sqlSource: 'generated', sqlAttempts: 2 }), true);
  });

  test('a regeneration prompt shows the failed SQL and its errors', () => {
    const prompt = buildUserPrompt('Revenue by category', {
      today: new Date('2026-12-08T00:00:00Z'),
      failedAttempts: [{ stage: 'execution', sql: 'SELECT revenu\nFROM bi.x', errors: ['SQL_EXECUTION_ERROR: column "revenu" does not exist'] }],
    });
    assert.match(prompt, /FAILED/);
    assert.match(prompt, /failed in the database/);
    assert.match(prompt, / {4}SELECT revenu\n {4}FROM bi\.x/);
    assert.match(prompt, /column "revenu" does not exist/);
  });
});
