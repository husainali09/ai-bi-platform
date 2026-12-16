import { api } from '../api/client';
import { useApi } from '../hooks/useApi';
import { formatDateTime, formatUptime } from '../utils/format';
import { StatusBadge } from './StatusBadge';
import { ErrorMessage, Loading } from './StateMessage';

/** Live backend + database health, fetched through the Vite proxy from GET /api/health. */
export function HealthPanel() {
  const { data, error, loading, reload } = useApi((signal) => api.health({ signal }));
  const db = data?.database;

  return (
    <section className="card">
      <div className="card-header">
        <h2>System health</h2>
        <div className="card-actions">
          {data && !error && <StatusBadge status={data.status} />}
          {error && <StatusBadge status="down" label="unreachable" />}
          <button type="button" className="button" onClick={reload} disabled={loading}>
            {loading ? 'Checking…' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && <ErrorMessage error={error} onRetry={reload} />}
      {!data && !error && <Loading label="Checking API health…" />}
      {data && db && !error && (
        <>
          <h3 className="subheading">API</h3>
          <dl className="kv-grid">
            <div><dt>Service</dt><dd>{data.service} v{data.version}</dd></div>
            <div><dt>Environment</dt><dd>{data.environment}</dd></div>
            <div><dt>Uptime</dt><dd>{formatUptime(data.uptimeSeconds)}</dd></div>
            <div><dt>Node.js</dt><dd>{data.node}</dd></div>
            <div><dt>Checked at</dt><dd>{formatDateTime(data.timestamp)}</dd></div>
          </dl>
          <h3 className="subheading">
            Database <StatusBadge status={db.status} label={db.status === 'ok' ? 'connected' : 'error'} />
          </h3>
          {db.status === 'ok' ? (
            <dl className="kv-grid">
              <div><dt>Server</dt><dd>{db.serverVersion}</dd></div>
              <div><dt>Schema</dt><dd className="mono">{db.schema}</dd></div>
              <div><dt>Migrations</dt><dd>{db.migrationsApplied} applied (latest {db.latestMigration})</dd></div>
              <div><dt>Latency</dt><dd>{db.latencyMs} ms</dd></div>
            </dl>
          ) : (
            <div className="state-message state-error" role="alert">{db.message}</div>
          )}
        </>
      )}
    </section>
  );
}
