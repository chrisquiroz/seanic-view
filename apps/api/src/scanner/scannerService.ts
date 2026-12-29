import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import { and, eq, isNull } from 'drizzle-orm';
import sharp from 'sharp';
import type { FileExtension, ScanErrorEntry, ScanStatus } from '@seanic-view/shared';
import { coversCacheDir } from '../config.js';
import { db } from '../db/index.js';
import { compareIssues, parsePagesJson, parseTagsJson } from '../db/mappers.js';
import {
  issues,
  issueSkippedPages,
  libraryRoots,
  pageHashes,
  pagePanels,
  readingListItems,
  series,
  type LibraryRootRow,
} from '../db/schema.js';
import { deleteCustomCoverFile } from '../services/customCoverService.js';
import { SUPPORTED_EXTENSIONS } from '../services/fsBrowserService.js';
import {
  COVER_WIDTH,
  configureSharpMemoryLimits,
  generateAndSaveCover,
  pageCacheService,
  saveExtractedCover,
} from '../services/pageCacheService.js';
import {
  appendScanErrorLog,
  clearCurrentScanFile,
  formatMemoryStats,
  setCurrentScanFile,
} from '../utils/diagnostics.js';
import { HttpError } from '../utils/http.js';
import { compareNatural, normalizeFsPath, pathKey } from '../utils/paths.js';
import {
  detectContainerFormat,
  inspectComicFileWithOptionalCover,
} from './adapters/index.js';
import { parseIssueMetadata } from './metadataParser.js';
import { buildHybridSeriesPlans } from './pathRules.js';

const MAX_RECENT_ERRORS = 50;

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

interface DiscoveredFile {
  filePath: string;
  fileKey: string;
  folderPath: string;
  folderKey: string;
  fileName: string;
  fileExtension: FileExtension;
  fileSize: number;
  fileMtimeMs: number;
}

interface StartScanOptions {
  libraryRootId?: string;
  forceRescan?: boolean;
}

function createInitialStatus(): ScanStatus {
  return {
    status: 'idle',
    libraryRootId: null,
    totalFiles: 0,
    scannedFiles: 0,
    addedCount: 0,
    updatedCount: 0,
    skippedCount: 0,
    removedCount: 0,
    errorCount: 0,
    currentFile: null,
    startedAt: null,
    finishedAt: null,
    recentErrors: [],
  };
}

async function isNonEmptyFile(targetPath: string): Promise<boolean> {
  try {
    const st = await fs.stat(targetPath);
    return st.isFile() && st.size > 0;
  } catch {
    return false;
  }
}

async function walkSupportedFiles(
  rootPath: string,
  recordError: (file: string, message: string) => void
): Promise<DiscoveredFile[]> {
  const discovered: DiscoveredFile[] = [];
  const queue: string[] = [normalizeFsPath(rootPath)];
  const visitedDirs = new Set<string>([pathKey(rootPath)]);
  let entriesProcessed = 0;

  while (queue.length > 0) {
    const currentDir = queue.shift()!;
    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch (err) {
      recordError(currentDir, `Unable to read folder: ${(err as Error).message}`);
      await yieldToEventLoop();
      continue;
    }

    entries.sort((a, b) => compareNatural(a.name, b.name));

    for (const entry of entries) {
      entriesProcessed += 1;
      if (entriesProcessed % 50 === 0) {
        await yieldToEventLoop();
      }

      const name = entry.name;
      if (name.startsWith('.')) continue;
      const lower = name.toLowerCase();
      if (lower === '__macosx') continue;

      const fullPath = normalizeFsPath(path.join(currentDir, name));

      let isDir = entry.isDirectory();
      let isFile = entry.isFile();
      if (entry.isSymbolicLink()) {
        try {
          const st = await fs.stat(fullPath);
          isDir = st.isDirectory();
          isFile = st.isFile();
        } catch {
          continue;
        }
      }

      if (isDir) {
        const dirKey = pathKey(fullPath);
        if (!visitedDirs.has(dirKey)) {
          visitedDirs.add(dirKey);
          queue.push(fullPath);
        }
        continue;
      }

      if (!isFile) continue;

      const ext = path.extname(lower);
      if (!SUPPORTED_EXTENSIONS.has(ext)) continue;

      try {
        const stat = await fs.stat(fullPath);
        discovered.push({
          filePath: fullPath,
          fileKey: pathKey(fullPath),
          folderPath: currentDir,
          folderKey: pathKey(currentDir),
          fileName: name,
          fileExtension: ext.slice(1) as FileExtension,
          fileSize: stat.size,
          fileMtimeMs: Math.trunc(stat.mtimeMs),
        });
      } catch (err) {
        recordError(fullPath, `Unable to stat file: ${(err as Error).message}`);
      }
    }
  }

  return discovered;
}

