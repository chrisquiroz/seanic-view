import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import sharp from 'sharp';
import type {
  DuplicateCluster,
  DuplicateClusterSample,
  DuplicateScanStatus,
  IssuePageMeta,
  PageEdge,
  ScanErrorEntry,
  SkippedPageRule,
} from '@seanic-view/shared';
import { db } from '../db/index.js';
import { parsePagesJson } from '../db/mappers.js';
import {
  dismissedDuplicateHashes,
  issues,
  issueSkippedPages,
  pageHashes,
  series,
  skippedPageRules,
} from '../db/schema.js';
import { extractPagesBatchFromFile } from '../scanner/adapters/index.js';
import type { ExtractedPage } from '../scanner/adapters/types.js';
import { HttpError } from '../utils/http.js';
import { configureSharpMemoryLimits, createOrientedSharp } from './pageCacheService.js';

export const DEFAULT_HAMMING_THRESHOLD = 4;
const MIN_CLUSTER_DISTINCT_ISSUES = 3;
const EDGE_PAGE_COUNT = 3;
const BLANK_RANGE_THRESHOLD = 10;
const DHASH_TARGET_WIDTH = 256;
const MAX_RECENT_ERRORS = 50;
const MAX_SAMPLE_ENTRIES = 6;
const INSERT_BATCH_SIZE = 200;

type HashPair = readonly [number, number];

function createInitialStatus(): DuplicateScanStatus {
  return {
    status: 'idle',
    totalIssues: 0,
    processedIssues: 0,
    pagesHashed: 0,
    pagesSkippedExisting: 0,
    rulesAppliedCount: 0,
    errorCount: 0,
    currentItem: null,
    startedAt: null,
    finishedAt: null,
    recentErrors: [],
  };
}

export function parseHex64(hex: string): HashPair {
  const hi = Number.parseInt(hex.slice(0, 8), 16) >>> 0;
  const lo = Number.parseInt(hex.slice(8, 16), 16) >>> 0;
  return [hi, lo];
}

