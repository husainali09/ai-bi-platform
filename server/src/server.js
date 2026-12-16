import env from './config/env.js';
import { isDatabaseConfigured } from './config/database.js';
import { createApp } from './app.js';
import { closePool, pingDatabase } from './db/pool.js';

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(`API listening on http://localhost:${env.port} (${env.nodeEnv})`);
  // Report database reachability at startup, but keep serving (health shows "degraded") if it's down.
  if (!isDatabaseConfigured()) {
    console.warn('[db] DATABASE_URL is not set: data endpoints will return 503');
  } else {
    pingDatabase()
      .then((p) => console.log(`[db] connected (${p.latencyMs}ms)`))
      .catch((err) => console.error(`[db] not reachable: ${err.code ?? ''} ${err.message}`));
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${env.port} is already in use. Set PORT in server/.env to another port.`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

const shutdown = (signal) => {
  console.log(`${signal} received, shutting down`);
  server.close(() => closePool().finally(() => process.exit(0)));
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