class ScannerService {
  private readonly emitter = new EventEmitter();
  private status: ScanStatus = createInitialStatus();
  private running = false;

  constructor() {
    this.emitter.setMaxListeners(50);
  }

  public getStatus(): ScanStatus {
    return {
      ...this.status,
      recentErrors: [...this.status.recentErrors],
    };
  }

  public subscribe(listener: (snapshot: ScanStatus) => void): () => void {
    this.emitter.on('status', listener);
    return () => {
      this.emitter.off('status', listener);
    };
  }

  private emitStatus(): void {
    this.emitter.emit('status', this.getStatus());
  }

  private recordError(file: string, message: string): void {
    this.status.errorCount += 1;
    const entry: ScanErrorEntry = { file, message };
    this.status.recentErrors.push(entry);
    if (this.status.recentErrors.length > MAX_RECENT_ERRORS) {
      this.status.recentErrors.shift();
    }
    appendScanErrorLog(file, message);
    console.warn(`[scanner] Error (${file}): ${message}`);
  }

  public async startScan(options: StartScanOptions = {}): Promise<ScanStatus> {
    if (this.running) {
      throw new HttpError(409, 'A library scan is already in progress', this.getStatus());
    }

    let roots: LibraryRootRow[];
    if (options.libraryRootId) {
      const [root] = await db
        .select()
        .from(libraryRoots)
        .where(eq(libraryRoots.id, options.libraryRootId))
        .limit(1);
      if (!root) {
        throw new HttpError(404, 'Library root not found');
      }
      roots = [root];
    } else {
      roots = await db.select().from(libraryRoots);
    }

    this.running = true;
    this.status = {
      status: 'scanning',
      libraryRootId: options.libraryRootId ?? null,
      totalFiles: 0,
      scannedFiles: 0,
      addedCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      removedCount: 0,
      errorCount: 0,
      currentFile: null,
      startedAt: Date.now(),
      finishedAt: null,
      recentErrors: [],
    };
    this.emitStatus();

    void this.executeScan(roots, Boolean(options.forceRescan)).finally(() => {
      this.running = false;
      this.emitStatus();
    });

    return this.getStatus();
  }

