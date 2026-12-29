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
import { shutdownCbrWorker, shutdownPdfWorker } from './scanner/adapters/index.js';
import { configureSharpMemoryLimits, pageCacheService } from './services/pageCacheService.js';
import {
  appendScanErrorLog,
  appendServerLog,
  getActiveScanFile,
  readAndClearStaleScanBreadcrumb,
} from './utils/diagnostics.js';

// Capture async/runtime edge cases clearly in data/server.log instead of silently crashing port 3456
process.on('unhandledRejection', (reason) => {
  const activeFile = getActiveScanFile();
  appendServerLog('ERROR', 'Unhandled promise rejection', reason);
  if (activeFile) {
    appendScanErrorLog(
      activeFile,
      `Unhandled rejection while scanning: ${reason instanceof Error ? reason.message : String(reason)}`
    );
  }
});

process.on('uncaughtException', (err, origin) => {
  const activeFile = getActiveScanFile();
  appendServerLog('ERROR', `Uncaught exception (${origin})`, err);
  if (activeFile) {
    appendScanErrorLog(activeFile, `Uncaught exception (${origin}): ${err.message}`);
  }
});

async function main(): Promise<void> {
  ensureRuntimeDirs();
  clearTmpCacheDir();

  // If a previous run terminated natively mid-scan, log the exact culprit file on recovery
  const staleBreadcrumb = readAndClearStaleScanBreadcrumb();
  if (staleBreadcrumb) {
    appendServerLog(
      'WARN',
      `Previous server process exited unexpectedly while scanning: ${staleBreadcrumb}`
    );
    appendScanErrorLog(
      staleBreadcrumb,
      'Previous server process crashed/terminated before finishing this file'
    );
  }

  configureSharpMemoryLimits();
  getJwtSecret();

  await initializeDatabase();
  await pageCacheService.initialize();

  const app = createApp();
  const server = app.listen(port, host, () => {
    appendServerLog('INFO', `[seanic-view] Listening on http://${host}:${port} (data: ${dataDir})`);
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    appendServerLog('FATAL', `HTTP server error on ${host}:${port} (${err.code ?? 'UNKNOWN'})`, err);
    if (err.code === 'EADDRINUSE' || err.code === 'EACCES') {
      process.exit(1);
    }
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    appendServerLog('INFO', `[seanic-view] Received ${signal}, shutting down...`);
    server.close(async () => {
      try {
        await Promise.allSettled([shutdownCbrWorker(), shutdownPdfWorker()]);
        await closeDatabase();
      } catch (err) {
        appendServerLog('ERROR', '[seanic-view] Error during shutdown', err);
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  appendServerLog('FATAL', '[seanic-view] Fatal startup error', err);
  process.exit(1);
});
