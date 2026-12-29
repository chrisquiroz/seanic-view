import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp, { type OutputInfo, type Sharp } from 'sharp';
import type { IssuePageMeta } from '@seanic-view/shared';
import { coversCacheDir, ensureRuntimeDirs, pageCacheMaxBytes, pagesCacheDir } from '../config.js';
import { detectContainerFormat, extractPageFromFile } from '../scanner/adapters/index.js';
import type { DetectedFormat, ExtractedPage } from '../scanner/adapters/types.js';

export function configureSharpMemoryLimits(): void {
  sharp.cache({ memory: 32, files: 10, items: 50 });
}

configureSharpMemoryLimits();

export const COVER_WIDTH = 420;
export const COVER_QUALITY = 80;

export const DEFAULT_PAGE_WIDTH = 1600;
export const MIN_PAGE_WIDTH = 200;
export const MAX_PAGE_WIDTH = 3200;

export const DEFAULT_PAGE_QUALITY = 82;
export const MIN_PAGE_QUALITY = 40;
export const MAX_PAGE_QUALITY = 95;

interface CacheEntry {
  size: number;
  atimeMs: number;
}

export function clampPageWidth(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(num)) return DEFAULT_PAGE_WIDTH;
  return Math.max(MIN_PAGE_WIDTH, Math.min(MAX_PAGE_WIDTH, Math.round(num)));
}

export function clampPageQuality(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(num)) return DEFAULT_PAGE_QUALITY;
  return Math.max(MIN_PAGE_QUALITY, Math.min(MAX_PAGE_QUALITY, Math.round(num)));
}

export const TRIM_THRESHOLD = 20;

const MAX_INPUT_PIXELS = 268402689 * 2;
const RENAME_RETRY_DELAYS_MS = [25, 60, 120, 250];
const RETRYABLE_WIN_RENAME_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);

function isValidWebpBuffer(buf: Buffer): boolean {
  return (
    buf.byteLength >= 12 &&
    buf[0] === 0x52 && // R
    buf[1] === 0x49 && // I
    buf[2] === 0x46 && // F
    buf[3] === 0x46 && // F
    buf[8] === 0x57 && // W
    buf[9] === 0x45 && // E
    buf[10] === 0x42 && // B
    buf[11] === 0x50 // P
  );
}

async function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Writes a buffer to a unique temp file in the target directory and atomically
 * renames it into place, retrying transient Windows EBUSY/EPERM/EACCES locks
 * (e.g., antivirus scans or concurrent readers) so cache files are never truncated.
 */
