import type { AnalysisResult } from '../api/types';

const STATUS_LABEL: Record<Exclude<AnalysisResult['status'], 'failed'>, { label: string; badge: string }> = {
  answered: { label: 'answered', badge: 'badge-success' },
  partial: { label: 'partly answered', badge: 'badge-warning' },
  insufficient_data: { label: 'insufficient data', badge: 'badge-danger' },
  no_data: { label: 'no data', badge: 'badge-neutral' },
};

const IMPORTANCE_BADGE = { high: 'badge-danger', medium: 'badge-warning', low: 'badge-neutral' } as const;

interface Props {
  analysis: AnalysisResult;
  onAsk?: (question: string) => void;
}

/** AI explanation of a query result. Every figure shown here was computed by the server from the rows. */
export function AnalysisPanel({ analysis, onAsk }: Props) {
  if (analysis.status === 'failed') {
    return (
      <div className="callout callout-danger">
        <strong>The analysis could not be generated.</strong>
        <p>{analysis.error.message}</p>
        <p className="muted small">The query result below is unaffected.</p>
      </div>
    );
  }
  const status = STATUS_LABEL[analysis.status];
  const g = analysis.grounding;

  return (
    <div className="analysis">
      <p className="analysis-headline">
        {analysis.headline} <span className={`badge ${status.badge}`}>{status.label}</span>
      </p>
      <p>{analysis.summary}</p>

      {analysis.keyMetrics.length > 0 && (
        <div className="stat-grid analysis-metrics">
          {analysis.keyMetrics.map((m) => (
            <div key={m.factId} className="card stat-card" title={`From the query result: ${m.source}`}>
              <div className="stat-label">{m.label}</div>
              <div className="stat-value">{m.formatted}</div>
            </div>
          ))}
        </div>
      )}

      {analysis.comparisons.length > 0 && (
        <>
          <h3 className="subheading">Comparisons</h3>
          <ul className="plain-list comparisons">
            {analysis.comparisons.map((c) => (
              <li key={c.id}>
                <span className={`change change-${c.direction}`}>
                  {c.direction === 'up' ? '▲' : c.direction === 'down' ? '▼' : '■'} {c.percentChangeFormatted ?? 'n/a'}
                </span>{' '}
                <strong>{c.label}</strong>: {c.current.formatted} vs {c.baseline.formatted}{' '}
                <span className="muted">({c.differenceFormatted})</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {analysis.findings.length > 0 && (
        <>
          <h3 className="subheading">Findings</h3>
          <ul className="plain-list findings">
            {analysis.findings.map((f, i) => (
              <li key={i}>
                <span className={`badge ${IMPORTANCE_BADGE[f.importance]}`}>{f.importance}</span> <strong>{f.title}</strong>
                <span className="muted small"> · {f.type}</span>
                <br />
                {f.detail}
              </li>
            ))}
          </ul>
        </>
      )}

      {analysis.limitations.length > 0 && (
        <>
          <h3 className="subheading">Limitations</h3>
          <ul className="plain-list">{analysis.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
        </>
      )}

      {analysis.followUpQuestions.length > 0 && (
        <>
          <h3 className="subheading">Next questions</h3>
          <div className="chips">
            {analysis.followUpQuestions.map((q) => (
              <button key={q} type="button" className="chip" onClick={() => onAsk?.(q)}>
                {q}
              </button>
            ))}
          </div>
        </>
      )}

      <p className={`grounding ${g.verified ? 'ok' : 'warn'}`}>
        {g.verified
          ? `✓ Grounded: every figure comes from the query result (${analysis.data.analysedRows} row${analysis.data.analysedRows === 1 ? '' : 's'}${analysis.data.truncated ? ', partial' : ''}), computed by the server.`
          : `⚠ Check this analysis: ${g.warnings.join(' ')}${g.unverifiedNumbers.length ? ` Untraced: ${g.unverifiedNumbers.join(', ')}.` : ''}`}
        {analysis.model && (
          <span className="muted">
            {' '}
            · {analysis.provider} · {analysis.model} · {(analysis.latencyMs / 1000).toFixed(1)} s
          </span>
        )}
      </p>
    </div>
  );
}