  private async executeScan(roots: LibraryRootRow[], forceRescan: boolean): Promise<void> {
    const prevConcurrency = sharp.concurrency();
    // Disable libvips operation cache and keep resizing single-threaded during bulk scans
    // so native memory stays flat across thousands of comics and magazines on Windows.
    sharp.cache(false);
    sharp.concurrency(1);
    console.log(`[scanner] Starting library scan (${roots.length} root(s), ${formatMemoryStats()})`);

    try {
      // Phase A: discover accessible roots & supported files so totalFiles is accurate
      const discoveredByRoot: Array<{ root: LibraryRootRow; files: DiscoveredFile[] }> = [];

      for (const root of roots) {
        const normalizedRoot = normalizeFsPath(root.path);
        let rootAccessible = false;
        try {
          const st = await fs.stat(normalizedRoot);
          rootAccessible = st.isDirectory();
        } catch {
          rootAccessible = false;
        }

        if (!rootAccessible) {
          // Unmounted-drive guard: do not purge existing DB records when a root is offline
          this.recordError(
            normalizedRoot,
            `Library root "${root.name}" is unavailable or unmounted; skipping cleanup to protect library data.`
          );
          this.emitStatus();
          continue;
        }

        const files = await walkSupportedFiles(normalizedRoot, (file, msg) => this.recordError(file, msg));
        discoveredByRoot.push({ root: { ...root, path: normalizedRoot }, files });
        this.status.totalFiles += files.length;
        this.emitStatus();
      }

      // Phase B: process sequentially (concurrency 1) with event-loop yields between issues
      for (const { root, files } of discoveredByRoot) {
        await this.scanRoot(root, files, forceRescan);
      }

      this.status.currentFile = null;
      this.status.finishedAt = Date.now();
      this.status.status = 'completed';
      console.log(
        `[scanner] Scan completed: total=${this.status.totalFiles} added=${this.status.addedCount} updated=${this.status.updatedCount} skipped=${this.status.skippedCount} removed=${this.status.removedCount} errors=${this.status.errorCount} (${formatMemoryStats()})`
      );
    } catch (err) {
      this.recordError('scanner', (err as Error).message || 'Unexpected scan failure');
      this.status.currentFile = null;
      this.status.finishedAt = Date.now();
      this.status.status = 'error';
    } finally {
      clearCurrentScanFile();
      sharp.concurrency(prevConcurrency);
      configureSharpMemoryLimits();
    }
  }