async function writeFileAtomically(targetPath: string, buffer: Buffer): Promise<void> {
  const tmpPath = `${targetPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(tmpPath, buffer);
    let lastErr: unknown = null;
    for (let attempt = 0; attempt <= RENAME_RETRY_DELAYS_MS.length; attempt += 1) {
      try {
        await fs.rename(tmpPath, targetPath);
        return;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | null)?.code;
        lastErr = err;
        if (code && RETRYABLE_WIN_RENAME_CODES.has(code) && attempt < RENAME_RETRY_DELAYS_MS.length) {
          await delayMs(RENAME_RETRY_DELAYS_MS[attempt]!);
          continue;
        }
        break;
      }
    }

    // If a concurrent writer already placed a valid target file, discard our temp cleanly
    try {
      const existingStat = await fs.stat(targetPath);
      if (existingStat.isFile() && existingStat.size >= 12) {
        await fs.unlink(tmpPath).catch(() => undefined);
        return;
      }
    } catch {
      // Target does not exist
    }

    throw lastErr;
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => undefined);
    throw err;
  }
}

/**
 * Fault-isolated per-issue async queue (Safeguard 1).
 * Serializes cold archive-open extractions per `issueId` so concurrent requests for
 * different pages of the same `.cbr`/`.cbz`/`.pdf` never spawn competing extractions,
 * while guaranteeing a single failed page never stalls subsequent requests or leaks map entries.
 */
const issueExtractionQueues = new Map<string, Promise<void>>();

async function runSerializedForIssue<T>(issueId: string, fn: () => Promise<T>): Promise<T> {
  const prev = issueExtractionQueues.get(issueId) ?? Promise.resolve();
  let releaseCurrent!: () => void;
  const currentDone = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const tail = prev.catch(() => undefined).then(() => currentDone);
  issueExtractionQueues.set(issueId, tail);

  try {
    await prev.catch(() => undefined);
    return await fn();
  } finally {
    releaseCurrent();
    if (issueExtractionQueues.get(issueId) === tail) {
      issueExtractionQueues.delete(issueId);
    }
  }
}

export function createOrientedSharp(extracted: ExtractedPage): Sharp {
  return extracted.isEncodedImage
    ? sharp(extracted.buffer, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'none' }).rotate()
    : sharp(extracted.buffer, {
        raw: {
          width: extracted.rawWidth!,
          height: extracted.rawHeight!,
          channels: extracted.rawChannels ?? 4,
        },
        limitInputPixels: MAX_INPUT_PIXELS,
        failOn: 'none',
      });
}

export function buildPageCacheKey(
  issueId: string,
  fileMtimeMs: number,
  pageIndex: number,
  width: number,
  quality: number,
  trim = false
): string {
  return `${issueId}_${Math.trunc(fileMtimeMs)}_p${pageIndex}_w${width}_q${quality}_t${trim ? 1 : 0}.webp`;
}

export async function encodeExtractedToWebp(
  extracted: ExtractedPage,
  width: number,
  quality: number,
  trim = false
): Promise<{ buffer: Buffer; width: number | null; height: number | null }> {
  const encode = async (applyTrim: boolean) => {
    let pipeline = createOrientedSharp(extracted);
    if (applyTrim) {
      pipeline = pipeline.trim({ threshold: TRIM_THRESHOLD });
    }
    return pipeline
      .resize({ width, withoutEnlargement: true })
      .webp({ quality, effort: 4 })
      .toBuffer({ resolveWithObject: true });
  };

  let result: { data: Buffer; info: OutputInfo };
  if (trim) {
    try {
      const trimmed = await encode(true);
      // Guard against solid/near-uniform pages collapsing to a 1-2px sliver
      if (trimmed.info.width <= 4 || trimmed.info.height <= 4) {
        result = await encode(false);
      } else {
        result = trimmed;
      }
    } catch {
      result = await encode(false);
    }
  } else {
    result = await encode(false);
  }

  return {
    buffer: result.data,
    width: result.info.width > 0 ? result.info.width : null,
    height: result.info.height > 0 ? result.info.height : null,
  };
}

export async function renderExtractedToWebp(
  filePath: string,
  page: IssuePageMeta,
  width: number,
  quality: number,
  trim = false,
  knownFormat?: DetectedFormat
): Promise<{ buffer: Buffer; width: number | null; height: number | null; format: DetectedFormat }> {
  const format = knownFormat ?? (await detectContainerFormat(filePath));
  const extracted = await extractPageFromFile(filePath, page, { targetWidth: width }, format);
  const encoded = await encodeExtractedToWebp(extracted, width, quality, trim);
  return {
    ...encoded,
    format,
  };
}

async function writeCoverAtomically(
  issueId: string,
  rendered: { buffer: Buffer; width: number | null; height: number | null; format: DetectedFormat }
): Promise<{ coverFileName: string; width: number | null; height: number | null; format: DetectedFormat }> {
  ensureRuntimeDirs();
  const coverFileName = `${issueId}.webp`;
  const targetPath = path.join(coversCacheDir, coverFileName);
  await writeFileAtomically(targetPath, rendered.buffer);

  return {
    coverFileName,
    width: rendered.width,
    height: rendered.height,
    format: rendered.format,
  };
}

export async function saveExtractedCover(
  issueId: string,
  extracted: ExtractedPage,
  format: DetectedFormat
): Promise<{ coverFileName: string; width: number | null; height: number | null; format: DetectedFormat }> {
  const encoded = await encodeExtractedToWebp(extracted, COVER_WIDTH, COVER_QUALITY, false);
  return writeCoverAtomically(issueId, { ...encoded, format });
}

export async function generateAndSaveCover(
  issueId: string,
  filePath: string,
  page: IssuePageMeta,
  knownFormat?: DetectedFormat
): Promise<{ coverFileName: string; width: number | null; height: number | null; format: DetectedFormat }> {
  const rendered = await runSerializedForIssue(issueId, () =>
    renderExtractedToWebp(filePath, page, COVER_WIDTH, COVER_QUALITY, false, knownFormat)
  );
  return writeCoverAtomically(issueId, rendered);
}

class PageCacheService {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<Buffer>>();
  private totalBytes = 0;
  private initialized = false;
  private evicting = false;

  public async initialize(): Promise<void> {
    if (this.initialized) return;
    ensureRuntimeDirs();

    let files: string[];
    try {
      files = await fs.readdir(pagesCacheDir);
    } catch {
      this.initialized = true;
      return;
    }

    const loaded: Array<{ name: string; size: number; atimeMs: number }> = [];
    for (const name of files) {
      const full = path.join(pagesCacheDir, name);
      if (name.endsWith('.tmp')) {
        await fs.unlink(full).catch(() => undefined);
        continue;
      }
      if (!name.endsWith('.webp')) continue;
      try {
        const stat = await fs.stat(full);
        if (!stat.isFile()) continue;
        if (stat.size < 12) {
          await fs.unlink(full).catch(() => undefined);
          continue;
        }
        loaded.push({ name, size: stat.size, atimeMs: stat.atimeMs || stat.mtimeMs });
      } catch {
        // Ignore files removed concurrently
      }
    }

    // Insert oldest first so Map iteration order matches LRU (oldest -> newest)
    loaded.sort((a, b) => a.atimeMs - b.atimeMs);
    for (const item of loaded) {
      this.entries.set(item.name, { size: item.size, atimeMs: item.atimeMs });
      this.totalBytes += item.size;
    }

    this.initialized = true;
    this.scheduleEviction();
  }

  private touch(key: string, entry: CacheEntry): void {
    const now = Date.now();
    const shouldUpdateDiskAtime = now - entry.atimeMs > 5 * 60 * 1000;
    entry.atimeMs = now;
    this.entries.delete(key);
    this.entries.set(key, entry);

    if (shouldUpdateDiskAtime) {
      const filePath = path.join(pagesCacheDir, key);
      const sec = now / 1000;
      void fs.utimes(filePath, sec, sec).catch(() => undefined);
    }
  }

  private recordWrite(key: string, size: number): void {
    const existing = this.entries.get(key);
    if (existing) {
      this.totalBytes -= existing.size;
      this.entries.delete(key);
    }
    this.entries.set(key, { size, atimeMs: Date.now() });
    this.totalBytes += size;
    this.scheduleEviction();
  }

  private scheduleEviction(): void {
    if (this.evicting || this.totalBytes <= pageCacheMaxBytes) return;
    this.evicting = true;
    void this.evictOverflow().finally(() => {
      this.evicting = false;
      if (this.totalBytes > pageCacheMaxBytes) {
        this.scheduleEviction();
      }
    });
  }

  private async evictOverflow(): Promise<void> {
    // Evict down to 90% of cap to avoid thrashing on every single write
    const targetBytes = Math.floor(pageCacheMaxBytes * 0.9);
    const toDelete: string[] = [];

    for (const [key, entry] of this.entries.entries()) {
      if (this.totalBytes <= targetBytes) break;
      this.entries.delete(key);
      this.totalBytes -= entry.size;
      toDelete.push(key);
    }

    for (const key of toDelete) {
      await fs.unlink(path.join(pagesCacheDir, key)).catch(() => undefined);
    }
  }

  public async evictIssues(issueIds: string[]): Promise<void> {
    if (issueIds.length === 0) return;
    const prefixes = issueIds.map((id) => `${id}_`);
    const toDelete: string[] = [];

    for (const [key, entry] of this.entries.entries()) {
      if (prefixes.some((p) => key.startsWith(p))) {
        this.entries.delete(key);
        this.totalBytes -= entry.size;
        toDelete.push(key);
      }
    }

    await Promise.allSettled(toDelete.map((key) => fs.unlink(path.join(pagesCacheDir, key))));
  }

  public async getOrRenderPage(params: {
    issueId: string;
    filePath: string;
    fileMtimeMs: number;
    page: IssuePageMeta;
    width: number;
    quality: number;
    trim?: boolean;
  }): Promise<{ cacheKey: string; buffer: Buffer; hit: boolean }> {
    if (!this.initialized) {
      await this.initialize();
    }

    const trim = Boolean(params.trim);
    const cacheKey = buildPageCacheKey(
      params.issueId,
      params.fileMtimeMs,
      params.page.index,
      params.width,
      params.quality,
      trim
    );
    const diskPath = path.join(pagesCacheDir, cacheKey);

    const cachedEntry = this.entries.get(cacheKey);
    if (cachedEntry) {
      try {
        const buffer = await fs.readFile(diskPath);
        if (isValidWebpBuffer(buffer)) {
          this.touch(cacheKey, cachedEntry);
          return { cacheKey, buffer, hit: true };
        }
        // Corrupted/truncated file on disk; remove and fall through to re-render
        await fs.unlink(diskPath).catch(() => undefined);
      } catch {
        // File was removed externally; purge index and re-render
      }
      this.entries.delete(cacheKey);
      this.totalBytes = Math.max(0, this.totalBytes - cachedEntry.size);
    }

    // Single-flight deduplication for identical page/variant requests
    let pending = this.inFlight.get(cacheKey);
    if (!pending) {
      pending = (async () => {
        const rendered = await runSerializedForIssue(params.issueId, () =>
          renderExtractedToWebp(
            params.filePath,
            params.page,
            params.width,
            params.quality,
            trim
          )
        );
        try {
          await writeFileAtomically(diskPath, rendered.buffer);
          this.recordWrite(cacheKey, rendered.buffer.byteLength);
        } catch (err) {
          console.warn(`[page-cache] Failed to persist ${cacheKey}:`, err);
        }
        return rendered.buffer;
      })().finally(() => {
        this.inFlight.delete(cacheKey);
      });

      this.inFlight.set(cacheKey, pending);
    }

    const buffer = await pending;
    return { cacheKey, buffer, hit: false };
  }
}

export const pageCacheService = new PageCacheService();
