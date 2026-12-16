import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartTooltip } from './ChartTooltip';
import { AXIS_PROPS, CHART_HEIGHT, GRID_PROPS, VALUE_DOMAIN, INK, colorFor, formatTick } from './theme';
import type { ChartViewProps } from './types';

/** Areas: a trend or volume over time. 2px outline with a light fill anchored at zero. */
export function AreaChartView({ config, data, height = CHART_HEIGHT }: ChartViewProps) {
  const unit = config.yAxis?.unit;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: 4 }}>
        <CartesianGrid {...GRID_PROPS} />
        <XAxis dataKey="x" {...AXIS_PROPS} interval="preserveStartEnd" minTickGap={24} />
        <YAxis {...AXIS_PROPS} axisLine={false} width={64} domain={VALUE_DOMAIN} tickCount={5} tickFormatter={(v) => formatTick(v, unit)} />
        <Tooltip cursor={{ stroke: INK.muted, strokeWidth: 1 }} content={(p) => <ChartTooltip {...p} series={config.series} />} />
        {config.series.map((s, i) => (
          <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={colorFor(i)} strokeWidth={2}
            fill={colorFor(i)} fillOpacity={config.stacked ? 0.35 : 0.12} stackId={config.stacked ? 'stack' : undefined}
            activeDot={{ r: 5, stroke: INK.surface, strokeWidth: 2 }} isAnimationActive={false} />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}
