import type { Insight } from '../../api/types';
import { ChartView } from '../charts';
import { EvidenceList } from './EvidenceList';
import { CONFIDENCE_BADGE, PRIORITY_BADGE, TYPE_LABEL } from './labels';

/**
 * One insight: the confirmed finding with its supporting metrics, then possible explanations
 * (clearly marked as not confirmed), then recommendations tied to evidence.
 */
export function InsightCard({ insight }: { insight: Insight }) {
  const type = TYPE_LABEL[insight.type];
  return (
    <article className="card insight-card">
      <header className="insight-head">
        <span className={`badge ${type.badge}`}>{type.label}</span>
        <h3>{insight.title}</h3>
        <span className={`badge ${CONFIDENCE_BADGE[insight.confidence]}`} title="From the statistical strength of the signals it is based on">
          {insight.confidence} confidence
        </span>
      </header>

      <div className={`insight-body${insight.visualization ? ' has-chart' : ''}`}>
        <div>
          <section className="insight-section confirmed">
            <h4>✓ Confirmed in the data</h4>
            <p>{insight.finding}</p>
            <EvidenceList items={insight.evidence} />
            {insight.notes.length > 0 && (
              <ul className="plain-list small">{insight.notes.map((n) => <li key={n}>✓ {n}</li>)}</ul>
            )}
          </section>

          {insight.possibleExplanations.length > 0 && (
            <section className="insight-section possible">
              <h4>? Possible explanations — not confirmed</h4>
              <ul className="plain-list">
                {insight.possibleExplanations.map((p) => (
                  <li key={p.explanation}>
                    {p.explanation}
                    <div className="muted small">
                      To verify: {p.howToVerify}{' '}
                      <span className={`badge ${p.testableWithAvailableData ? 'badge-info' : 'badge-neutral'}`}>
                        {p.testableWithAvailableData ? 'checkable with this data' : 'needs data not available here'}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {insight.recommendations.length > 0 && (
            <section className="insight-section recommend">
              <h4>→ Recommendations</h4>
              <ol className="recommendations">
                {insight.recommendations.map((r) => (
                  <li key={r.action}>
                    <span className={`badge ${PRIORITY_BADGE[r.priority]}`}>{r.priority}</span> <strong>{r.action}</strong>
                    <div>{r.rationale}</div>
                    <EvidenceList items={r.evidence} compact />
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
        {insight.visualization && <ChartView visualization={insight.visualization} />}
      </div>
      <p className="muted small">Based on signal{insight.signalIds.length > 1 ? 's' : ''} {insight.signalIds.join(', ')}</p>
    </article>
  );
}
