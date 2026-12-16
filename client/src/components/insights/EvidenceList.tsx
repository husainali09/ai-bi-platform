import type { EvidenceItem } from '../../api/types';

/** Supporting metrics: each value measured by the server (hover for how it was computed). */
export function EvidenceList({ items, compact = false }: { items: EvidenceItem[]; compact?: boolean }) {
  if (!items.length) return null;
  return (
    <ul className={`evidence-list${compact ? ' compact' : ''}`}>
      {items.map((e) => (
        <li key={e.id} title={`${e.id}: ${e.source}`}>
          <span className="evidence-value">{e.formatted}</span>
          <span className="evidence-label">{e.label}</span>
        </li>
      ))}
    </ul>
  );
}
