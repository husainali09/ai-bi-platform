import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartTooltip } from './ChartTooltip';
import { AXIS_PROPS, CHART_HEIGHT, GRID_PROPS, VALUE_DOMAIN, INK, colorFor, formatTick } from './theme';
import type { ChartViewProps } from './types';

/** Lines: a metric over time. 2px lines, markers only when there are few points, crosshair tooltip. */
export function LineChartView({ config, data, height = CHART_HEIGHT }: ChartViewProps) {
  const unit = config.yAxis?.unit;
  const dots = data.length <= 24;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: 4 }}>
        <CartesianGrid {...GRID_PROPS} />
        <XAxis dataKey="x" {...AXIS_PROPS} interval="preserveStartEnd" minTickGap={24} />
        <YAxis {...AXIS_PROPS} axisLine={false} width={64} domain={VALUE_DOMAIN} tickCount={5} tickFormatter={(v) => formatTick(v, unit)} />
        <Tooltip cursor={{ stroke: INK.muted, strokeWidth: 1 }} content={(p) => <ChartTooltip {...p} series={config.series} />} />
        {config.series.map((s, i) => (
          <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={colorFor(i)} strokeWidth={2}
            dot={dots ? { r: 3, strokeWidth: 0, fill: colorFor(i) } : false}
            activeDot={{ r: 5, stroke: INK.surface, strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
