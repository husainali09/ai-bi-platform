/** A labelled score meter (0-100%). The colour band carries no meaning on its own: the number is always shown. */
export function ScoreBar({ label, score, detail }: { label: string; score: number | null; detail?: string }) {
  const value = score ?? 0;
  const band = score === null ? 'none' : value >= 90 ? 'good' : value >= 70 ? 'warn' : 'bad';
  return (
    <div className="score-row">
      <div className="score-label">
        <span>{label}</span>
        {detail && <span className="muted small">{detail}</span>}
      </div>
      <div className="score-track" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score ?? undefined} aria-label={label}>
        <div className={`score-fill score-${band}`} style={{ width: `${value}%` }} />
      </div>
      <span className="score-value">{score === null ? '—' : `${score}%`}</span>
    </div>
  );
}
