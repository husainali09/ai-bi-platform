import env from '../config/env.js';
import dbConfig, { isDatabaseConfigured } from '../config/database.js';
import { pingDatabase, query } from '../db/pool.js';

const startedAt = new Date();

async function checkDatabase() {
  if (!isDatabaseConfigured()) return { status: 'error', message: 'DATABASE_URL is not set' };
  try {
    const ping = await pingDatabase();
    const [migrations] = await query(
      `SELECT count(*)::int AS applied, max(version) AS latest FROM "${dbConfig.schema}".schema_migrations`,
    ).catch(() => [{ applied: 0, latest: null }]);
    return {
      status: migrations.applied > 0 ? 'ok' : 'error',
      ...(migrations.applied > 0 ? {} : { message: 'Schema not migrated: run "npm run db:setup"' }),
      schema: dbConfig.schema,
      latencyMs: ping.latencyMs,
      serverVersion: ping.version.split(' ').slice(0, 2).join(' '),
      migrationsApplied: migrations.applied,
      latestMigration: migrations.latest,
    };
  } catch (err) {
    return { status: 'error', schema: dbConfig.schema, message: `Cannot reach the database (${err.code ?? err.message})` };
  }
}

/** Builds the health report: process info plus a live database check. */
export async function getHealth() {
  const database = await checkDatabase();
  return {
    status: database.status === 'ok' ? 'ok' : 'degraded',
    service: 'ai-bi-platform-api',
    version: process.env.npm_package_version ?? '0.2.0',
    environment: env.nodeEnv,
    timestamp: new Date().toISOString(),
    startedAt: startedAt.toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    node: process.version,
    database,
  };
}
