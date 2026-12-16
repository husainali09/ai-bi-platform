import { useState } from 'react';
import type { BusinessSignal, EvidenceItem } from '../../api/types';
import { ChartView } from '../charts';
import { EvidenceList } from './EvidenceList';
import { STRENGTH_BADGE, TYPE_LABEL } from './labels';

/** The signals measured in the data (no AI), each expandable to its evidence and chart. */
export function SignalList({ signals, evidence }: { signals: BusinessSignal[]; evidence: EvidenceItem[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const byId = new Map(evidence.map((e) => [e.id, e]));
  return (
    <ul className="signal-list">
      {signals.map((s) => {
        const expanded = open === s.id;
        const type = TYPE_LABEL[s.category];
        return (
          <li key={s.id} className={expanded ? 'open' : undefined}>
            <button type="button" className="signal-row" onClick={() => setOpen(expanded ? null : s.id)} aria-expanded={expanded}>
              <span className="muted small signal-id">{s.id}</span>
              <span className={`badge ${type.badge}`}>{type.label}</span>
              <span className="signal-title">{s.title}</span>
              <span className={`badge ${STRENGTH_BADGE[s.strength]}`}>{s.strength}</span>
              <span className="muted" aria-hidden>{expanded ? '▾' : '▸'}</span>
            </button>
            {expanded && (
              <div className={`signal-detail${s.visualization ? ' has-chart' : ''}`}>
                <div>
                  <EvidenceList items={s.evidenceIds.map((id) => byId.get(id)).filter((e): e is EvidenceItem => Boolean(e))} />
                  {s.notes.length > 0 && <ul className="plain-list small">{s.notes.map((n) => <li key={n}>✓ {n}</li>)}</ul>}
                </div>
                {s.visualization && <ChartView visualization={s.visualization} />}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
