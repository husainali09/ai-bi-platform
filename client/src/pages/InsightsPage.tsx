import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { AiProviderId, InsightsResponse } from '../api/types';
import { InsightCard } from '../components/insights/InsightCard';
import { SignalList } from '../components/insights/SignalList';
import { ErrorMessage, Loading } from '../components/StateMessage';
import { useApi } from '../hooks/useApi';

const WINDOWS = [
  { months: 1, label: 'Last month' },
  { months: 3, label: 'Last 3 months' },
  { months: 6, label: 'Last 6 months' },
];

/**
 * Business insights (Step 8). The server measures signals in the data with fixed rules (shown
 * without AI); the model turns them into insights and recommendations that cite that evidence.
 */
export function InsightsPage() {
  const providers = useApi((signal) => api.ai.providers({ signal }));
  const [months, setMonths] = useState(3);
  const [asOf, setAsOf] = useState('');
  const [provider, setProvider] = useState<AiProviderId | ''>('');
  const [focus, setFocus] = useState('');
  const [result, setResult] = useState<InsightsResponse | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const signals = useApi((signal) => api.insights.signals({ months, asOf: asOf || undefined }, { signal }), [months, asOf]);

  useEffect(() => {
    if (providers.data && !provider) setProvider(providers.data.defaultProvider);
  }, [providers.data, provider]);
  // A new window makes earlier AI insights stale.
  useEffect(() => setResult(null), [months, asOf]);

  const generate = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      setResult(await api.ai.insights({ months, asOf: asOf || undefined, provider: provider || undefined, focus: focus.trim() || undefined }));
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setPending(false);
    }
  };

  const period = result?.period ?? signals.data?.period;
  const g = result?.grounding;

  return (
    <>
      <header className="page-header">
        <h1>Business insights</h1>
        <p className="muted">
          The server measures trends, unusual changes, product and customer patterns in the data with fixed rules. The AI
          then explains them and recommends actions. Every insight cites the measured evidence, and possible causes are kept
          apart from confirmed findings.
        </p>
      </header>

      <section className="card">
        <form className="insights-form" onSubmit={generate}>
          <label>
            Period{' '}
            <select value={months} onChange={(e) => setMonths(Number(e.target.value))}>
              {WINDOWS.map((w) => <option key={w.months} value={w.months}>{w.label}</option>)}
            </select>
          </label>
          <label>
            Ending{' '}
            <input type="month" value={asOf || period?.asOf || ''} max={period?.dataEnds?.slice(0, 7)} onChange={(e) => setAsOf(e.target.value)} />
          </label>
          <label>
            Model{' '}
            <select value={provider} onChange={(e) => setProvider(e.target.value as AiProviderId)} disabled={!providers.data}>
              {providers.data?.data.map((p) => (
                <option key={p.id} value={p.id} disabled={!p.configured}>{p.label} ({p.model})</option>
              ))}
            </select>
          </label>
          <label className="grow">
            Focus (optional){' '}
            <input type="text" value={focus} maxLength={300} placeholder="e.g. product range, customer retention" onChange={(e) => setFocus(e.target.value)} />
          </label>
          <button type="submit" className="button primary" disabled={pending || !signals.data}>
            {pending ? 'Generating…' : result ? 'Generate again' : 'Generate insights with AI'}
          </button>
        </form>
        {period && (
          <p className="muted small period-note">
            {period.current.label}
            {period.lastYear && <> · compared with {period.lastYear.label} (same months last year)</>}
            {period.previous && <> and {period.previous.label} (the months before)</>}
            {' '}· customer and day-of-week patterns: {period.trailing12.label} · data ends {period.dataEnds}
          </p>
        )}
      </section>

      {pending && <Loading label="The AI is reading the measured signals and writing recommendations…" />}
      {error && !pending && <ErrorMessage error={error} />}

      {result && !pending && (
        <>
          <section className="card">
            <div className="card-header">
              <h2>Overview</h2>
              <span className="muted small">{result.provider} · {result.model} · {(result.latencyMs / 1000).toFixed(1)} s</span>
            </div>
            <p className="insights-overview">{result.overview}</p>
            <p className={`grounding ${g?.verified ? 'ok' : 'warn'}`}>
              {g?.verified
                ? `✓ Evidence-based: every figure is one of ${g.evidenceProvided} values measured by the server; ${g.evidenceCited.length} are cited.`
                : `⚠ Check these insights: ${g?.unverifiedNumbers.length ? `untraced numbers ${g.unverifiedNumbers.join(', ')}. ` : ''}`}
              {g && g.warnings.length > 0 && <span className="muted"> {g.warnings.join(' ')}</span>}
            </p>
          </section>
          {result.insights.map((ins) => <InsightCard key={ins.id} insight={ins} />)}
          {result.dataGaps.length > 0 && (
            <section className="card">
              <h2>Data that would strengthen these recommendations</h2>
              <ul className="plain-list">{result.dataGaps.map((d) => <li key={d}>{d}</li>)}</ul>
            </section>
          )}
        </>
      )}

      <section className="card">
        <div className="card-header">
          <h2>Detected in the data</h2>
          <span className="muted small">Measured by the server with fixed rules · no AI</span>
        </div>
        {signals.loading && <Loading label="Measuring the business signals…" />}
        {signals.error && <ErrorMessage error={signals.error} onRetry={signals.reload} />}
        {signals.data && (
          <>
            <SignalList signals={signals.data.signals} evidence={signals.data.evidence} />
            <h3 className="subheading">Checks run</h3>
            <ul className="plain-list small checks">{signals.data.checks.map((c) => <li key={c}>{c}</li>)}</ul>
          </>
        )}
      </section>
    </>
  );
}
