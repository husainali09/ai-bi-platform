import type { QueryResult } from '../../api/types';
import { formatCell } from '../QueryResults';

const label = (name: string) => name.replace(/_/g, ' ').replace(/^\w/, (ch) => ch.toUpperCase());

/**
 * Compact table for results a chart would not help with. A single row is shown as label / value
 * pairs (it reads like a set of figures); otherwise the first rows as a normal table.
 */
export function ResultTable({ result, maxRows = 10 }: { result: QueryResult; maxRows?: number }) {
  if (result.rows.length === 1) {
    const row = result.rows[0] ?? [];
    return (
      <div className="table-scroll result-table chart-table">
        <table className="table">
          <tbody>
            {result.columns.map((c, i) => (
              <tr key={c.name}>
                <th scope="row">{label(c.name)}</th>
                <td className={c.category === 'number' ? 'num' : undefined}>{formatCell(row[i], c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="table-scroll result-table chart-table">
      <table className="table">
        <thead>
          <tr>{result.columns.map((c) => <th key={c.name} className={c.category === 'number' ? 'num' : undefined}>{label(c.name)}</th>)}</tr>
        </thead>
        <tbody>
          {result.rows.slice(0, maxRows).map((row, r) => (
            <tr key={r}>
              {result.columns.map((c, i) => <td key={c.name} className={c.category === 'number' ? 'num' : undefined}>{formatCell(row[i], c)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {result.rows.length > maxRows && <p className="muted small">First {maxRows} rows; all rows are under Results.</p>}
    </div>
  );
}
