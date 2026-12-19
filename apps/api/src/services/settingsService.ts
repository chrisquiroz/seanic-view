import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { MetadataSettingsResponse, MetronAuthScheme } from '@seanic-view/shared';
import { getJwtSecret } from '../config.js';
import { db } from '../db/index.js';
import { appSettings } from '../db/schema.js';

export const METRON_DAILY_LIMIT = 4800;

const KEY_METRON_TOKEN = 'metron_api_token';
const KEY_METRON_SCHEME = 'metron_auth_scheme';
const KEY_COMICVINE_KEY = 'comicvine_api_key';
const KEY_METRON_QUOTA_DATE = 'metron_quota_date';
const KEY_METRON_QUOTA_USED = 'metron_quota_used';
const KEY_METRON_SUSTAINED_REM = 'metron_sustained_remaining';
const KEY_METRON_SUSTAINED_RESET = 'metron_sustained_reset_at';
const KEY_PUBLIC_BASE_URL = 'public_base_url';

const ENC_PREFIX = 'enc:v1:';
let cachedKey: Buffer | null = null;
let cachedKeySource: string | null = null;

function getEncryptionKey(): Buffer {
  const secret = getJwtSecret();
  if (cachedKey && cachedKeySource === secret) return cachedKey;
  cachedKey = crypto.scryptSync(secret, 'seanic-view-settings-v1', 32);
  cachedKeySource = secret;
  return cachedKey;
}

export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptSecret(stored: string | null | undefined): string | null {
  if (!stored) return null;
  if (!stored.startsWith(ENC_PREFIX)) return stored;
  const parts = stored.slice(ENC_PREFIX.length).split(':');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0]!, 'base64url');
    const tag = Buffer.from(parts[1]!, 'base64url');
    const ciphertext = Buffer.from(parts[2]!, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function getUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

async function getRawSetting(key: string): Promise<{ value: string; updatedAt: number } | null> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, key)).limit(1);
  return row ? { value: row.value, updatedAt: row.updatedAt } : null;
}

async function setRawSetting(key: string, value: string): Promise<void> {
  const now = Date.now();
  await db
    .insert(appSettings)
    .values({ key, value, updatedAt: now })
    .onConflictDoUpdate({
      target: [appSettings.key],
      set: { value, updatedAt: now },
    });
}

async function deleteRawSetting(key: string): Promise<void> {
  await db.delete(appSettings).where(eq(appSettings.key, key));
}

export interface MetadataCredentials {
  metronApiToken: string | null;
  metronAuthScheme: MetronAuthScheme;
  comicVineApiKey: string | null;
}

export async function getMetadataCredentials(): Promise<MetadataCredentials> {
  const [tokenRow, schemeRow, cvRow] = await Promise.all([
    getRawSetting(KEY_METRON_TOKEN),
    getRawSetting(KEY_METRON_SCHEME),
    getRawSetting(KEY_COMICVINE_KEY),
  ]);

  const rawToken = decryptSecret(tokenRow?.value);
  const rawCv = decryptSecret(cvRow?.value);
  const scheme: MetronAuthScheme = schemeRow?.value === 'Bearer' ? 'Bearer' : 'Token';

  return {
    metronApiToken: rawToken && rawToken.trim().length > 0 ? rawToken.trim() : null,
    metronAuthScheme: scheme,
    comicVineApiKey: rawCv && rawCv.trim().length > 0 ? rawCv.trim() : null,
  };
}

export async function getMetronQuotaState(): Promise<{
  dailyUsed: number;
  dailyLimit: number;
  sustainedRemaining: number | null;
  sustainedResetAt: number | null;
}> {
  const today = getUtcDateKey();
  const [dateRow, usedRow, remRow, resetRow] = await Promise.all([
    getRawSetting(KEY_METRON_QUOTA_DATE),
    getRawSetting(KEY_METRON_QUOTA_USED),
    getRawSetting(KEY_METRON_SUSTAINED_REM),
    getRawSetting(KEY_METRON_SUSTAINED_RESET),
  ]);

  const dailyUsed =
    dateRow?.value === today ? Math.max(0, Number.parseInt(usedRow?.value ?? '0', 10) || 0) : 0;

  let sustainedRemaining: number | null = null;
  let sustainedResetAt: number | null = null;
  const parsedReset = resetRow ? Number.parseInt(resetRow.value, 10) : Number.NaN;
  const parsedRem = remRow ? Number.parseInt(remRow.value, 10) : Number.NaN;

  if (Number.isFinite(parsedRem) && parsedRem >= 0) {
    if (Number.isFinite(parsedReset) && parsedReset > Date.now()) {
      sustainedRemaining = parsedRem;
      sustainedResetAt = parsedReset;
    } else if (!Number.isFinite(parsedReset) && remRow && Date.now() - remRow.updatedAt < 6 * 3600_000) {
      sustainedRemaining = parsedRem;
    }
  }

  return {
    dailyUsed,
    dailyLimit: METRON_DAILY_LIMIT,
    sustainedRemaining,
    sustainedResetAt,
  };
}

