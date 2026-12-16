/**
 * Conversation context (Step 9): turns stored messages into the compact history the agent reasons
 * over, and picks what earlier queries to reuse. Pure functions; see test/agent.test.js.
 */

export const CONTEXT_LIMITS = { turns: 8, rowsPerResult: 15, queriesForSql: 2 };

const cell = (v) => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  return String(v).replace(/[\t\n\r]/g, ' ').slice(0, 80);
};

/**
 * Pairs user and assistant messages into numbered turns (oldest first), keeping the last few.
 * Query turns carry their standalone question, SQL, parameters and the first rows of the result.
 * @param {{ role: string, content: string, kind: string, payload: object }[]} messages
 */
export function buildTurns(messages, limits = CONTEXT_LIMITS) {
  const turns = [];
  let current = null;
  for (const m of messages) {
    if (m.role === 'user') {
      current = { turn: turns.length + 1, user: m.content };
      turns.push(current);
    } else if (current) {
      const p = m.payload ?? {};
      current.kind = m.kind;
      current.assistant = m.content;
      current.standaloneQuestion = p.standaloneQuestion ?? null;
      if (p.sql) {
        current.sql = p.sql;
        current.parameters = (p.parameters ?? []).map((x) => ({ name: x.name, value: x.value }));
      }
      const ex = p.execution;
      if (ex?.status === 'success') {
        current.result = {
          columns: ex.columns.map((c) => c.name),
          rows: ex.rows.slice(0, limits.rowsPerResult).map((r) => r.map(cell)),
          rowCount: ex.rowCount,
        };
      }
      current = null;
    }
  }
  return turns.filter((t) => t.assistant !== undefined).slice(-limits.turns);
}

/** The earlier queries Text-to-SQL should see: the turns the message relies on, else the latest. */
export function queriesForSql(turns, contextTurns = [], limits = CONTEXT_LIMITS) {
  const withSql = turns.filter((t) => t.sql);
  const chosen = withSql.filter((t) => contextTurns.includes(t.turn));
  const list = (chosen.length ? chosen : withSql).slice(-limits.queriesForSql);
  return list.map((t) => ({ question: t.standaloneQuestion ?? t.user, sql: t.sql, parameters: t.parameters ?? [] }));
}

/** The turn a "rechart" or "answer from context" refers to: the latest cited turn with a result, else the latest result. */
export function referencedResultTurn(turns, contextTurns = []) {
  const withResult = turns.filter((t) => t.sql && t.result);
  const cited = withResult.filter((t) => contextTurns.includes(t.turn));
  return (cited.length ? cited : withResult).at(-1) ?? null;
}

/** Everything a reply drawn from earlier results may quote: their rows and texts. */
export function contextEvidence(turns) {
  return {
    rows: turns.flatMap((t) => t.result?.rows ?? []),
    texts: turns.flatMap((t) => [t.user, t.assistant, t.standaloneQuestion ?? '', ...(t.parameters ?? []).map((p) => String(p.value))]),
  };
}

/** A short conversation title from the first question. */
export function titleFrom(text) {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 80 ? `${clean.slice(0, 77)}…` : clean;
}
