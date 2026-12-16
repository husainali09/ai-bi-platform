import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api/client';
import type { AiProviderId, AnalysisResult, AskResponse, Clarification, QueryExecution, SqlGeneration, SqlIssue, SqlStatus, Visualization } from '../api/types';
import { ChartView, ResultTable } from '../components/charts';
import { QueryResults } from '../components/QueryResults';
import { AnalysisPanel } from '../components/AnalysisPanel';
import { useApi } from '../hooks/useApi';
import { ErrorMessage, Loading } from '../components/StateMessage';
import { formatNumber } from '../utils/format';

const EXAMPLES = [
  'Show me the top five products by revenue this month.',
  'What was our net revenue by month in 2026?',
  'Who were our top 5 customers by revenue in 2025?',
  'Which product category grew the most from 2024 to 2025?',
  'What is the refund rate by payment method?',
  'Average order value by customer segment and channel this year',
  'Customers who bought electronics but never furniture, with their total spend',
  'Compare the regions',
  'How many visitors came to our website last month?',
];

const STATUS: Record<SqlStatus, { title: string; badge: string; label: string }> = {
  ready: { title: 'Generated SQL', badge: 'badge-success', label: 'ready' },
  needs_clarification: { title: 'Needs clarification', badge: 'badge-warning', label: 'needs clarification' },
  unanswerable: { title: 'Not answerable from this database', badge: 'badge-danger', label: 'unanswerable' },
};

const SHAPE_LABEL: Record<string, string> = {
  single_value: 'Single value',
  single_row: 'Single row',
  table: 'Table',
  time_series: 'Time series',
};

const PAGE_SIZE = 25;

/** Errors from POST /sql/execute that describe the query rather than the system: shown with the results. */
function toExecution(err: unknown): QueryExecution | null {
  if (!(err instanceof ApiError)) return null;
  if (err.code === 'SQL_VALIDATION_FAILED') {
    const errors = (err.details as { errors?: SqlIssue[] } | undefined)?.errors ?? [];
    return { status: 'rejected', reason: err.message, errors };
  }
  if (['SQL_EXECUTION_ERROR', 'QUERY_TIMEOUT', 'QUERY_NOT_PERMITTED', 'QUERY_TOO_COMPLEX', 'PAGE_OUT_OF_RANGE'].includes(err.code)) {
    return { status: 'failed', error: { code: err.code, message: err.message, details: err.details as never } };
  }
  return null;
}

const formatValue = (v: string | number | boolean) => (typeof v === 'string' ? v : String(v));