export async function recordMetronRequest(rateHeaders?: {
  sustainedRemaining: number | null;
  sustainedResetAt: number | null;
}): Promise<void> {
  const today = getUtcDateKey();
  const [dateRow, usedRow] = await Promise.all([
    getRawSetting(KEY_METRON_QUOTA_DATE),
    getRawSetting(KEY_METRON_QUOTA_USED),
  ]);

  const prev = dateRow?.value === today ? Math.max(0, Number.parseInt(usedRow?.value ?? '0', 10) || 0) : 0;
  const ops: Array<Promise<void>> = [
    setRawSetting(KEY_METRON_QUOTA_DATE, today),
    setRawSetting(KEY_METRON_QUOTA_USED, String(prev + 1)),
  ];

  if (rateHeaders && rateHeaders.sustainedRemaining !== null) {
    ops.push(setRawSetting(KEY_METRON_SUSTAINED_REM, String(Math.max(0, rateHeaders.sustainedRemaining))));
    if (rateHeaders.sustainedResetAt !== null) {
      ops.push(setRawSetting(KEY_METRON_SUSTAINED_RESET, String(Math.trunc(rateHeaders.sustainedResetAt))));
    }
  }

  await Promise.all(ops);
}

export async function setMetronAuthScheme(scheme: MetronAuthScheme): Promise<void> {
  await setRawSetting(KEY_METRON_SCHEME, scheme);
}

export async function getMetadataSettingsSummary(): Promise<MetadataSettingsResponse> {
  const [tokenRow, schemeRow, cvRow, quota] = await Promise.all([
    getRawSetting(KEY_METRON_TOKEN),
    getRawSetting(KEY_METRON_SCHEME),
    getRawSetting(KEY_COMICVINE_KEY),
    getMetronQuotaState(),
  ]);

  const hasMetronApiToken = Boolean(decryptSecret(tokenRow?.value));
  const hasComicVineApiKey = Boolean(decryptSecret(cvRow?.value));
  const metronAuthScheme: MetronAuthScheme = schemeRow?.value === 'Bearer' ? 'Bearer' : 'Token';

  const timestamps = [tokenRow?.updatedAt, schemeRow?.updatedAt, cvRow?.updatedAt].filter(
    (t): t is number => typeof t === 'number'
  );

  return {
    hasMetronApiToken,
    metronAuthScheme,
    hasComicVineApiKey,
    metronDailyUsed: quota.dailyUsed,
    metronDailyLimit: quota.dailyLimit,
    metronSustainedRemaining: quota.sustainedRemaining,
    metronSustainedResetAt: quota.sustainedResetAt,
    updatedAt: timestamps.length > 0 ? Math.max(...timestamps) : null,
  };
}

export async function updateMetadataSettings(patch: {
  metronApiToken?: string;
  metronAuthScheme?: MetronAuthScheme;
  clearMetron?: boolean;
  comicVineApiKey?: string;
  clearComicVine?: boolean;
}): Promise<MetadataSettingsResponse> {
  if (patch.clearMetron) {
    await Promise.all([
      deleteRawSetting(KEY_METRON_TOKEN),
      deleteRawSetting(KEY_METRON_SUSTAINED_REM),
      deleteRawSetting(KEY_METRON_SUSTAINED_RESET),
    ]);
  } else if (patch.metronApiToken !== undefined && patch.metronApiToken.trim().length > 0) {
    await setRawSetting(KEY_METRON_TOKEN, encryptSecret(patch.metronApiToken.trim()));
  }

  if (patch.metronAuthScheme) {
    await setRawSetting(KEY_METRON_SCHEME, patch.metronAuthScheme);
  }

  if (patch.clearComicVine) {
    await deleteRawSetting(KEY_COMICVINE_KEY);
  } else if (patch.comicVineApiKey !== undefined && patch.comicVineApiKey.trim().length > 0) {
    await setRawSetting(KEY_COMICVINE_KEY, encryptSecret(patch.comicVineApiKey.trim()));
  }

  return getMetadataSettingsSummary();
}

/**
 * Validates and strictly normalizes a public base URL to `parsed.origin`
 * (allowing only `http:` or `https:`, stripping trailing slashes, paths, and queries).
 */
export function normalizePublicBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Public Base URL must be a valid URL (e.g. https://my-pc.tail1234.ts.net)');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Public Base URL must start with http:// or https://');
  }
  if (!parsed.hostname) {
    throw new Error('Public Base URL must include a valid hostname');
  }
  return parsed.origin;
}

export async function getPublicBaseUrlSetting(): Promise<{
  publicBaseUrl: string | null;
  updatedAt: number | null;
}> {
  const row = await getRawSetting(KEY_PUBLIC_BASE_URL);
  if (!row || !row.value.trim()) {
    return { publicBaseUrl: null, updatedAt: row?.updatedAt ?? null };
  }
  try {
    return { publicBaseUrl: normalizePublicBaseUrl(row.value), updatedAt: row.updatedAt };
  } catch {
    return { publicBaseUrl: null, updatedAt: row.updatedAt };
  }
}

export async function setPublicBaseUrlSetting(
  rawUrl: string | null
): Promise<{ publicBaseUrl: string | null; updatedAt: number | null }> {
  if (rawUrl === null || rawUrl.trim().length === 0) {
    await deleteRawSetting(KEY_PUBLIC_BASE_URL);
    return { publicBaseUrl: null, updatedAt: null };
  }
  const normalized = normalizePublicBaseUrl(rawUrl);
  await setRawSetting(KEY_PUBLIC_BASE_URL, normalized);
  return { publicBaseUrl: normalized, updatedAt: Date.now() };
}
