import { useState, type ReactNode } from 'react';
import type { Visualization } from '../../api/types';
import { AreaChartView } from './AreaChartView';
import { BarChartView } from './BarChartView';
import { ChartDataTable } from './ChartDataTable';
import { ChartLegend } from './ChartLegend';
import { LineChartView } from './LineChartView';
import { PieChartView } from './PieChartView';
import { colorFor } from './theme';
import type { ChartViewProps } from './types';
import { chartProblems } from './validateChart';

const VIEWS: Record<'bar' | 'line' | 'area' | 'pie', (p: ChartViewProps) => ReactNode> = {
  bar: BarChartView,
  line: LineChartView,
  area: AreaChartView,
  pie: PieChartView,
};

const TYPE_LABEL = { bar: 'Bar chart', line: 'Line chart', area: 'Area chart', pie: 'Pie chart', table: 'Table' } as const;

interface Props {
  visualization: Visualization;
  /** Shown when a table suits the result better than a chart (or the chart cannot be drawn). */
  table?: ReactNode;
}

/**
 * Renders a server-validated visualization: picks the chart component for its type, re-checks the
 * configuration first, and falls back to a table when a chart is not appropriate.
 */
export function ChartView({ visualization: v, table }: Props) {
  const [showTable, setShowTable] = useState(false);
  const problems = v.display === 'chart' ? chartProblems(v) : [];
  const asTable = v.display === 'table' || problems.length > 0;
  const c = v.config;

  const caption = (
    <p className="chart-caption muted small">
      {asTable ? 'Table' : TYPE_LABEL[c.type]} · {v.source === 'ai' ? 'chosen by AI, checked by the server' : 'chosen by rules'}
      {c.reason && <> · {c.reason}</>}
      {v.truncated && <> · first {v.rowsCharted} rows only</>}
    </p>
  );

  if (asTable) {
    return (
      <figure className="chart">
        <figcaption className="chart-title">{c.title && c.title !== 'Result' ? c.title : 'Result'}</figcaption>
        {problems.length > 0 && <p className="muted small">The chart could not be drawn ({problems[0]}); showing the data as a table.</p>}
        {problems.length > 0 && c.xAxis ? <ChartDataTable config={c} data={v.data} /> : table}
        {caption}
      </figure>
    );
  }

  const View = VIEWS[c.type as keyof typeof VIEWS];
  const axes = c.type === 'pie' ? '' : [c.yAxis?.label, c.xAxis?.label].filter(Boolean).join(' by ');
  const axisNote = axes.toLowerCase() === c.title.toLowerCase() ? '' : axes;
  return (
    <figure className="chart">
      <div className="chart-head">
        <figcaption className="chart-title">{c.title}</figcaption>
        <button type="button" className="link-button small" onClick={() => setShowTable((s) => !s)} aria-pressed={showTable}>
          {showTable ? 'Show chart' : 'Show data'}
        </button>
      </div>
      {showTable ? (
        <ChartDataTable config={c} data={v.data} />
      ) : (
        <>
          <View config={c} data={v.data} />
          {c.type !== 'pie' && <ChartLegend items={c.series.map((s, i) => ({ label: s.label, color: colorFor(i) }))} />}
        </>
      )}
      {axisNote && !showTable && <p className="chart-axes muted small">{axisNote}</p>}
      {v.fallbackReason && <p className="muted small">{v.fallbackReason}</p>}
      {caption}
    </figure>
  );
}
