import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { ChartLegend } from './ChartLegend';
import { ChartTooltip } from './ChartTooltip';
import { CHART_HEIGHT, INK, OTHER_COLOR, colorFor } from './theme';
import type { ChartViewProps } from './types';

interface PieLabel { cx?: number | string; cy?: number | string; midAngle?: number; outerRadius?: number | string; value?: unknown }

/** Pie: parts of a whole. At most 8 slices (the server folds the rest into "Other"); a 2px surface gap between slices. */
export function PieChartView({ config, data, height = CHART_HEIGHT }: ChartViewProps) {
  const s = config.series[0];
  if (!s) return null;
  const total = data.reduce((sum, p) => sum + (typeof p[s.key] === 'number' ? (p[s.key] as number) : 0), 0);
  const color = (x: unknown, i: number) => (String(x).startsWith('Other (') ? OTHER_COLOR : colorFor(i));
  const pct = (v: unknown) => (typeof v === 'number' && total ? `${Math.round((v / total) * 100)}%` : '');

  return (
    <>
      <ResponsiveContainer width="100%" height={height}>
        <PieChart margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
          <Tooltip content={(p) => <ChartTooltip {...p} series={config.series} total={total} />} />
          <Pie data={data} dataKey={s.key} nameKey="x" outerRadius="78%" stroke={INK.surface} strokeWidth={2}
            startAngle={90} endAngle={-270} isAnimationActive={false}
            labelLine={false}
            label={(p: PieLabel) => {
              // Share labels just outside each slice, in the text colour (not the slice colour).
              const r = Number(p.outerRadius) + 14;
              const a = (-Number(p.midAngle) * Math.PI) / 180;
              const x = Number(p.cx) + r * Math.cos(a);
              const y = Number(p.cy) + r * Math.sin(a);
              return (
                <text x={x} y={y} fill={INK.text} fontSize={12} textAnchor={x > Number(p.cx) ? 'start' : 'end'} dominantBaseline="central">
                  {pct(p.value)}
                </text>
              );
            }}>
            {data.map((p, i) => <Cell key={String(p.x)} fill={color(p.x, i)} />)}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      <ChartLegend items={data.map((p, i) => ({ label: String(p.x), color: color(p.x, i) }))} />
    </>
  );
}
