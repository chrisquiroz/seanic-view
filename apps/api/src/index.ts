import { createApp } from './app.js';
import {
  clearTmpCacheDir,
  dataDir,
  ensureRuntimeDirs,
  getJwtSecret,
  host,
  port,
} from './config.js';
import { closeDatabase } from './db/index.js';
import { initializeDatabase } from './db/init.js';
import { pageCacheService } from './services/pageCacheService.js';

async function main(): Promise<void> {
  ensureRuntimeDirs();
  clearTmpCacheDir();
  getJwtSecret();

  await initializeDatabase();
  await pageCacheService.initialize();

  const app = createApp();
  const server = app.listen(port, host, () => {
    console.log(`[seanic-view] Listening on http://${host}:${port} (data: ${dataDir})`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[seanic-view] Received ${signal}, shutting down...`);
    server.close(async () => {
      try {
        await closeDatabase();
      } catch (err) {
        console.error('[seanic-view] Error closing database:', err);
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[seanic-view] Fatal startup error:', err);
  process.exit(1);
});
