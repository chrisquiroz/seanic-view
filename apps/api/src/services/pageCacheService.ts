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
    format,
  };
}

export async function generateAndSaveCover(
  issueId: string,
  filePath: string,
  page: IssuePageMeta,
  knownFormat?: DetectedFormat
): Promise<{ coverFileName: string; width: number | null; height: number | null; format: DetectedFormat }> {
  ensureRuntimeDirs();
  const coverFileName = `${issueId}.webp`;
  const targetPath = path.join(coversCacheDir, coverFileName);
  const tmpPath = `${targetPath}.${crypto.randomUUID()}.tmp`;

  const rendered = await renderExtractedToWebp(filePath, page, COVER_WIDTH, COVER_QUALITY, false, knownFormat);
  try {
    await fs.writeFile(tmpPath, rendered.buffer);
    await fs.rename(tmpPath, targetPath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => undefined);
    throw err;
  }

  return {
    coverFileName,
    width: rendered.width,
    height: rendered.height,
    format: rendered.format,
  };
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
        this.touch(cacheKey, cachedEntry);
        return { cacheKey, buffer, hit: true };
      } catch {
        // File was removed externally; purge index and re-render
        this.entries.delete(cacheKey);
        this.totalBytes = Math.max(0, this.totalBytes - cachedEntry.size);
      }
    }

    let pending = this.inFlight.get(cacheKey);
    if (!pending) {
      pending = (async () => {
        const rendered = await renderExtractedToWebp(
          params.filePath,
          params.page,
          params.width,
          params.quality,
          trim
        );
        const tmpPath = `${diskPath}.${crypto.randomUUID()}.tmp`;
        try {
          await fs.writeFile(tmpPath, rendered.buffer);
          await fs.rename(tmpPath, diskPath);
          this.recordWrite(cacheKey, rendered.buffer.byteLength);
        } catch (err) {
          await fs.unlink(tmpPath).catch(() => undefined);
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
