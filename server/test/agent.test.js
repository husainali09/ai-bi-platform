import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildTurns, contextEvidence, queriesForSql, referencedResultTurn, titleFrom } from '../src/agent/context.js';
import { buildRoutingUserPrompt } from '../src/ai/prompts/conversation.js';
import { chartOfType } from '../src/charts/chartConfig.js';
import { allowedNumbers, findUngroundedNumbers } from '../src/analysis/grounding.js';

const exec = (columns, rows) => ({ status: 'success', columns: columns.map(([name, category = 'number']) => ({ name, category, type: 'numeric' })), rows, rowCount: rows.length });
const messages = [
  { role: 'user', content: 'Show me total revenue this year.' },
  { role: 'assistant', kind: 'query', content: 'Net revenue in 2026 is $236,079.79.', payload: {
    standaloneQuestion: 'Total net revenue in 2026', sql: 'SELECT sum(total) AS net_revenue FROM bi.order_facts WHERE order_date >= $1::date',
    parameters: [{ name: 'year_start', value: '2026-01-01' }], execution: exec([['net_revenue']], [[236079.79]]) } },
  { role: 'user', content: 'Which month performed the best?' },
  { role: 'assistant', kind: 'query', content: 'November 2026 had the highest revenue.', payload: {
    standaloneQuestion: 'Which month in 2026 had the highest net revenue?', sql: 'SELECT order_month, sum(total) AS net_revenue FROM bi.order_facts GROUP BY 1 ORDER BY 2 DESC',
    parameters: [{ name: 'year_start', value: '2026-01-01' }],
    execution: exec([['order_month', 'datetime'], ['net_revenue']], [['2026-11-01', 36873.84], ['2026-09-01', 24743.56], ['2026-06-01', 24043.25]]) } },
  { role: 'user', content: 'hi' },
  { role: 'assistant', kind: 'text', content: 'Hello! Ask me about sales.', payload: {} },
];

describe('conversation context', () => {
  const turns = buildTurns(messages);

  test('pairs messages into numbered turns with SQL and result rows', () => {
    assert.equal(turns.length, 3);
    assert.equal(turns[1].turn, 2);
    assert.equal(turns[1].standaloneQuestion, 'Which month in 2026 had the highest net revenue?');
    assert.deepEqual(turns[1].result.columns, ['order_month', 'net_revenue']);
    assert.deepEqual(turns[1].result.rows[0], ['2026-11-01', 36873.84]);
    assert.equal(turns[2].result, undefined);
  });

  test('keeps only the most recent turns and rows', () => {
    const many = Array.from({ length: 12 }, () => messages.slice(0, 2)).flat();
    const t = buildTurns(many, { turns: 8, rowsPerResult: 1, queriesForSql: 2 });
    assert.equal(t.length, 8);
    assert.equal(t[0].turn, 5);
  });

  test('earlier queries for Text-to-SQL: the cited turns, else the latest two', () => {
    assert.deepEqual(queriesForSql(turns, [1]).map((q) => q.question), ['Total net revenue in 2026']);
    assert.equal(queriesForSql(turns, []).length, 2);
    assert.equal(queriesForSql(turns, [])[1].parameters[0].value, '2026-01-01');
  });

  test('the result a follow-up refers to', () => {
    assert.equal(referencedResultTurn(turns, []).turn, 2);
    assert.equal(referencedResultTurn(turns, [1]).turn, 1);
    assert.equal(referencedResultTurn(buildTurns(messages.slice(4)), []), null);
  });

  test('the routing prompt shows earlier rows so "that month" can be resolved', () => {
    const p = buildRoutingUserPrompt({ turns, message: 'Show me the top five products in that month.', dataRange: { firstOrderDate: '2024-01-01', lastOrderDate: '2026-11-30' }, today: new Date('2026-12-07') });
    assert.match(p, /Turn 2\nUser: Which month performed the best\?/);
    assert.match(p, /2026-11-01\t36873.84/);
    assert.match(p, /LATEST USER MESSAGE:\n"""\nShow me the top five products in that month\./);
  });

  test('an answer from earlier results may only quote their numbers', () => {
    const ev = contextEvidence(turns);
    const allowed = allowedNumbers({ rows: ev.rows, texts: ev.texts, question: 'what was it?' });
    assert.deepEqual(findUngroundedNumbers('November 2026 had $36,873.84.', allowed), []);
    assert.deepEqual(findUngroundedNumbers('November 2026 had $40,000.', allowed), ['$40,000']);
  });

  test('titles are trimmed', () => assert.equal(titleFrom('x'.repeat(100)).length, 78));
});

describe('charts on request', () => {
  const months = { columns: [{ name: 'order_month', category: 'datetime', type: 'date' }, { name: 'net_revenue', category: 'number', type: 'numeric' }], rows: [['2026-01-01', 1], ['2026-02-01', 2], ['2026-03-01', 3]] };
  const cats = { columns: [{ name: 'category_name', category: 'text', type: 'text' }, { name: 'revenue', category: 'number', type: 'numeric' }], rows: [['A', 5], ['B', 3]] };
  test('bar and table are always possible; a pie over months is refused with the reason', () => {
    assert.equal(chartOfType(months, 'bar').visualization.config.type, 'bar');
    assert.equal(chartOfType(months, 'table').visualization.display, 'table');
    const pie = chartOfType(months, 'pie');
    assert.equal(pie.valid, false);
    assert.match(pie.errors[0], /time/i);
  });
  test('a pie of categories works', () => assert.equal(chartOfType(cats, 'pie').visualization.config.type, 'pie'));
});