/** Text-to-SQL: ask a business question, get schema-aware SQL from Gemini or Claude (not executed). */
export function AskAiPage() {
  const providers = useApi((signal) => api.ai.providers({ signal }));
  const [provider, setProvider] = useState<AiProviderId | ''>('');
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState<SqlGeneration | AskResponse | null>(null);
  const [execution, setExecution] = useState<QueryExecution | null>(null);
  const [running, setRunning] = useState(false);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [explain, setExplain] = useState(true);
  const [visualization, setVisualization] = useState<Visualization | null>(null);
  const [charting, setCharting] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [pending, setPending] = useState(false);
  const [showContext, setShowContext] = useState(false);
  const [answer, setAnswer] = useState('');
  const schema = useApi((signal) => (showContext ? api.ai.schema({ signal }) : Promise.resolve(null)), [showContext]);

  useEffect(() => {
    if (providers.data && !provider) setProvider(providers.data.defaultProvider);
  }, [providers.data, provider]);

  /** run=true: generate, validate and execute (POST /ai/ask). run=false: generate only. */
  const generate = async (q: string, clarification?: Clarification, run = true) => {
    if (q.trim().length < 3 || pending) return;
    setPending(true);
    setError(null);
    try {
      const body = { question: q.trim(), provider: provider || undefined, clarification };
      if (run) {
        const r = await api.ai.ask({ ...body, pageSize: PAGE_SIZE, analyze: explain });
        setResult(r);
        setExecution(r.execution);
        setAnalysis(r.analysis ?? null);
        setVisualization(r.visualization ?? null);
      } else {
        setResult(await api.ai.generateSql(body));
        setExecution(null);
        setAnalysis(null);
        setVisualization(null);
      }
      setAnswer('');
    } catch (err) {
      setResult(null);
      setExecution(null);
      setAnalysis(null);
      setVisualization(null);
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setPending(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void generate(question);
  };

  /** Runs (or pages through) the current SQL via POST /sql/execute - validated again on the server. */
  /** Explains the current query's result (the server runs the query again, read-only). */
  const analyzeNow = async () => {
    if (!result?.sql || analyzing) return;
    setAnalyzing(true);
    try {
      const a = await api.ai.analyze({
        question: result.question,
        sql: result.sql,
        params: result.parameters.map((p) => p.value),
        parameterNames: result.parameters.map((p) => p.name),
        provider: provider || undefined,
      });
      setAnalysis(a);
      if (a.visualization !== undefined) setVisualization(a.visualization);
    } catch (err) {
      setAnalysis({
        status: 'failed',
        error: { code: err instanceof ApiError ? err.code : 'ERROR', message: err instanceof Error ? err.message : String(err) },
      });
    } finally {
      setAnalyzing(false);
    }
  };

  /** Chart for the current query: useAi=false picks one by rules (no model call). */
  const chartNow = async (useAi: boolean) => {
    if (!result?.sql || charting) return;
    setCharting(true);
    try {
      const r = await api.ai.chart({
        question: result.question,
        sql: result.sql,
        params: result.parameters.map((p) => p.value),
        provider: provider || undefined,
        useAi,
      });
      setVisualization(r.visualization);
    } catch (err) {
      if (useAi) setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setCharting(false);
    }
  };

  const runQuery = async (page = 1) => {
    if (!result?.sql || running) return;
    setRunning(true);
    try {
      const executed = await api.sql.execute({ sql: result.sql, params: result.parameters.map((p) => p.value), page, pageSize: PAGE_SIZE });
      setExecution(executed);
      if (page === 1 && !visualization && executed.rowCount > 0) void chartNow(false);
    } catch (err) {
      const asExecution = toExecution(err);
      if (asExecution) setExecution(asExecution);
      else setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setRunning(false);
    }
  };

  /** Picking a suggested question replaces the question and generates again. */
  const ask = (q: string) => {
    setQuestion(q);
    void generate(q);
  };

  const sendAnswer = (e: FormEvent) => {
    e.preventDefault();
    if (!result || !answer.trim()) return;
    void generate(result.question, { question: result.clarifyingQuestion ?? undefined, answer: answer.trim() });
  };

  // Step 7: the chart (or a compact table when a chart would not help) shown with the answer.
  const successful = execution?.status === 'success' ? execution : null;
  const chart = visualization ? (
    <ChartView key={`${visualization.config.type}:${visualization.config.title}`} visualization={visualization}
      table={successful ? <ResultTable result={successful} /> : <p className="muted small">See the results below.</p>} />
  ) : null;

  return (
    <>
      <header className="page-header">
        <h1>Ask AI</h1>
        <p className="muted">
          Ask a business question. The AI writes a parameterized PostgreSQL query from the database schema; the server
          validates it (SELECT only, permitted tables, columns and functions) and runs it read-only.
        </p>
      </header>

      <section className="card">
        <form className="ask-form" onSubmit={submit}>
          <label className="field">
            <span>Question</span>
            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. Which products sold the most units last quarter?"
              rows={3}
              maxLength={1000}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submit(e);
              }}
            />
          </label>
          <div className="chips">
            {EXAMPLES.map((q) => (
              <button key={q} type="button" className="chip" onClick={() => setQuestion(q)}>
                {q}
              </button>
            ))}
          </div>
          <div className="toolbar">
            <label>
              Model{' '}
              <select value={provider} onChange={(e) => setProvider(e.target.value as AiProviderId)} disabled={!providers.data}>
                {providers.data?.data.map((p) => (
                  <option key={p.id} value={p.id} disabled={!p.configured}>
                    {p.label} ({p.model}){p.configured ? '' : ' - not configured'}
                  </option>
                ))}
              </select>
            </label>
            <label className="check">
              <input type="checkbox" checked={explain} onChange={(e) => setExplain(e.target.checked)} /> Explain results with AI
            </label>
            <span className="actions">
              <button
                type="button"
                className="button"
                disabled={pending || question.trim().length < 3}
                onClick={() => void generate(question, undefined, false)}
              >
                Generate SQL only
              </button>
              <button type="submit" className="button primary" disabled={pending || question.trim().length < 3}>
                {pending ? 'Working…' : 'Ask'}
              </button>
            </span>
          </div>
          {providers.error && <ErrorMessage error={providers.error} onRetry={providers.reload} />}
        </form>
      </section>

      {pending && <Loading label="The model is writing a query; then it is validated and run read-only…" />}
      {error && !pending && <ErrorMessage error={error} />}

      {result && !analysis && !analyzing && !pending && (chart || charting) && (
        <section className="card chart-card">
          <div className="card-header">
            <h2>{visualization?.display === 'table' ? 'Result' : 'Chart'}</h2>
            {visualization?.source === 'rules' && visualization.display === 'chart' && (
              <button type="button" className="button" disabled={charting} onClick={() => void chartNow(true)}>
                {charting ? 'Choosing…' : 'Let AI choose the chart'}
              </button>
            )}
          </div>
          {charting ? <Loading label="Choosing a chart for the result…" /> : chart}
        </section>
      )}

      {result && (analysis || analyzing) && !pending && (
        <section className="card">
          <div className="card-header">
            <h2>Analysis</h2>
            {result.sql && (
              <button type="button" className="button" disabled={analyzing} onClick={() => void analyzeNow()}>
                {analyzing ? 'Analysing…' : 'Analyse again'}
              </button>
            )}
          </div>
          {analyzing ? (
            <Loading label="Reading the result and computing the figures…" />
          ) : (
            analysis && (
              <div className={`analysis-layout${chart ? ' has-chart' : ''}`}>
                <AnalysisPanel analysis={analysis} onAsk={ask} />
                {chart}
              </div>
            )
          )}
        </section>
      )}

      {result && !pending && (
        <section className="card">
          <div className="card-header">
            <h2>
              {STATUS[result.status].title}{' '}
              <span className={`badge ${STATUS[result.status].badge}`}>{STATUS[result.status].label}</span>
            </h2>
            <span className="muted small">
              {result.provider} · {result.model} · {(result.latencyMs / 1000).toFixed(1)} s ·{' '}
              {formatNumber(result.usage.inputTokens)} in / {formatNumber(result.usage.outputTokens)} out tokens
            </span>
          </div>
          {result.clarification && (
            <p className="muted small">
              Your answer: <em>{result.clarification.answer}</em>
            </p>
          )}

          {result.status === 'needs_clarification' && result.clarifyingQuestion && (
            <form className="clarify" onSubmit={sendAnswer}>
              <p>
                <strong>{result.clarifyingQuestion}</strong>
              </p>
              <div className="toolbar">
                <input
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  placeholder="Your answer, e.g. net revenue by quarter in 2026"
                  maxLength={500}
                />
                <button type="submit" className="button primary" disabled={!answer.trim()}>
                  Answer
                </button>
              </div>
            </form>
          )}

          {result.suggestedQuestions.length > 0 && (
            <>
              <h3 className="subheading">{result.status === 'ready' ? 'You might also ask' : 'Try one of these'}</h3>
              <div className="chips">
                {result.suggestedQuestions.map((q) => (
                  <button key={q} type="button" className="chip" onClick={() => ask(q)}>
                    {q}
                  </button>
                ))}
              </div>
            </>
          )}

          <p>{result.explanation}</p>

          {result.sql && (
            <>
              {result.status === 'needs_clarification' && (
                <p className="muted small">Preview for the most likely reading. Answer the question above to refine it.</p>
              )}
              <pre className="sql">{result.sql}</pre>
              {'validation' in result && result.validation?.valid && (
                <p className="muted small">
                  ✓ Validated: one read-only SELECT over permitted tables ({result.validation.tables.join(', ')}), allowed
                  functions only, parameters bound separately.
                </p>
              )}

              {result.parameters.length > 0 && (
                <>
                  <h3 className="subheading">Parameters</h3>
                  <div className="table-scroll">
                    <table className="table">
                      <thead>
                        <tr><th>Placeholder</th><th>Name</th><th>Type</th><th>Value</th><th>Meaning</th></tr>
                      </thead>
                      <tbody>
                        {result.parameters.map((p) => (
                          <tr key={p.placeholder}>
                            <td><code>{p.placeholder}</code></td>
                            <td>{p.name}</td>
                            <td className="muted">{p.type}</td>
                            <td><code>{formatValue(p.value)}</code></td>
                            <td>{p.description}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              <h3 className="subheading">Expected result</h3>
              <p className="muted small">
                {SHAPE_LABEL[result.expectedResult.shape] ?? result.expectedResult.shape}
                {result.expectedResult.rows && ` · ${result.expectedResult.rows}`}
              </p>
              <div className="table-scroll">
                <table className="table">
                  <thead>
                    <tr><th>Column</th><th>Type</th><th>Description</th></tr>
                  </thead>
                  <tbody>
                    {result.expectedResult.columns.map((c) => (
                      <tr key={c.name}>
                        <td><code>{c.name}</code></td>
                        <td className="muted">{c.type}</td>
                        <td>{c.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {result.assumptions.length > 0 && (
            <>
              <h3 className="subheading">Assumptions</h3>
              <ul className="plain-list">{result.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
            </>
          )}
          {result.warnings.length > 0 && (
            <>
              <h3 className="subheading">Warnings</h3>
              <ul className="plain-list warning-list">{result.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </>
          )}
          {(result.tablesUsed.length > 0 || result.features.length > 0) && (
            <p className="muted small">
              {result.tablesUsed.length > 0 && <>Tables: {result.tablesUsed.map((t) => <code key={t} className="tag">{t}</code>)}</>}
              {result.features.length > 0 && <> · Uses: {result.features.map((f) => <span key={f} className="tag">{f.replace(/_/g, ' ')}</span>)}</>}
            </p>
          )}
        </section>
      )}

      {result?.sql && !pending && (
        <section className="card">
          <div className="card-header">
            <h2>Results</h2>
            <span className="actions">
              {execution?.status === 'success' && !analysis && (
                <button type="button" className="button" disabled={analyzing} onClick={() => void analyzeNow()}>
                  {analyzing ? 'Analysing…' : 'Explain with AI'}
                </button>
              )}
              <button type="button" className="button" disabled={running} onClick={() => void runQuery(1)}>
                {running ? 'Running…' : execution && execution.status !== 'skipped' ? 'Run again' : 'Run query'}
              </button>
            </span>
          </div>
          {execution ? (
            <QueryResults execution={execution} onPage={(n) => void runQuery(n)} paging={running} />
          ) : (
            <p className="muted">Not run yet. The query is validated on the server before it runs, read-only.</p>
          )}
        </section>
      )}

      <section className="card">
        <div className="card-header">
          <h2>Schema context</h2>
          <button type="button" className="button" onClick={() => setShowContext((s) => !s)}>
            {showContext ? 'Hide' : 'Show what the AI sees'}
          </button>
        </div>
        <p className="muted small">
          Models receive only this description of tables, columns, relationships and business rules. They get no
          database connection, credentials or data rows.
        </p>
        {showContext && schema.error && <ErrorMessage error={schema.error} onRetry={schema.reload} />}
        {showContext && !schema.data && !schema.error && <Loading />}
        {showContext && schema.data && (
          <>
            <p className="muted small">
              {schema.data.schema.tables.length} tables, {schema.data.schema.views.length} views,{' '}
              {schema.data.schema.relationships.length} relationships · ~{formatNumber(schema.data.approxTokens)} tokens
            </p>
            <pre className="context">{schema.data.context}</pre>
          </>
        )}
      </section>
    </>
  );
}
