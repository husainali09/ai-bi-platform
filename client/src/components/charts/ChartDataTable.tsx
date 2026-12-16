import type { ChartConfig, ChartPoint } from '../../api/types';
import { formatFull } from './theme';

/** The chart's points as a table: the accessible alternative to the picture. */
export function ChartDataTable({ config, data }: { config: ChartConfig; data: ChartPoint[] }) {
  return (
    <div className="table-scroll result-table chart-table">
      <table className="table">
        <thead>
          <tr>
            <th>{config.xAxis?.label || config.xAxis?.column}</th>
            {config.series.map((s) => <th key={s.key} className="num">{s.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {data.map((p) => (
            <tr key={String(p.x)}>
              <td>{String(p.x)}</td>
              {config.series.map((s) => <td key={s.key} className="num">{formatFull(p[s.key], s.unit)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
