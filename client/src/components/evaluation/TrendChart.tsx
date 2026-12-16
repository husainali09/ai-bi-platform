import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { EvalRun } from '../../api/types';
import { AXIS_PROPS, GRID_PROPS, INK, PALETTE } from '../charts/theme';
import { formatDateTime } from '../../utils/format';

/** Overall score of the completed runs that included AI suites, oldest first. */
export function TrendChart({ runs }: { runs: EvalRun[] }) {
  const data = runs
    .filter((r) => r.status === 'completed' && r.summary?.score !== null && r.model)
    .slice()
    .reverse()
    .map((r, i) => ({ x: `#${i + 1}`, when: formatDateTime(r.startedAt), model: r.model, score: r.summary?.score ?? null, reliability: r.summary?.reliability ?? null }));
  if (data.length < 2) return <p className="muted small">The trend appears after two completed runs with AI suites.</p>;
  return (
    <div style={{ width: '100%', height: 200 }}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid {...GRID_PROPS} />
          <XAxis dataKey="x" {...AXIS_PROPS} />
          <YAxis domain={[0, 100]} {...AXIS_PROPS} width={40} tickFormatter={(v: number) => `${v}%`} />
          <Tooltip
            content={({ active, payload }) => {
              const p = active ? payload?.[0]?.payload : null;
              if (!p) return null;
              return (
                <div className="chart-tooltip">
                  <div className="chart-tooltip-title">{p.when}</div>
                  <div className="muted small">{p.model}</div>
                  <div>Score: <strong>{p.score}%</strong></div>
                  <div>Reliability: {p.reliability}%</div>
                </div>
              );
            }}
          />
          <Line type="linear" dataKey="score" name="Overall score" stroke={PALETTE[0]} strokeWidth={2}
            dot={{ r: 4, fill: PALETTE[0], stroke: INK.surface, strokeWidth: 2 }} activeDot={{ r: 6 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
