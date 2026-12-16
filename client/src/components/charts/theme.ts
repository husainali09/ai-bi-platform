import type { MetricUnit } from '../../api/types';

/**
 * Shared chart styling. Categorical colours are assigned in this fixed order, never cycled
 * (validated for colour-vision deficiency against the white surface). Text never uses a series
 * colour: labels, ticks and legends stay in the app's text tokens.
 */
export const PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'] as const;
export const OTHER_COLOR = '#a3acbd';

export const INK = { text: '#1c2433', muted: '#64708a', grid: '#e3e8f0', surface: '#ffffff' } as const;

export const CHART_HEIGHT = 280;

export const AXIS_PROPS = {
  stroke: INK.grid,
  tick: { fill: INK.muted, fontSize: 12 },
  tickLine: false,
} as const;

export const GRID_PROPS = { stroke: INK.grid, strokeDasharray: undefined, vertical: false } as const;

export const colorFor = (index: number): string => PALETTE[index % PALETTE.length] ?? PALETTE[0];

const compactNumber = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const integer = new Intl.NumberFormat('en-US');
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** Short tick labels: $12.6K, 1.2K, 12%. */
export function formatTick(value: unknown, unit: MetricUnit | undefined): string {
  if (typeof value !== 'number') return String(value ?? '');
  if (unit === 'percent') return `${decimal.format(value)}%`;
  const s = compactNumber.format(value);
  return unit === 'usd' ? (value < 0 ? `-$${s.slice(1)}` : `$${s}`) : s;
}

/** Full values for tooltips and the table view: $12,643.37, 1,204, 12.5%. */
export function formatFull(value: unknown, unit: MetricUnit | undefined): string {
  if (value === null || value === undefined) return '—';
  if (typeof value !== 'number') return String(value);
  if (unit === 'usd') return usd.format(value);
  if (unit === 'percent') return `${decimal.format(value)}%`;
  if (unit === 'count') return integer.format(Math.round(value));
  return decimal.format(value);
}

/** Long category names are cut on the axis (the tooltip shows the full name). */
export const shortLabel = (value: unknown, max = 22) => {
  const s = String(value ?? '');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/** Round an axis maximum up to a value that splits into 4 round ticks (e.g. 36,874 -> 40,000). */
export function niceMax(max: number): number {
  if (!Number.isFinite(max) || max <= 0) return 0;
  const p = 10 ** Math.floor(Math.log10(max));
  const step = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find((m) => m * p >= max) ?? 10;
  return step * p;
}

/** Value-axis domain: from zero (or the lowest negative value) to a nice maximum. */
export const VALUE_DOMAIN: [number | ((min: number) => number), (max: number) => number] = [
  (min: number) => (min < 0 ? -niceMax(-min) : 0),
  (max: number) => niceMax(max),
];
