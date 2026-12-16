import type { EvalResult } from '../../api/types';

type Preview = { columns?: string[]; rows?: unknown[][]; rowCount?: number; status?: string; error?: string | null } | null;
type Turn = { message: string; action: string; standaloneQuestion?: string; reply: string; sql?: string | null; expected?: Preview; actual?: Preview };

const cell = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(v));

function PreviewTable({ title, data }: { title: string; data: Preview }) {
  if (!data) return null;
  if (!data.columns) return <p className="muted small">{title}: {data.status} {data.error ?? ''}</p>;
  return (
    <div className="eval-preview">
      <div className="muted small">{title} · {data.rowCount} row(s)</div>
      <div className="table-scroll">
        <table className="table compact">
          <thead><tr>{data.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{(data.rows ?? []).map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{cell(v)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

/** Everything recorded for one case: the checks, and what was asked, expected and produced. */
export function ResultDetails({ result }: { result: EvalResult }) {
  const d = result.details;
  const turns = Array.isArray(d.turns) ? (d.turns as Turn[]) : null;
  const failed = Array.isArray(d.failedAttempts) ? (d.failedAttempts as { stage: string; errors: string[] }[]) : [];
  return (
    <div className="eval-details">
      {result.error && <p className="callout callout-danger small">{result.error}</p>}
      <ul className="eval-checks">
        {result.checks.map((c, i) => (
          <li key={i} className={c.passed ? 'ok' : 'bad'}>
            <span aria-hidden>{c.passed ? '✓' : '✗'}</span> <strong>{c.name}</strong>
            <span className="muted small"> · {c.dimension} · {c.detail}</span>
          </li>
        ))}
      </ul>
      {str(d.outcome) && <p className="small">Expected <strong>{String(d.expectedStatus)}</strong>, got <strong>{String(d.outcome)}</strong>{typeof d.sqlAttempts === 'number' && d.sqlAttempts > 1 ? ` after ${d.sqlAttempts} SQL attempts` : ''}.</p>}
      {failed.length > 0 && <p className="small muted">Failed attempts: {failed.map((f) => `${f.stage} - ${f.errors[0]}`).join('; ')}</p>}
      {str(d.reply) && <blockquote className="eval-reply">{String(d.reply)}</blockquote>}
      {(str(d.sql) || str(d.reference)) && (
        <div className="eval-sql-grid">
          {str(d.sql) && <div><div className="muted small">Generated SQL</div><pre className="sql">{String(d.sql)}</pre></div>}
          {str(d.reference) && <div><div className="muted small">Reference SQL</div><pre className="sql">{String(d.reference)}</pre></div>}
        </div>
      )}
      {(d.expected || d.actual) ? (
        <div className="eval-sql-grid">
          <PreviewTable title="Expected" data={d.expected as Preview} />
          <PreviewTable title="Actual" data={d.actual as Preview} />
        </div>
      ) : null}
      {turns && (
        <ol className="eval-turns">
          {turns.map((t, i) => (
            <li key={i}>
              <p><strong>{t.message}</strong> <span className="tag">{t.action}</span></p>
              {t.standaloneQuestion && t.standaloneQuestion !== t.message && <p className="muted small">Understood as: {t.standaloneQuestion}</p>}
              <p className="small">{t.reply}</p>
              {t.expected && <div className="eval-sql-grid"><PreviewTable title="Expected" data={t.expected} /><PreviewTable title="Actual" data={t.actual ?? null} /></div>}
            </li>
          ))}
        </ol>
      )}
      {Array.isArray(d.warnings) && d.warnings.length > 0 && (
        <ul className="plain-list small warning-list">{(d.warnings as string[]).map((w) => <li key={w}>{w}</li>)}</ul>
      )}
      {Array.isArray(d.errors) && d.errors.length > 0 && <p className="muted small">Validator: {(d.errors as string[]).join('; ')}</p>}
      {str(d.databaseError) && <p className="muted small">Database: {String(d.databaseError)}</p>}
    </div>
  );
}