function popcount32(value: number): number {
  let v = value >>> 0;
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export function hammingDistancePair(a: HashPair, b: HashPair): number {
  return popcount32((a[0] ^ b[0]) >>> 0) + popcount32((a[1] ^ b[1]) >>> 0);
}

export function hammingDistanceHex(a: string, b: string): number {
  return hammingDistancePair(parseHex64(a), parseHex64(b));
}

/**
 * 5 disjoint bands (13, 13, 13, 13, 12 = 64 bits) for Multi-Index Hashing.
 * By the Pigeonhole Principle, any two 64-bit hashes with Hamming distance <= 4
 * must agree identically in at least one of these 5 bands (zero false negatives).
 */
function getMihBands([hi, lo]: HashPair): readonly [number, number, number, number, number] {
  return [
    (hi >>> 19) & 0x1fff,
    (hi >>> 6) & 0x1fff,
    (((hi & 0x3f) << 7) | (lo >>> 25)) & 0x1fff,
    (lo >>> 12) & 0x1fff,
    lo & 0x0fff,
  ];
}

export async function computePageDhash(
  extracted: ExtractedPage
): Promise<{ dhash: string; isBlank: boolean }> {
  const raw = await createOrientedSharp(extracted)
    .removeAlpha()
    .greyscale()
    .resize(9, 8, { fit: 'fill' })
    .raw()
    .toBuffer();

  if (raw.length < 72) {
    throw new Error(`Unexpected dHash pixel buffer length (${raw.length})`);
  }

  let min = 255;
  let max = 0;
  for (let i = 0; i < 72; i += 1) {
    const v = raw[i]!;
    if (v < min) min = v;
    if (v > max) max = v;
  }

  if (max - min < BLANK_RANGE_THRESHOLD) {
    return { dhash: '0000000000000000', isBlank: true };
  }

  let hi = 0;
  let lo = 0;
  let bit = 0;
  for (let y = 0; y < 8; y += 1) {
    const rowStart = y * 9;
    for (let x = 0; x < 8; x += 1) {
      if (raw[rowStart + x]! > raw[rowStart + x + 1]!) {
        if (bit < 32) {
          hi = (hi | (1 << (31 - bit))) >>> 0;
        } else {
          lo = (lo | (1 << (63 - bit))) >>> 0;
        }
      }
      bit += 1;
    }
  }

  const dhash = `${hi.toString(16).padStart(8, '0')}${lo.toString(16).padStart(8, '0')}`;
  return { dhash, isBlank: false };
}

function selectEdgePages(pages: IssuePageMeta[]): Array<{ page: IssuePageMeta; edge: PageEdge }> {
  const n = pages.length;
  if (n === 0) return [];

  const chosen = new Set<number>();
  for (let i = 0; i < Math.min(EDGE_PAGE_COUNT, n); i += 1) {
    chosen.add(i);
  }
  for (let i = Math.max(0, n - EDGE_PAGE_COUNT); i < n; i += 1) {
    chosen.add(i);
  }

  const result: Array<{ page: IssuePageMeta; edge: PageEdge }> = [];
  for (const pos of chosen) {
    const page = pages[pos];
    if (!page) continue;
    const edge: PageEdge = pos < EDGE_PAGE_COUNT ? 'FRONT' : 'BACK';
    result.push({ page, edge });
  }
  return result;
}

interface HashEntryRecord {
  issueId: string;
  pageIndex: number;
  dhash: string;
  edge: PageEdge;
  issueTitle: string;
  issueNumberText: string | null;
  seriesTitle: string;
}

interface CompiledRule {
  id: string;
  pair: HashPair;
  hammingThreshold: number;
}

function matchesAnyRule(pair: HashPair, rules: CompiledRule[]): CompiledRule | null {
  for (const rule of rules) {
    if (hammingDistancePair(pair, rule.pair) <= rule.hammingThreshold) {
      return rule;
    }
  }
  return null;
}

class DuplicatePageService {
  private readonly emitter = new EventEmitter();
  private status: DuplicateScanStatus = createInitialStatus();
  private running = false;
  private cancelRequested = false;

  constructor() {
    this.emitter.setMaxListeners(50);
  }

  public getStatus(): DuplicateScanStatus {
    return {
      ...this.status,
      recentErrors: [...this.status.recentErrors],
    };
  }

  public subscribe(listener: (snapshot: DuplicateScanStatus) => void): () => void {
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
  }

  public cancel(): DuplicateScanStatus {
    if (this.running) {
      this.cancelRequested = true;
      this.emitStatus();
    }
    return this.getStatus();
  }

  public async startScan(): Promise<DuplicateScanStatus> {
    if (this.running) {
      throw new HttpError(409, 'A duplicate credit-page scan is already running', this.getStatus());
    }

    const targetIssues = await db
      .select({
        id: issues.id,
        filePath: issues.filePath,
        fileName: issues.fileName,
        fileMtimeMs: issues.fileMtimeMs,
        title: issues.title,
        pagesJson: issues.pagesJson,
        seriesTitle: series.title,
      })
      .from(issues)
      .innerJoin(series, eq(issues.seriesId, series.id))
      .where(inArray(series.mediaType, ['COMIC', 'STRIP']));

    this.running = true;
    this.cancelRequested = false;
    this.status = {
      status: 'scanning',
      totalIssues: targetIssues.length,
      processedIssues: 0,
      pagesHashed: 0,
      pagesSkippedExisting: 0,
      rulesAppliedCount: 0,
      errorCount: 0,
      currentItem: null,
      startedAt: Date.now(),
      finishedAt: null,
      recentErrors: [],
    };
    this.emitStatus();

    void this.runScan(targetIssues).catch((err) => {
      console.error('[duplicates] Unexpected scan failure:', err);
      this.recordError('scanner', err instanceof Error ? err.message : String(err));
      this.status.status = 'error';
      this.status.currentItem = null;
      this.status.finishedAt = Date.now();
      this.running = false;
      this.emitStatus();
    });

    return this.getStatus();
  }

  private async runScan(
    targetIssues: Array<{
      id: string;
      filePath: string;
      fileName: string;
      fileMtimeMs: number;
      title: string;
      pagesJson: string;
      seriesTitle: string;
    }>
  ): Promise<void> {
    configureSharpMemoryLimits();
    const prevConcurrency = sharp.concurrency();
    sharp.concurrency(1);

    try {
      const ruleRows = await db.select().from(skippedPageRules);
      const compiledRules: CompiledRule[] = ruleRows.map((r) => ({
        id: r.id,
        pair: parseHex64(r.dhash),
        hammingThreshold: r.hammingThreshold,
      }));

      for (const issue of targetIssues) {
        if (this.cancelRequested) {
          this.status.status = 'cancelled';
          this.status.currentItem = null;
          this.status.finishedAt = Date.now();
          this.emitStatus();
          return;
        }

        const label = `${issue.seriesTitle} — ${issue.title}`;
        this.status.currentItem = label;

        try {
          const pages = parsePagesJson(issue.pagesJson);
          const edgeEntries = selectEdgePages(pages);

          if (edgeEntries.length > 0) {
            const mtimeKey = Math.trunc(issue.fileMtimeMs);
            const existingRows = await db
              .select({ pageIndex: pageHashes.pageIndex })
              .from(pageHashes)
              .where(and(eq(pageHashes.issueId, issue.id), eq(pageHashes.fileMtimeMs, mtimeKey)));

            const existingIndices = new Set(existingRows.map((r) => r.pageIndex));
            const missingEntries = edgeEntries.filter((e) => !existingIndices.has(e.page.index));
            this.status.pagesSkippedExisting += edgeEntries.length - missingEntries.length;

            if (missingEntries.length > 0) {
              const extractedMap = await extractPagesBatchFromFile(
                issue.filePath,
                missingEntries.map((e) => e.page),
                { targetWidth: DHASH_TARGET_WIDTH }
              );

              const now = Date.now();
              const hashInserts: Array<typeof pageHashes.$inferInsert> = [];
              const skipInserts: Array<typeof issueSkippedPages.$inferInsert> = [];

              for (const entry of missingEntries) {
                const extracted = extractedMap.get(entry.page.index);
                if (!extracted) {
                  this.recordError(
                    `${issue.fileName} [p${entry.page.index + 1}]`,
                    'Page entry could not be extracted for hashing'
                  );
                  continue;
                }

                try {
                  const { dhash, isBlank } = await computePageDhash(extracted);
                  hashInserts.push({
                    id: crypto.randomUUID(),
                    issueId: issue.id,
                    pageIndex: entry.page.index,
                    fileMtimeMs: mtimeKey,
                    dhash,
                    edge: entry.edge,
                    isBlank,
                    createdAt: now,
                  });

                  if (!isBlank && compiledRules.length > 0) {
                    const matchedRule = matchesAnyRule(parseHex64(dhash), compiledRules);
                    if (matchedRule) {
                      skipInserts.push({
                        id: crypto.randomUUID(),
                        issueId: issue.id,
                        pageIndex: entry.page.index,
                        ruleId: matchedRule.id,
                      });
                    }
                  }
                } catch (err) {
                  this.recordError(
                    `${issue.fileName} [p${entry.page.index + 1}]`,
                    err instanceof Error ? err.message : String(err)
                  );
                }
              }

              if (hashInserts.length > 0) {
                await db.insert(pageHashes).values(hashInserts).onConflictDoNothing();
                this.status.pagesHashed += hashInserts.length;
              }

              if (skipInserts.length > 0) {
                await db.insert(issueSkippedPages).values(skipInserts).onConflictDoNothing();
                this.status.rulesAppliedCount += skipInserts.length;
              }
            }
          }
        } catch (err) {
          this.recordError(issue.fileName, err instanceof Error ? err.message : String(err));
        }

        this.status.processedIssues += 1;
        this.emitStatus();
      }

      this.status.status = 'completed';
      this.status.currentItem = null;
      this.status.finishedAt = Date.now();
      this.emitStatus();
    } finally {
      sharp.concurrency(prevConcurrency > 0 ? prevConcurrency : 0);
      this.running = false;
    }
  }

  public async getClustersAndRules(): Promise<{
    clusters: DuplicateCluster[];
    activeRules: SkippedPageRule[];
  }> {
    const [ruleRows, dismissedRows, skippedRows, hashRows] = await Promise.all([
      db.select().from(skippedPageRules).orderBy(desc(skippedPageRules.createdAt)),
      db.select({ dhash: dismissedDuplicateHashes.dhash }).from(dismissedDuplicateHashes),
      db
        .select({
          issueId: issueSkippedPages.issueId,
          pageIndex: issueSkippedPages.pageIndex,
          ruleId: issueSkippedPages.ruleId,
        })
        .from(issueSkippedPages),
      db
        .select({
          issueId: pageHashes.issueId,
          pageIndex: pageHashes.pageIndex,
          fileMtimeMs: pageHashes.fileMtimeMs,
          dhash: pageHashes.dhash,
          edge: pageHashes.edge,
          issueFileMtimeMs: issues.fileMtimeMs,
          issueTitle: issues.title,
          issueNumberText: issues.issueNumberText,
          seriesTitle: series.title,
        })
        .from(pageHashes)
        .innerJoin(issues, eq(pageHashes.issueId, issues.id))
        .innerJoin(series, eq(issues.seriesId, series.id))
        .where(eq(pageHashes.isBlank, false)),
    ]);

    const skippedPageKeys = new Set<string>();
    const ruleCounts = new Map<string, number>();
    const ruleFallbackSample = new Map<string, { issueId: string; pageIndex: number }>();

    for (const row of skippedRows) {
      skippedPageKeys.add(`${row.issueId}:${row.pageIndex}`);
      ruleCounts.set(row.ruleId, (ruleCounts.get(row.ruleId) ?? 0) + 1);
      if (!ruleFallbackSample.has(row.ruleId)) {
        ruleFallbackSample.set(row.ruleId, { issueId: row.issueId, pageIndex: row.pageIndex });
      }
    }

    const activeRules: SkippedPageRule[] = ruleRows.map((rule) => {
      const fallback = rule.sampleIssueId ? null : ruleFallbackSample.get(rule.id) ?? null;
      return {
        id: rule.id,
        dhash: rule.dhash,
        label: rule.label,
        sampleIssueId: rule.sampleIssueId ?? fallback?.issueId ?? null,
        samplePageIndex:
          rule.sampleIssueId != null
            ? rule.samplePageIndex ?? 0
            : fallback?.pageIndex ?? null,
        hammingThreshold: rule.hammingThreshold,
        affectedCount: ruleCounts.get(rule.id) ?? 0,
        createdAt: rule.createdAt,
      };
    });

    const compiledRules: CompiledRule[] = ruleRows.map((r) => ({
      id: r.id,
      pair: parseHex64(r.dhash),
      hammingThreshold: r.hammingThreshold,
    }));

    const dismissedPairs: HashPair[] = dismissedRows.map((r) => parseHex64(r.dhash));
    const dismissedCache = new Map<string, boolean>();
    const ruleMatchCache = new Map<string, boolean>();

    const isExcludedHash = (dhash: string, pair: HashPair): boolean => {
      let inRule = ruleMatchCache.get(dhash);
      if (inRule === undefined) {
        inRule = matchesAnyRule(pair, compiledRules) !== null;
        ruleMatchCache.set(dhash, inRule);
      }
      if (inRule) return true;

      let dismissed = dismissedCache.get(dhash);
      if (dismissed === undefined) {
        dismissed = false;
        for (const dp of dismissedPairs) {
          if (hammingDistancePair(pair, dp) <= DEFAULT_HAMMING_THRESHOLD) {
            dismissed = true;
            break;
          }
        }
        dismissedCache.set(dhash, dismissed);
      }
      return dismissed;
    };

    // Group eligible non-blank, unskipped, non-stale page hashes by exact dhash
    const byHash = new Map<string, { pair: HashPair; entries: HashEntryRecord[] }>();
    const seenPageKeys = new Set<string>();

    for (const row of hashRows) {
      if (row.fileMtimeMs !== Math.trunc(row.issueFileMtimeMs)) continue;
      const pageKey = `${row.issueId}:${row.pageIndex}`;
      if (skippedPageKeys.has(pageKey) || seenPageKeys.has(pageKey)) continue;

      let bucket = byHash.get(row.dhash);
      if (!bucket) {
        const pair = parseHex64(row.dhash);
        if (isExcludedHash(row.dhash, pair)) continue;
        bucket = { pair, entries: [] };
        byHash.set(row.dhash, bucket);
      }

      seenPageKeys.add(pageKey);
      bucket.entries.push({
        issueId: row.issueId,
        pageIndex: row.pageIndex,
        dhash: row.dhash,
        edge: row.edge,
        issueTitle: row.issueTitle,
        issueNumberText: row.issueNumberText,
        seriesTitle: row.seriesTitle,
      });
    }

    const uniqueHashes = Array.from(byHash.keys());
    if (uniqueHashes.length === 0) {
      return { clusters: [], activeRules };
    }

    // Build 5-band Pigeonhole MIH index over unique eligible hashes
    const bands: Array<Map<number, number[]>> = [
      new Map(),
      new Map(),
      new Map(),
      new Map(),
      new Map(),
    ];
    const hashPairs: HashPair[] = new Array(uniqueHashes.length);

    for (let idx = 0; idx < uniqueHashes.length; idx += 1) {
      const pair = byHash.get(uniqueHashes[idx]!)!.pair;
      hashPairs[idx] = pair;
      const b = getMihBands(pair);
      for (let bi = 0; bi < 5; bi += 1) {
        const key = b[bi]!;
        let list = bands[bi]!.get(key);
        if (!list) {
          list = [];
          bands[bi]!.set(key, list);
        }
        list.push(idx);
      }
    }

    // Compute exact Hamming <= 4 neighborhood for every unique hash
    const neighbors: number[][] = new Array(uniqueHashes.length);
    const candidateScores: Array<{
      idx: number;
      distinctIssues: number;
      totalPages: number;
    }> = [];

    for (let idx = 0; idx < uniqueHashes.length; idx += 1) {
      const pair = hashPairs[idx]!;
      const b = getMihBands(pair);
      const checked = new Set<number>();
      const hits: number[] = [];

      for (let bi = 0; bi < 5; bi += 1) {
        const bucket = bands[bi]!.get(b[bi]!);
        if (!bucket) continue;
        for (const otherIdx of bucket) {
          if (checked.has(otherIdx)) continue;
          checked.add(otherIdx);
          if (hammingDistancePair(pair, hashPairs[otherIdx]!) <= DEFAULT_HAMMING_THRESHOLD) {
            hits.push(otherIdx);
          }
        }
      }

      neighbors[idx] = hits;
      const issueSet = new Set<string>();
      let totalPages = 0;
      for (const nIdx of hits) {
        const entries = byHash.get(uniqueHashes[nIdx]!)!.entries;
        totalPages += entries.length;
        for (const e of entries) {
          issueSet.add(e.issueId);
        }
      }

      if (issueSet.size >= MIN_CLUSTER_DISTINCT_ISSUES) {
        candidateScores.push({ idx, distinctIssues: issueSet.size, totalPages });
      }
    }

    candidateScores.sort((a, b) => {
      if (b.distinctIssues !== a.distinctIssues) return b.distinctIssues - a.distinctIssues;
      if (b.totalPages !== a.totalPages) return b.totalPages - a.totalPages;
      return uniqueHashes[a.idx]!.localeCompare(uniqueHashes[b.idx]!);
    });

    const claimed = new Uint8Array(uniqueHashes.length);
    const clusters: DuplicateCluster[] = [];

    for (const candidate of candidateScores) {
      if (claimed[candidate.idx]) continue;

      const hits = neighbors[candidate.idx]!;
      // Ensure this medoid contributes at least MIN_CLUSTER_DISTINCT_ISSUES unclaimed distinct issues
      const unclaimedIssues = new Set<string>();
      for (const nIdx of hits) {
        if (claimed[nIdx]) continue;
        for (const e of byHash.get(uniqueHashes[nIdx]!)!.entries) {
          unclaimedIssues.add(e.issueId);
        }
      }
      if (unclaimedIssues.size < MIN_CLUSTER_DISTINCT_ISSUES) continue;

      // Mark neighborhood claimed to prevent overlapping shadow cards
      for (const nIdx of hits) {
        claimed[nIdx] = 1;
      }

      // Compute exact counts strictly over ALL eligible hashes with hamming(h, rep) <= 4
      // so the review card count matches POST /api/admin/duplicates/rules 1-to-1.
      const representativeDhash = uniqueHashes[candidate.idx]!;
      const memberHashes = hits.map((nIdx) => uniqueHashes[nIdx]!).sort();
      const allEntries: HashEntryRecord[] = [];
      const distinctIssueIds = new Set<string>();
      const edgeSet = new Set<PageEdge>();

      for (const nIdx of hits) {
        const entries = byHash.get(uniqueHashes[nIdx]!)!.entries;
        for (const e of entries) {
          allEntries.push(e);
          distinctIssueIds.add(e.issueId);
          edgeSet.add(e.edge);
        }
      }

      allEntries.sort((a, b) => {
        const aRep = a.dhash === representativeDhash ? 0 : 1;
        const bRep = b.dhash === representativeDhash ? 0 : 1;
        if (aRep !== bRep) return aRep - bRep;
        const s = a.seriesTitle.localeCompare(b.seriesTitle);
        if (s !== 0) return s;
        const t = a.issueTitle.localeCompare(b.issueTitle);
        if (t !== 0) return t;
        return a.pageIndex - b.pageIndex;
      });

      const primary = allEntries[0]!;
      const sampleEntries: DuplicateClusterSample[] = allEntries
        .slice(0, MAX_SAMPLE_ENTRIES)
        .map((e) => ({
          issueId: e.issueId,
          pageIndex: e.pageIndex,
          issueTitle: e.issueTitle,
          issueNumberText: e.issueNumberText,
          seriesTitle: e.seriesTitle,
          edge: e.edge,
        }));

      const edges: PageEdge[] = [];
      if (edgeSet.has('FRONT')) edges.push('FRONT');
      if (edgeSet.has('BACK')) edges.push('BACK');

      clusters.push({
        representativeDhash,
        memberHashes,
        distinctIssueCount: distinctIssueIds.size,
        totalPageCount: allEntries.length,
        sampleIssueId: primary.issueId,
        samplePageIndex: primary.pageIndex,
        sampleIssueTitle: primary.issueTitle,
        sampleSeriesTitle: primary.seriesTitle,
        sampleEntries,
        edges,
      });
    }

    return { clusters, activeRules };
  }

  public async createRule(input: {
    dhash: string;
    label: string;
    sampleIssueId?: string | null;
    samplePageIndex?: number | null;
    hammingThreshold?: number;
    createdByUserId: string;
  }): Promise<{ rule: SkippedPageRule; affectedCount: number }> {
    const dhash = input.dhash.trim().toLowerCase();
    const threshold = input.hammingThreshold ?? DEFAULT_HAMMING_THRESHOLD;
    const now = Date.now();

    let validatedSampleIssueId: string | null = null;
    if (input.sampleIssueId) {
      const [found] = await db
        .select({ id: issues.id })
        .from(issues)
        .where(eq(issues.id, input.sampleIssueId))
        .limit(1);
      if (found) {
        validatedSampleIssueId = found.id;
      }
    }

    const [existing] = await db
      .select()
      .from(skippedPageRules)
      .where(eq(skippedPageRules.dhash, dhash))
      .limit(1);

    let ruleId: string;
    let createdAt: number;
    let sampleIssueId: string | null;
    let samplePageIndex: number | null;

    if (existing) {
      ruleId = existing.id;
      createdAt = existing.createdAt;
      sampleIssueId = validatedSampleIssueId ?? existing.sampleIssueId;
      samplePageIndex =
        sampleIssueId != null
          ? input.samplePageIndex ?? existing.samplePageIndex ?? 0
          : null;

      await db
        .update(skippedPageRules)
        .set({
          label: input.label,
          hammingThreshold: threshold,
          sampleIssueId,
          samplePageIndex,
        })
        .where(eq(skippedPageRules.id, ruleId));

      if (threshold < existing.hammingThreshold) {
        await db.delete(issueSkippedPages).where(eq(issueSkippedPages.ruleId, ruleId));
      }
    } else {
      ruleId = crypto.randomUUID();
      createdAt = now;
      sampleIssueId = validatedSampleIssueId;
      samplePageIndex = sampleIssueId != null ? input.samplePageIndex ?? 0 : null;

      await db.insert(skippedPageRules).values({
        id: ruleId,
        dhash,
        label: input.label,
        sampleIssueId,
        samplePageIndex,
        hammingThreshold: threshold,
        createdByUserId: input.createdByUserId,
        createdAt,
      });
    }

    // Apply rule to all current non-blank hashed pages matching hamming <= threshold
    const [hashRows, existingSkipped] = await Promise.all([
      db
        .select({
          issueId: pageHashes.issueId,
          pageIndex: pageHashes.pageIndex,
          fileMtimeMs: pageHashes.fileMtimeMs,
          dhash: pageHashes.dhash,
          issueFileMtimeMs: issues.fileMtimeMs,
        })
        .from(pageHashes)
        .innerJoin(issues, eq(pageHashes.issueId, issues.id))
        .where(eq(pageHashes.isBlank, false)),
      db
        .select({
          issueId: issueSkippedPages.issueId,
          pageIndex: issueSkippedPages.pageIndex,
        })
        .from(issueSkippedPages),
    ]);

    const alreadySkipped = new Set(existingSkipped.map((r) => `${r.issueId}:${r.pageIndex}`));
    const targetPair = parseHex64(dhash);
    const toInsert: Array<typeof issueSkippedPages.$inferInsert> = [];
    const queuedKeys = new Set<string>();

    for (const row of hashRows) {
      if (row.fileMtimeMs !== Math.trunc(row.issueFileMtimeMs)) continue;
      const key = `${row.issueId}:${row.pageIndex}`;
      if (alreadySkipped.has(key) || queuedKeys.has(key)) continue;
      if (hammingDistancePair(parseHex64(row.dhash), targetPair) <= threshold) {
        queuedKeys.add(key);
        toInsert.push({
          id: crypto.randomUUID(),
          issueId: row.issueId,
          pageIndex: row.pageIndex,
          ruleId,
        });
      }
    }

    for (let i = 0; i < toInsert.length; i += INSERT_BATCH_SIZE) {
      const chunk = toInsert.slice(i, i + INSERT_BATCH_SIZE);
      await db.insert(issueSkippedPages).values(chunk).onConflictDoNothing();
    }

    const [countRow] = await db
      .select({ count: sql<number>`count(*)` })
      .from(issueSkippedPages)
      .where(eq(issueSkippedPages.ruleId, ruleId));

    const affectedCount = Number(countRow?.count ?? 0);

    return {
      rule: {
        id: ruleId,
        dhash,
        label: input.label,
        sampleIssueId,
        samplePageIndex,
        hammingThreshold: threshold,
        affectedCount,
        createdAt,
      },
      affectedCount,
    };
  }

  public async deleteRule(ruleId: string): Promise<void> {
    const deleted = await db
      .delete(skippedPageRules)
      .where(eq(skippedPageRules.id, ruleId))
      .returning({ id: skippedPageRules.id });

    if (deleted.length === 0) {
      throw new HttpError(404, 'Skip rule not found');
    }
  }

  public async dismissHashes(hashes: string[]): Promise<number> {
    const unique = Array.from(new Set(hashes.map((h) => h.trim().toLowerCase())));
    if (unique.length === 0) return 0;

    const now = Date.now();
    const rows = unique.map((dhash) => ({ dhash, createdAt: now }));
    for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
      await db.insert(dismissedDuplicateHashes).values(rows.slice(i, i + INSERT_BATCH_SIZE)).onConflictDoNothing();
    }
    return unique.length;
  }
}

export const duplicatePageService = new DuplicatePageService();
