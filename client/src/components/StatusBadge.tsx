const TONES: Record<string, string> = {
  ok: 'success', delivered: 'success', completed: 'success',
  shipped: 'info', processing: 'info',
  pending: 'warning', degraded: 'warning',
  cancelled: 'neutral', voided: 'neutral',
  refunded: 'danger', error: 'danger', down: 'danger',
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <span className={`badge badge-${TONES[status] ?? 'neutral'}`}>{label ?? status.replace(/_/g, ' ')}</span>;
}
