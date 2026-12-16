import type { QueryExecution, QueryResult, ResultColumn, SqlIssue } from '../api/types';
import { formatDateTime, formatNumber } from '../utils/format';

/** Renders one cell by its column category. */
export function formatCell(value: unknown, column: ResultColumn): string {
  if (value === null || value === undefined) return '—';
  if (column.category === 'number' && typeof value === 'number') return formatNumber(value);
  if (column.category === 'datetime' && typeof value === 'string') {
    return column.type === 'date' ? value : formatDateTime(value);
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function SqlIssueList({ issues }: { issues: SqlIssue[] }) {
  return (
    <ul className="plain-list error-list">
      {issues.map((e, i) => (
        <li key={i}>
          <code className="tag">{e.code}</code> {e.message}
          {e.position ? <span className="muted"> (at character {e.position})</span> : null}
        </li>
      ))}
    </ul>
  );
}

interface Props {
  execution: QueryExecution;
  /** Loads another page of the same query. */
  onPage?: (page: number) => void;
  paging?: boolean;
}

/** Result of running a query: the data with column metadata and paging, or why it did not run. */
export function QueryResults({ execution, onPage, paging = false }: Props) {
  if (execution.status === 'skipped') {
    return <p className="muted">Not run: {execution.reason}.</p>;
  }
  if (execution.status === 'rejected') {
    return (
      <div className="callout callout-danger">
        <strong>Blocked by SQL validation. The query was not run.</strong>
        <SqlIssueList issues={execution.errors} />
      </div>
    );
  }
  if (execution.status === 'failed') {
    const d = execution.error.details;
    return (
      <div className="callout callout-danger">
        <strong>{execution.error.code === 'QUERY_TIMEOUT' ? 'The query timed out' : 'The query failed'}</strong>
        <p>{execution.error.message}</p>
        {d?.hint && <p className="muted small">Hint: {d.hint}</p>}
      </div>
    );
  }
  return <ResultTable result={execution} onPage={onPage} paging={paging} />;
}

function ResultTable({ result, onPage, paging }: { result: QueryResult; onPage?: (page: number) => void; paging: boolean }) {
  const { page } = result;
  const first = page.offset + 1;
  const last = page.offset + result.rowCount;
  return (
    <>
      <p className="muted small">
        {result.rowCount === 0 ? 'No rows' : `Rows ${formatNumber(first)}–${formatNumber(last)}`}
        {page.hasMore ? ' (more available)' : ''} · {result.executionTimeMs} ms · read-only as{' '}
        <code>{result.sql.role}</code> · timeout {result.sql.timeoutMs / 1000} s
      </p>
      {result.rowCount > 0 && (
        <div className="table-scroll result-table">
          <table className="table">
            <thead>
              <tr>
                {result.columns.map((c, i) => (
                  <th key={i} className={c.category === 'number' ? 'num' : undefined} title={c.type}>
                    {c.name}
                    <span className="col-type">{c.type}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row, r) => (
                <tr key={r}>
                  {result.columns.map((c, i) => (
                    <td key={i} className={c.category === 'number' ? 'num' : undefined}>
                      {formatCell(row[i], c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {page.truncated && (
        <p className="note">Results stop at the first {formatNumber(page.maxRows)} rows. Narrow the question to see the rest.</p>
      )}
      {onPage && (page.number > 1 || page.hasMore) && (
        <div className="pager">
          <button type="button" className="button" disabled={paging || page.number <= 1} onClick={() => onPage(page.number - 1)}>
            ← Previous
          </button>
          <span className="muted small">Page {page.number}</span>
          <button type="button" className="button" disabled={paging || !page.hasMore} onClick={() => onPage(page.number + 1)}>
            Next →
          </button>
        </div>
      )}
    </>
  );
}