  private async scanRoot(root: LibraryRootRow, files: DiscoveredFile[], forceRescan: boolean): Promise<void> {
    const foldersWithFiles = [...new Set(files.map((f) => f.folderPath))];
    const plans = buildHybridSeriesPlans(root.path, root.name, foldersWithFiles);

    const existingSeriesRows = await db
      .select()
      .from(series)
      .where(eq(series.libraryRootId, root.id));
    const existingSeriesByKey = new Map(existingSeriesRows.map((row) => [pathKey(row.folderPath), row]));

    const seriesIdByFolderKey = new Map<string, string>();
    const now = Date.now();

    // Upsert planned series (handling Windows case-insensitive folder keys cleanly)
    for (const [folderKey, plan] of plans.entries()) {
      const existing = existingSeriesByKey.get(folderKey);
      if (existing) {
        seriesIdByFolderKey.set(folderKey, existing.id);
        if (existing.metadataLocked) {
          // Preserve manually locked title/sortTitle/franchiseGroup/mediaType; only sync path casing
          if (existing.folderPath !== plan.folderPath) {
            await db
              .update(series)
              .set({ folderPath: plan.folderPath, updatedAt: now })
              .where(eq(series.id, existing.id));
          }
        } else {
          const needsUpdate =
            existing.title !== plan.title ||
            existing.sortTitle !== plan.sortTitle ||
            (existing.franchiseGroup ?? null) !== plan.franchiseGroup ||
            existing.mediaType !== root.mediaType ||
            existing.folderPath !== plan.folderPath;
          if (needsUpdate) {
            await db
              .update(series)
              .set({
                title: plan.title,
                sortTitle: plan.sortTitle,
                franchiseGroup: plan.franchiseGroup,
                mediaType: root.mediaType,
                folderPath: plan.folderPath,
                updatedAt: now,
              })
              .where(eq(series.id, existing.id));
          }
        }
      } else {
        const newSeriesId = crypto.randomUUID();
        await db.insert(series).values({
          id: newSeriesId,
          libraryRootId: root.id,
          mediaType: root.mediaType,
          title: plan.title,
          sortTitle: plan.sortTitle,
          franchiseGroup: plan.franchiseGroup,
          folderPath: plan.folderPath,
          coverIssueId: null,
          issueCount: 0,
          summary: null,
          publisher: null,
          startYear: null,
          externalSource: null,
          externalId: null,
          metadataUpdatedAt: null,
          createdAt: now,
          updatedAt: now,
        });
        seriesIdByFolderKey.set(folderKey, newSeriesId);
      }
    }

    const existingIssueRows = await db
      .select()
      .from(issues)
      .where(eq(issues.libraryRootId, root.id));
    const existingIssueByKey = new Map(existingIssueRows.map((row) => [pathKey(row.filePath), row]));
    const seenFileKeys = new Set<string>();

    for (const file of files) {
      seenFileKeys.add(file.fileKey);
      this.status.currentFile = file.fileName;
      let shouldEmitAfter = true;

      try {
        const targetSeriesId = seriesIdByFolderKey.get(file.folderKey);
        if (!targetSeriesId) {
          this.recordError(file.filePath, 'Could not resolve parent series for file');
          continue;
        }

        const existing = existingIssueByKey.get(file.fileKey);
        let existingCoverValid = false;
        if (existing && !forceRescan) {
          const sameStat =
            existing.fileSize === file.fileSize &&
            existing.fileMtimeMs === file.fileMtimeMs &&
            existing.seriesId === targetSeriesId;
          existingCoverValid =
            existing.coverPath !== null &&
            (await isNonEmptyFile(path.join(coversCacheDir, existing.coverPath)));
          const coverPresent = existing.pageCount === 0 || existingCoverValid;

          if (sameStat && coverPresent) {
            // Keep stored casing synced if renamed only in letter case on Windows
            if (existing.filePath !== file.filePath || existing.fileName !== file.fileName) {
              await db
                .update(issues)
                .set({ filePath: file.filePath, fileName: file.fileName, updatedAt: Date.now() })
                .where(eq(issues.id, existing.id));
            }
            this.status.skippedCount += 1;
            shouldEmitAfter = (this.status.scannedFiles + 1) % 25 === 0;
            continue;
          }

          // Fast cover-only backfill for unchanged issues whose cover is null, missing, or 0 bytes.
          // Preserves dimensionsProbed, cached page_panels, and cached reader pages.
          if (sameStat && !coverPresent && existing.pageCount > 0) {
            const storedPages = parsePagesJson(existing.pagesJson);
            const firstPage = storedPages[0];
            if (firstPage) {
              this.emitStatus();
              setCurrentScanFile(file.filePath);
              console.log(
                `[scanner] Cover backfill (${this.status.scannedFiles + 1}/${this.status.totalFiles}): ${file.filePath}`
              );
              let detectedFormat = file.fileExtension;
              try {
                detectedFormat = await detectContainerFormat(file.filePath);
                const renderedCover = await generateAndSaveCover(
                  existing.id,
                  file.filePath,
                  firstPage,
                  detectedFormat
                );
                await db
                  .update(issues)
                  .set({
                    filePath: file.filePath,
                    fileName: file.fileName,
                    coverPath: renderedCover.coverFileName,
                    coverWidth: renderedCover.width,
                    coverHeight: renderedCover.height,
                    updatedAt: Date.now(),
                  })
                  .where(eq(issues.id, existing.id));
                this.status.updatedCount += 1;
              } catch (coverErr) {
                this.recordError(
                  file.filePath,
                  `Cover extraction warning [${detectedFormat}]: ${(coverErr as Error).message}`
                );
                if (existing.coverPath !== null) {
                  await db
                    .update(issues)
                    .set({
                      coverPath: null,
                      coverWidth: null,
                      coverHeight: null,
                      updatedAt: Date.now(),
                    })
                    .where(eq(issues.id, existing.id));
                }
              }
              continue;
            }
          }
        }

        // Log and persist the exact file path BEFORE opening any archive/PDF
        this.emitStatus();
        setCurrentScanFile(file.filePath);
        console.log(
          `[scanner] Scanning (${this.status.scannedFiles + 1}/${this.status.totalFiles}): ${file.filePath}`
        );

        const inspected = await inspectComicFileWithOptionalCover(file.filePath, COVER_WIDTH);
        if (inspected.pages.length === 0) {
          this.recordError(file.filePath, 'Archive or PDF contains no readable pages');
          continue;
        }

        const meta = parseIssueMetadata(file.fileName, inspected.comicInfoXml);
        const issueId = existing ? existing.id : crypto.randomUUID();
        const coverIdx =
          meta.coverPageIndex !== null && meta.coverPageIndex < inspected.pages.length
            ? meta.coverPageIndex
            : 0;
        const coverPage = inspected.pages[coverIdx] ?? inspected.pages[0]!;

        let coverPath: string | null = existingCoverValid ? existing?.coverPath ?? null : null;
        let coverWidth: number | null = existingCoverValid ? existing?.coverWidth ?? null : null;
        let coverHeight: number | null = existingCoverValid ? existing?.coverHeight ?? null : null;

        try {
          if (coverIdx === 0 && inspected.coverPage) {
            // Single-pass PDF cover already rendered during inspect — avoid reopening the PDF
            const renderedCover = await saveExtractedCover(
              issueId,
              inspected.coverPage,
              inspected.format
            );
            coverPath = renderedCover.coverFileName;
            coverWidth = renderedCover.width;
            coverHeight = renderedCover.height;
          } else if (coverIdx === 0 && inspected.coverError) {
            throw new Error(inspected.coverError);
          } else {
            const renderedCover = await generateAndSaveCover(
              issueId,
              file.filePath,
              coverPage,
              inspected.format
            );
            coverPath = renderedCover.coverFileName;
            coverWidth = renderedCover.width;
            coverHeight = renderedCover.height;
          }
        } catch (coverErr) {
          this.recordError(
            file.filePath,
            `Cover extraction warning [${inspected.format}]: ${(coverErr as Error).message}`
          );
        }

        const allDimsKnown =
          inspected.pages.length > 0 && inspected.pages.every((p) => Boolean(p.width && p.height));

        const ts = Date.now();
        const payload = {
          seriesId: targetSeriesId,
          libraryRootId: root.id,
          filePath: file.filePath,
          fileName: file.fileName,
          fileExtension: file.fileExtension,
          fileSize: file.fileSize,
          fileMtimeMs: file.fileMtimeMs,
          title: meta.title,
          issueNumberText: meta.issueNumberText,
          issueNumberSort: meta.issueNumberSort,
          volume: meta.volume,
          year: meta.year,
          pageCount: inspected.pages.length,
          pagesJson: JSON.stringify(inspected.pages),
          dimensionsProbed: allDimsKnown,
          coverPath,
          coverWidth,
          coverHeight,
          summary: meta.summary,
          writer: meta.writer,
          penciller: meta.penciller,
          publisher: meta.publisher,
          tags: JSON.stringify(meta.tags),
          characters: JSON.stringify(meta.characters),
          teams: JSON.stringify(meta.teams),
          storyArcs: JSON.stringify(meta.storyArcs),
          releaseDate: meta.releaseDate,
          hasComicInfo: meta.hasComicInfo,
          updatedAt: ts,
        };

        if (existing) {
          if (existing.metadataLocked) {
            // Preserve all manually locked metadata fields; only refresh structural file & page info
            await db
              .update(issues)
              .set({
                seriesId: targetSeriesId,
                libraryRootId: root.id,
                filePath: file.filePath,
                fileName: file.fileName,
                fileExtension: file.fileExtension,
                fileSize: file.fileSize,
                fileMtimeMs: file.fileMtimeMs,
                pageCount: inspected.pages.length,
                pagesJson: JSON.stringify(inspected.pages),
                dimensionsProbed: allDimsKnown,
                coverPath,
                coverWidth,
                coverHeight,
                hasComicInfo: meta.hasComicInfo,
                updatedAt: ts,
              })
              .where(eq(issues.id, existing.id));
          } else {
            await db.update(issues).set(payload).where(eq(issues.id, existing.id));
          }
          await db.delete(pagePanels).where(eq(pagePanels.issueId, existing.id));
          await db.delete(pageHashes).where(eq(pageHashes.issueId, existing.id));
          await db.delete(issueSkippedPages).where(eq(issueSkippedPages.issueId, existing.id));
          await pageCacheService.evictIssues([existing.id]);
          this.status.updatedCount += 1;
        } else {
          await db.insert(issues).values({
            id: issueId,
            ...payload,
            externalSource: null,
            externalId: null,
            createdAt: ts,
          });
          this.status.addedCount += 1;
        }
      } catch (err) {
        this.recordError(
          file.filePath,
          err instanceof Error ? err.message : String(err || 'Failed to inspect comic file')
        );
      } finally {
        clearCurrentScanFile();
        this.status.scannedFiles += 1;
        if (shouldEmitAfter) {
          this.emitStatus();
        }
        // Yield briefly between issues so live HTTP/SSE requests & Tailscale Funnel stay responsive
        await yieldToEventLoop();
      }
    }

    // Remove stale DB records for files no longer on disk (never touches source files)
    const staleIssues = existingIssueRows.filter((row) => !seenFileKeys.has(pathKey(row.filePath)));
    if (staleIssues.length > 0) {
      const staleIds: string[] = [];
      for (const stale of staleIssues) {
        await db.delete(issues).where(eq(issues.id, stale.id));
        staleIds.push(stale.id);
        if (stale.coverPath) {
          await fs.unlink(path.join(coversCacheDir, stale.coverPath)).catch(() => undefined);
        }
      }
      await pageCacheService.evictIssues(staleIds);
      // Flip any reading list items whose issue vanished (ON DELETE SET NULL) back to MISSING
      await db
        .update(readingListItems)
        .set({ matchStatus: 'MISSING' })
        .where(and(isNull(readingListItems.issueId), eq(readingListItems.matchStatus, 'MATCHED')));
      this.status.removedCount += staleIssues.length;
    }

    // Refresh series counts, representative covers, and backfill publisher/year/summary
    const rootSeries = await db.select().from(series).where(eq(series.libraryRootId, root.id));
    let seriesIdx = 0;
    for (const s of rootSeries) {
      seriesIdx += 1;
      if (seriesIdx % 25 === 0) {
        await yieldToEventLoop();
      }

      const sIssues = await db.select().from(issues).where(eq(issues.seriesId, s.id));
      if (sIssues.length === 0) {
        if (s.customCoverPath) {
          await deleteCustomCoverFile(s.customCoverPath);
        }
        await db.delete(series).where(eq(series.id, s.id));
        continue;
      }
      sIssues.sort(compareIssues);
      const first = sIssues[0]!;
      const coverIssue = sIssues.find((i) => i.coverPath !== null) ?? first;

      if (s.metadataLocked) {
        await db
          .update(series)
          .set({
            issueCount: sIssues.length,
            coverIssueId: coverIssue.id,
            updatedAt: Date.now(),
          })
          .where(eq(series.id, s.id));
        continue;
      }

      const years = sIssues.map((i) => i.year).filter((y): y is number => y !== null);
      const startYear = years.length > 0 ? Math.min(...years) : null;
      const publisher = s.publisher ?? sIssues.find((i) => i.publisher)?.publisher ?? null;
      const summary = s.summary ?? first.summary ?? null;

      const mergeList = (existingRaw: string, selector: (row: (typeof sIssues)[number]) => string) => {
        const seen = new Set<string>();
        const out: string[] = [];
        for (const val of [...parseTagsJson(existingRaw), ...sIssues.flatMap((i) => parseTagsJson(selector(i)))]) {
          const k = val.toLowerCase();
          if (!seen.has(k)) {
            seen.add(k);
            out.push(val);
          }
        }
        return JSON.stringify(out);
      };

      await db
        .update(series)
        .set({
          issueCount: sIssues.length,
          coverIssueId: coverIssue.id,
          startYear,
          publisher,
          summary,
          characters: mergeList(s.characters, (i) => i.characters),
          teams: mergeList(s.teams, (i) => i.teams),
          storyArcs: mergeList(s.storyArcs, (i) => i.storyArcs),
          updatedAt: Date.now(),
        })
        .where(eq(series.id, s.id));
    }

    this.emitStatus();
  }
}

export const scannerService = new ScannerService();
