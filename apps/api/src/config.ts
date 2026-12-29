import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { normalizeFsPath } from './utils/paths.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Works identically from apps/api/src and apps/api/dist
export const repoRoot = path.resolve(__dirname, '../../..');

const rawDataDir = process.env.DATA_DIR
  ? path.resolve(process.cwd(), process.env.DATA_DIR)
  : path.join(repoRoot, 'data');

export const dataDir = normalizeFsPath(rawDataDir);
export const dbPath = path.join(dataDir, 'seanic-view.db');
export const dbUrl = pathToFileURL(dbPath).href;

export const cacheDir = path.join(dataDir, 'cache');
export const coversCacheDir = path.join(cacheDir, 'covers');
export const customCoversCacheDir = path.join(cacheDir, 'custom-covers');
export const pagesCacheDir = path.join(cacheDir, 'pages');
export const tmpCacheDir = path.join(cacheDir, 'tmp');
export const jwtSecretPath = path.join(dataDir, '.jwt-secret');
export const serverLogPath = path.join(dataDir, 'server.log');
export const scanErrorsLogPath = path.join(dataDir, 'scan-errors.log');
export const scanCurrentLogPath = path.join(dataDir, 'scan-current.log');

export const webDistDir = path.join(repoRoot, 'apps', 'web', 'dist');

export const host = process.env.HOST?.trim() || '0.0.0.0';
const parsedPort = Number.parseInt(process.env.PORT ?? '3456', 10);
export const port = Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort < 65536 ? parsedPort : 3456;

const parsedCacheMb = Number.parseInt(process.env.PAGE_CACHE_MAX_MB ?? '2048', 10);
export const pageCacheMaxBytes =
  (Number.isFinite(parsedCacheMb) && parsedCacheMb >= 64 ? parsedCacheMb : 2048) * 1024 * 1024;

export const cookieSecureOverride =
  process.env.COOKIE_SECURE === 'true'
    ? true
    : process.env.COOKIE_SECURE === 'false'
      ? false
      : null;

export function ensureRuntimeDirs(): void {
  for (const dir of [dataDir, cacheDir, coversCacheDir, customCoversCacheDir, pagesCacheDir, tmpCacheDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function clearTmpCacheDir(): void {
  ensureRuntimeDirs();
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(tmpCacheDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const target = path.join(tmpCacheDir, entry.name);
    try {
      fs.rmSync(target, { recursive: true, force: true });
    } catch (err) {
      console.warn(`[cache] Failed to clear orphaned temp item ${entry.name}:`, err);
    }
  }
}

let cachedJwtSecret: string | null = null;

export function getJwtSecret(): string {
  if (cachedJwtSecret) return cachedJwtSecret;

  const envSecret = process.env.JWT_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    cachedJwtSecret = envSecret;
    return cachedJwtSecret;
  }

  ensureRuntimeDirs();

  if (fs.existsSync(jwtSecretPath)) {
    const existing = fs.readFileSync(jwtSecretPath, 'utf8').trim();
    if (existing.length >= 32) {
      cachedJwtSecret = existing;
      return cachedJwtSecret;
    }
  }

  const generated = crypto.randomBytes(48).toString('hex');
  try {
    fs.writeFileSync(jwtSecretPath, generated, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    cachedJwtSecret = generated;
  } catch {
    // Another worker/startup created it concurrently
    const existing = fs.readFileSync(jwtSecretPath, 'utf8').trim();
    cachedJwtSecret = existing.length >= 32 ? existing : generated;
  }

  return cachedJwtSecret;
}
