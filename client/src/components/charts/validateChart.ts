import type { Visualization } from '../../api/types';

const TYPES = new Set(['bar', 'line', 'area', 'pie']);

/**
 * Client-side check before rendering: the server already validated the configuration against the
 * query result, this guards the renderer against anything malformed (old servers, bad payloads).
 * Returns the problems; an empty list means the chart can be drawn.
 */
export function chartProblems(v: Visualization): string[] {
  const problems: string[] = [];
  const c = v.config;
  if (!c || !TYPES.has(c.type)) return [`Unsupported chart type "${c?.type}"`];
  if (!c.xAxis) problems.push('The chart has no x axis');
  if (!c.series?.length) problems.push('The chart has no series');
  if (c.series.length > 4) problems.push('Too many series (max 4)');
  if (c.type === 'pie' && c.series.length !== 1) problems.push('A pie chart shows exactly one series');
  if (!Array.isArray(v.data) || v.data.length < (c.type === 'pie' ? 1 : 2)) problems.push('Not enough points to chart');
  const units = new Set(c.series.map((s) => s.unit));
  if (units.size > 1) problems.push('Series use different units');
  for (const s of c.series) {
    if (!v.data.some((p) => typeof p[s.key] === 'number')) problems.push(`Series "${s.label}" has no numeric values`);
  }
  const pieKey = c.series[0]?.key;
  if (c.type === 'pie' && pieKey && v.data.some((p) => typeof p[pieKey] === 'number' && (p[pieKey] as number) < 0)) {
    problems.push('A pie chart cannot show negative values');
  }
  return problems;
}
