import fs from 'node:fs';
import {
  ensureRuntimeDirs,
  scanCurrentLogPath,
  scanErrorsLogPath,
  serverLogPath,
} from '../config.js';

let activeScanFile: string | null = null;

function nowIso(): string {
  return new Date().toISOString();
}

export function formatMemoryStats(): string {
  const mem = process.memoryUsage();
  const toMb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))}MB`;
  return `rss=${toMb(mem.rss)} heapUsed=${toMb(mem.heapUsed)}/${toMb(mem.heapTotal)} ext=${toMb(mem.external)}`;
}

export function formatErrorDetail(err: unknown): string {
  if (err instanceof Error) {
    return err.stack ? `${err.message}\n${err.stack}` : err.message;
  }
  try {
    return typeof err === 'string' ? err : JSON.stringify(err);
  } catch {
    return String(err);
  }
}

export function getActiveScanFile(): string | null {
  return activeScanFile;
}

/**
 * Synchronously records the file currently being inspected/extracted to disk
 * before any native archive/PDF/image code runs. If a hard native crash kills
 * the process, the next startup reads this breadcrumb and logs the culprit.
 */
export function setCurrentScanFile(filePath: string): void {
  activeScanFile = filePath;
  try {
    ensureRuntimeDirs();
    fs.writeFileSync(
      scanCurrentLogPath,
      `${nowIso()} | ${filePath}\n`,
      { encoding: 'utf8' },
    );
  } catch {
    // Non-fatal: never block scanning if breadcrumb write fails
  }
}

export function clearCurrentScanFile(): void {
  activeScanFile = null;
  try {
    if (fs.existsSync(scanCurrentLogPath)) {
      fs.unlinkSync(scanCurrentLogPath);
    }
  } catch {
    // Non-fatal
  }
}

export function readAndClearStaleScanBreadcrumb(): string | null {
  try {
    if (!fs.existsSync(scanCurrentLogPath)) return null;
    const raw = fs.readFileSync(scanCurrentLogPath, 'utf8').trim();
    fs.unlinkSync(scanCurrentLogPath);
    return raw || null;
  } catch {
    return null;
  }
}

/**
 * Synchronously appends a single scan error entry to data/scan-errors.log.
 */
export function appendScanErrorLog(filePath: string, message: string): void {
  const safeMsg = message.replace(/\r?\n/g, ' | ').trim();
  const line = `[${nowIso()}] [${formatMemoryStats()}] ${filePath} :: ${safeMsg}\n`;
  try {
    ensureRuntimeDirs();
    fs.appendFileSync(scanErrorsLogPath, line, { encoding: 'utf8' });
  } catch {
    // Never throw from diagnostic logging
  }
}

/**
 * Writes a timestamped UTF-8 diagnostic entry to console and data/server.log.
 * When launched via start-seanic-view.ps1 -KeepAlive (SEANIC_STDIO_LOGGED=1),
 * stdout/stderr are already streamed line-by-line to data/server.log, so INFO/WARN
 * avoid duplicate writes while ERROR/FATAL still flush synchronously directly to disk.
 */
export function appendServerLog(
  level: 'INFO' | 'WARN' | 'ERROR' | 'FATAL',
  message: string,
  err?: unknown,
): void {
  const activeHint = activeScanFile ? ` [activeScanFile=${activeScanFile}]` : '';
  const detail = err !== undefined ? `\n${formatErrorDetail(err)}` : '';
  const line = `[${nowIso()}] [${level}] [${formatMemoryStats()}]${activeHint} ${message}${detail}\n`;

  if (level === 'ERROR' || level === 'FATAL') {
    console.error(line.trimEnd());
  } else if (level === 'WARN') {
    console.warn(line.trimEnd());
  } else {
    console.log(line.trimEnd());
  }

  const stdioCaptured = process.env.SEANIC_STDIO_LOGGED === '1';
  if (stdioCaptured && level !== 'ERROR' && level !== 'FATAL') {
    return;
  }

  try {
    ensureRuntimeDirs();
    fs.appendFileSync(serverLogPath, line, { encoding: 'utf8' });
  } catch {
    // Never throw from diagnostic logging
  }
}
