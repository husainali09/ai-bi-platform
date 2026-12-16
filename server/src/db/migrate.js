/**
 * Minimal SQL migration runner.
 *
 *   npm run db:migrate          apply pending migrations
 *   npm run db:migrate status   list applied / pending migrations
 *
 * Migrations are the .sql files in ./migrations, applied in name order, each in
 * its own transaction with search_path set to the project schema only. Applied
 * versions and checksums are tracked in <schema>.schema_migrations; editing an
 * applied file is reported as an error (add a new migration instead).
 */
import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dbConfig from '../config/database.js';
import { closePool, getPool, withTransaction } from './pool.js';

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
const schema = `"${dbConfig.schema}"`;

async function loadMigrations() {
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();
  return Promise.all(
    files.map(async (file) => {
      const sql = await readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
      return { version: file.slice(0, 3), name: file, sql, checksum: createHash('sha256').update(sql).digest('hex') };
    }),
  );
}

async function ensureMigrationsTable() {
  const pool = getPool();
  await pool.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${schema}.schema_migrations (
      version    VARCHAR(10) PRIMARY KEY,
      name       TEXT        NOT NULL,
      checksum   CHAR(64)    NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
  const { rows } = await pool.query(`SELECT version, name, checksum, applied_at FROM ${schema}.schema_migrations ORDER BY version`);
  return new Map(rows.map((r) => [r.version, r]));
}

export async function migrate({ log = console.log } = {}) {
  const migrations = await loadMigrations();
  const applied = await ensureMigrationsTable();

  for (const m of migrations) {
    const done = applied.get(m.version);
    if (done && done.checksum !== m.checksum) {
      throw new Error(`Migration ${m.name} was changed after it was applied. Add a new migration instead.`);
    }
  }

  const pending = migrations.filter((m) => !applied.has(m.version));
  if (pending.length === 0) {
    log(`Schema "${dbConfig.schema}" is up to date (${migrations.length} migrations).`);
    return [];
  }
  for (const m of pending) {
    await withTransaction(async (client) => {
      await client.query(`SET LOCAL search_path TO ${schema}`);
      await client.query(m.sql);
      await client.query(`INSERT INTO ${schema}.schema_migrations (version, name, checksum) VALUES ($1, $2, $3)`, [
        m.version,
        m.name,
        m.checksum,
      ]);
    });
    log(`applied ${m.name}`);
  }
  return pending.map((m) => m.name);
}

export async function migrationStatus() {
  const migrations = await loadMigrations();
  const applied = await ensureMigrationsTable();
  return migrations.map((m) => ({
    name: m.name,
    applied: applied.has(m.version),
    appliedAt: applied.get(m.version)?.applied_at ?? null,
    modified: applied.has(m.version) && applied.get(m.version).checksum !== m.checksum,
  }));
}

// CLI
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === 'status') {
      for (const s of await migrationStatus()) {
        console.log(`${s.applied ? '[x]' : '[ ]'} ${s.name}${s.modified ? '  (MODIFIED since applied!)' : ''}`);
      }
    } else {
      await migrate();
    }
  } catch (err) {
    console.error(`Migration failed: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
