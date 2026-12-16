import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartTooltip } from './ChartTooltip';
import { AXIS_PROPS, CHART_HEIGHT, GRID_PROPS, VALUE_DOMAIN, colorFor, formatTick, shortLabel } from './theme';
import type { ChartViewProps } from './types';

/** Bars: categories on one baseline. Horizontal for long names or many bars; thin bars, rounded data-end. */
export function BarChartView({ config, data, height }: ChartViewProps) {
  const horizontal = config.orientation === 'horizontal';
  const unit = config.yAxis?.unit;
  const h = height ?? (horizontal ? Math.max(CHART_HEIGHT, data.length * 30 + 40) : CHART_HEIGHT);
  const last = config.series.length - 1;
  const valueAxis = { ...AXIS_PROPS, domain: VALUE_DOMAIN, tickCount: 5, tickFormatter: (v: unknown) => formatTick(v, unit), axisLine: false };
  const categoryAxis = { ...AXIS_PROPS, dataKey: 'x', tickFormatter: (v: unknown) => shortLabel(v, horizontal ? 24 : 14) };

  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 8, right: 16, bottom: 4, left: 4 }} barGap={2} barCategoryGap="25%">
        <CartesianGrid {...GRID_PROPS} vertical={horizontal} horizontal={!horizontal} />
        {horizontal ? (
          <>
            <XAxis type="number" {...valueAxis} />
            <YAxis type="category" {...categoryAxis} width={160} interval={0} />
          </>
        ) : (
          <>
            <XAxis type="category" {...categoryAxis} interval="preserveStartEnd" />
            <YAxis type="number" {...valueAxis} width={64} />
          </>
        )}
        <Tooltip cursor={{ fill: 'rgba(100,112,138,0.08)' }} content={(p) => <ChartTooltip {...p} series={config.series} />} />
        {config.series.map((s, i) => {
          const end = !config.stacked || i === last;
          const radius: [number, number, number, number] = !end ? [0, 0, 0, 0] : horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0];
          return (
            <Bar key={s.key} dataKey={s.key} name={s.label} fill={colorFor(i)} maxBarSize={24} radius={radius}
              stackId={config.stacked ? 'stack' : undefined} isAnimationActive={false} />
          );
        })}
      </BarChart>
    </ResponsiveContainer>
  );
}
