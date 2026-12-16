import type { InsightType, SignalStrength } from '../../api/types';

export const TYPE_LABEL: Record<InsightType, { label: string; badge: string }> = {
  trend: { label: 'Trend', badge: 'badge-info' },
  anomaly: { label: 'Unusual change', badge: 'badge-warning' },
  product: { label: 'Products', badge: 'badge-info' },
  customer: { label: 'Customers', badge: 'badge-info' },
  pattern: { label: 'Pattern', badge: 'badge-neutral' },
  opportunity: { label: 'Opportunity', badge: 'badge-success' },
  risk: { label: 'Risk', badge: 'badge-danger' },
};

export const STRENGTH_BADGE: Record<SignalStrength, string> = { strong: 'badge-success', moderate: 'badge-warning', weak: 'badge-neutral' };
export const CONFIDENCE_BADGE = { high: 'badge-success', medium: 'badge-warning', low: 'badge-neutral' } as const;
export const PRIORITY_BADGE = { high: 'badge-danger', medium: 'badge-warning', low: 'badge-neutral' } as const;
