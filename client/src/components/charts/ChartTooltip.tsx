import type { ChartSeries } from '../../api/types';
import { formatFull } from './theme';

interface PayloadItem {
  dataKey?: unknown;
  value?: unknown;
  color?: string;
  payload?: { x?: unknown; fill?: string };
}

interface Props {
  active?: boolean;
  payload?: readonly PayloadItem[];
  label?: unknown;
  series: ChartSeries[];
  /** Pie: the share of the total is shown with the value. */
  total?: number;
}

/** Tooltip: the value leads, the series name follows; text in text colours, a swatch carries identity. */
export function ChartTooltip({ active, payload, label, series, total }: Props) {
  if (!active || !payload?.length) return null;
  const title = label ?? payload[0]?.payload?.x;
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">{String(title ?? '')}</div>
      {payload.map((item) => {
        const s = series.find((x) => x.key === item.dataKey) ?? series[0];
        const share = total && typeof item.value === 'number' ? ` · ${((item.value / total) * 100).toFixed(1)}%` : '';
        return (
          <div key={String(item.dataKey)} className="chart-tooltip-row">
            <span className="chart-swatch" style={{ background: item.payload?.fill ?? item.color }} />
            <strong>{formatFull(item.value, s?.unit)}</strong>
            {share}
            {series.length > 1 && <span className="muted"> {s?.label}</span>}
          </div>
        );
      })}
    </div>
  );
}
