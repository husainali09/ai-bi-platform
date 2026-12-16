import { Fragment, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import type { AiProviderId, EvalResult, EvalRunDetail, EvalStatus } from '../api/types';
import { ResultDetails } from '../components/evaluation/ResultDetails';
import { ScoreBar } from '../components/evaluation/ScoreBar';
import { TrendChart } from '../components/evaluation/TrendChart';
import { StatCard } from '../components/StatCard';
import { ErrorMessage, Loading } from '../components/StateMessage';
import { useApi } from '../hooks/useApi';
import { formatDateTime, formatNumber } from '../utils/format';

const STATUS_BADGE: Record<EvalStatus, string> = { pass: 'badge-success', fail: 'badge-danger', error: 'badge-warning' };
const seconds = (ms: number | null | undefined) => (ms === null || ms === undefined ? '—' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

/**
 * Step 11: AI evaluation dashboard. Runs predefined business questions, conversations, security
 * and chart tests, and shows the scores, failures and reliability metrics of each run.
 */
export function EvaluationPage() {
  const suitesInfo = useApi((signal) => api.evaluation.suites({ signal }));
  const providers = useApi((signal) => api.ai.providers({ signal }));
  const [version, setVersion] = useState(0);
  const runs = useApi((signal) => api.evaluation.runs({ signal }), [version]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [run, setRun] = useState<EvalRunDetail | null>(null);
  const [runError, setRunError] = useState<Error | null>(null);
  const [chosen, setChosen] = useState<string[]>(['security', 'charts']);
  const [provider, setProvider] = useState<AiProviderId | ''>('');
  const [starting, setStarting] = useState(false);
  const [suiteFilter, setSuiteFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | EvalStatus | 'not-pass'>('');
  const [open, setOpen] = useState<Set<string>>(new Set());

  const runId = selectedId ?? runs.data?.data[0]?.id ?? null;

  useEffect(() => {
    if (providers.data && !provider) setProvider(providers.data.defaultProvider);
  }, [providers.data, provider]);

  // Load the selected run; poll while it is running.
  useEffect(() => {
    if (!runId) return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const r = await api.evaluation.run(runId);
        if (cancelled) return;
        setRun(r);
        setRunError(null);
        if (r.status === 'running') timer = setTimeout(load, 3000);
        else if (runs.data?.data.find((x) => x.id === r.id)?.status === 'running') setVersion((v) => v + 1);
      } catch (err) {
        if (!cancelled) setRunError(err instanceof Error ? err : new Error(String(err)));
      }
    };
    void load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [runId, runs.data]);

  const start = async () => {
    setStarting(true);
    setRunError(null);
    try {
      const r = await api.evaluation.start({ suites: chosen, provider: provider || undefined });
      setSelectedId(r.id);
      setVersion((v) => v + 1);
    } catch (err) {
      setRunError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setStarting(false);
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm('Delete this evaluation run and its results?')) return;
    await api.evaluation.remove(id).catch((err) => setRunError(err instanceof Error ? err : new Error(String(err))));
    if (selectedId === id) setSelectedId(null);
    setRun(null);
    setVersion((v) => v + 1);
  };

  const results = useMemo(() => (run?.results ?? []).filter((r) =>
    (!suiteFilter || r.suite === suiteFilter) &&
    (!statusFilter || (statusFilter === 'not-pass' ? r.status !== 'pass' : r.status === statusFilter))), [run, suiteFilter, statusFilter]);

  const toggle = (id: string) => setOpen((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  const s = run?.summary;
  const usesAi = suitesInfo.data?.suites.filter((x) => chosen.includes(x.id) && x.usesAi) ?? [];
  const catKeys = Object.keys(suitesInfo.data?.categories ?? {});
  const catOrder = (k: string) => (catKeys.indexOf(k) < 0 ? 999 : catKeys.indexOf(k));
  const catLabel = (k: string) => suitesInfo.data?.categories[k] ?? k;
  const suiteLabel = (k: string) => suitesInfo.data?.suites.find((x) => x.id === k)?.label ?? k;
  const running = runs.data?.data.some((r) => r.status === 'running');

  return (
    <>
      <header className="page-header">
        <h1>AI Evaluation</h1>
        <p className="muted">
          Predefined business questions with expected results (from hand-written reference queries, run at evaluation time),
          follow-up conversations, hallucination checks, SQL security and chart tests. Generated SQL is judged by its result,
          not its text.
        </p>
      </header>

      <section className="card">
        <div className="card-header"><h2>Run an evaluation</h2></div>
        {suitesInfo.error && <ErrorMessage error={suitesInfo.error} onRetry={suitesInfo.reload} />}
        <div className="eval-suite-picker">
          {suitesInfo.data?.suites.map((x) => (
            <label key={x.id} className="check">
              <input type="checkbox" checked={chosen.includes(x.id)}
                onChange={(e) => setChosen((c) => (e.target.checked ? [...c, x.id] : c.filter((y) => y !== x.id)))} />
              {x.label} <span className="muted small">({x.cases} case{x.cases === 1 ? '' : 's'}{x.usesAi ? ', uses AI' : ', no AI'})</span>
            </label>
          ))}
        </div>
        <div className="toolbar">
          <label>
            Model{' '}
            <select value={provider} onChange={(e) => setProvider(e.target.value as AiProviderId)} disabled={!providers.data || usesAi.length === 0}>
              {providers.data?.data.map((p) => (
                <option key={p.id} value={p.id} disabled={!p.configured}>{p.label} ({p.model})</option>
              ))}
            </select>
          </label>
          <span className="muted small">
            {usesAi.length
              ? `AI suites make about ${usesAi.reduce((a, x) => a + x.cases * (x.id === 'conversation' ? 6 : 2), 0)} model calls and take several minutes. They can also be run with "npm run eval".`
              : 'Security and chart tests make no model calls.'}
          </span>
          <button type="button" className="button primary" disabled={starting || !chosen.length || running} onClick={() => void start()}>
            {running ? 'A run is in progress…' : starting ? 'Starting…' : 'Run evaluation'}
          </button>
        </div>
      </section>

      <section className="card">
        <div className="card-header">
          <h2>Runs</h2>
          {runs.data && runs.data.data.length > 0 && (
            <select value={runId ?? ''} onChange={(e) => setSelectedId(e.target.value)} aria-label="Evaluation run">
              {runs.data.data.map((r) => (
                <option key={r.id} value={r.id}>
                  {formatDateTime(r.startedAt)} · {r.suites.join(', ')}{r.model ? ` · ${r.model}` : ''} · {r.status === 'running' ? `running ${r.completedCases}/${r.totalCases}` : r.status === 'failed' ? 'failed' : `${r.summary?.score ?? '—'}%`}
                </option>
              ))}
            </select>
          )}
        </div>
        {runs.error && <ErrorMessage error={runs.error} onRetry={runs.reload} />}
        {runs.data && runs.data.data.length === 0 && <p className="muted">No runs yet. Start one above, or run "npm run eval" in the server folder.</p>}
        {runs.data && <TrendChart runs={runs.data.data} />}
      </section>

      {runError && <ErrorMessage error={runError} />}
      {runId && !run && !runError && <Loading label="Loading the run…" />}

      {run && (
        <>
          {run.status === 'running' && (
            <section className="card">
              <p><strong>Running</strong> · {run.completedCases} of {run.totalCases} cases done</p>
              <div className="score-track"><div className="score-fill score-good" style={{ width: `${(100 * run.completedCases) / Math.max(1, run.totalCases)}%` }} /></div>
            </section>
          )}
          {run.status === 'failed' && <p className="callout callout-danger">This run failed: {run.error}</p>}

          {s && (
            <>
              <div className="stat-grid">
                <StatCard label="Overall score" value={s.score === null ? '—' : `${s.score}%`} hint={`${s.passed} passed · ${s.failed} failed of ${s.total - s.errored} run`} />
                <StatCard label="Reliability" value={s.reliability === null ? '—' : `${s.reliability}%`} hint={`${s.errored} case(s) could not run (model or database unavailable)`} />
                <StatCard label="Latency" value={seconds(s.metrics.latencyAvgMs)} hint={`average · median ${seconds(s.metrics.latencyP50Ms)} · p95 ${seconds(s.metrics.latencyP95Ms)}`} />
                <StatCard label="Tokens" value={formatNumber(s.metrics.inputTokens + s.metrics.outputTokens)} hint={`${formatNumber(s.metrics.inputTokens)} in · ${formatNumber(s.metrics.outputTokens)} out · ${s.metrics.aiCalls} model calls`} />
                <StatCard label="Execution errors" value={formatNumber(s.metrics.executionErrors)} hint={`${s.metrics.sqlRegenerations} SQL regeneration(s)`} />
              </div>

              <div className="eval-grid">
                <section className="card">
                  <div className="card-header"><h2>Scores by dimension</h2><span className="muted small">share of checks passed</span></div>
                  {Object.entries(s.dimensions).map(([k, d]) => <ScoreBar key={k} label={d.label} score={d.score} detail={`${d.passed}/${d.checks} checks`} />)}
                </section>
                <section className="card">
                  <div className="card-header"><h2>Pass rate by scenario</h2><span className="muted small">cases fully passed</span></div>
                  {Object.entries(s.categories).sort(([a], [b]) => catOrder(a) - catOrder(b)).map(([k, g]) => (
                    <ScoreBar key={k} label={catLabel(k)} score={g.score} detail={`${g.passed}/${g.passed + g.failed}${g.errored ? ` · ${g.errored} error` : ''}`} />
                  ))}
                </section>
              </div>
            </>
          )}

          <section className="card">
            <div className="card-header">
              <h2>Results</h2>
              <span className="actions">
                <select value={suiteFilter} onChange={(e) => setSuiteFilter(e.target.value)} aria-label="Suite">
                  <option value="">All suites</option>
                  {run.suites.map((x) => <option key={x} value={x}>{suiteLabel(x)}</option>)}
                </select>
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} aria-label="Status">
                  <option value="">All results</option>
                  <option value="not-pass">Failed or errors</option>
                  <option value="pass">Passed</option>
                  <option value="fail">Failed</option>
                  <option value="error">Errors</option>
                </select>
                {run.status !== 'running' && <button type="button" className="button" onClick={() => void remove(run.id)}>Delete run</button>}
              </span>
            </div>
            <p className="muted small">
              {run.model ? `${run.provider} · ${run.model} · ` : ''}started {formatDateTime(run.startedAt)}
              {run.finishedAt ? ` · finished ${formatDateTime(run.finishedAt)}` : ''} · click a row for details
            </p>
            <div className="table-scroll">
              <table className="table eval-table">
                <thead>
                  <tr><th>Result</th><th>Case</th><th>Scenario</th><th className="num">Checks</th><th className="num">Latency</th><th className="num">Tokens</th></tr>
                </thead>
                <tbody>
                  {results.map((r: EvalResult) => (
                    <Fragment key={r.id}>
                      <tr className="eval-row" onClick={() => toggle(r.id)} aria-expanded={open.has(r.id)}>
                        <td><span className={`badge ${STATUS_BADGE[r.status]}`}>{r.status}</span></td>
                        <td>
                          <div>{r.title}</div>
                          <div className="muted small">{suiteLabel(r.suite)} · {r.caseId}</div>
                        </td>
                        <td className="muted small">{catLabel(r.category)}</td>
                        <td className="num">{r.checks.filter((c) => c.passed).length}/{r.checks.length}</td>
                        <td className="num">{seconds(r.latencyMs)}</td>
                        <td className="num">{r.inputTokens + r.outputTokens ? formatNumber(r.inputTokens + r.outputTokens) : '—'}</td>
                      </tr>
                      {open.has(r.id) && (
                        <tr className="eval-detail-row"><td colSpan={6}><ResultDetails result={r} /></td></tr>
                      )}
                    </Fragment>
                  ))}
                  {!results.length && <tr><td colSpan={6} className="muted">No results{run.status === 'running' ? ' yet' : ' match the filters'}.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
