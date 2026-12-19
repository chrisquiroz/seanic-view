import { EventEmitter } from 'node:events';
import { eq, inArray } from 'drizzle-orm';
import type { MetadataMatchStatus, ScanErrorEntry } from '@seanic-view/shared';
import { db } from '../../db/index.js';
import { compareIssues, parseTagsJson } from '../../db/mappers.js';
import { issues, series, type SeriesRow } from '../../db/schema.js';
import { HttpError } from '../../utils/http.js';
import { isAbortError } from '../rateLimiter.js';
import { getMetadataCredentials } from '../settingsService.js';
import { findComicVineIssue, searchComicVineSeries } from './comicVineClient.js';
import { findMetronIssue, searchMetronSeries } from './metronClient.js';
import {
  dedupeStringList,
  extractSeriesNameAndYear,
  ProviderHttpError,
  QuotaExceededError,
  type ScrapedIssueMatch,
  type ScrapedSeriesMatch,
} from './types.js';

const MAX_RECENT_ERRORS = 50;

function createInitialStatus(): MetadataMatchStatus {
  return {
    status: 'idle',
    seriesId: null,
    totalSeries: 0,
    processedSeries: 0,
    totalIssues: 0,
    processedIssues: 0,
    matchedCount: 0,
    unmatchedCount: 0,
    skippedCount: 0,
    skippedMagazines: 0,
    errorCount: 0,
    currentItem: null,
    activeProvider: null,
    rateLimitMessage: null,
    startedAt: null,
    finishedAt: null,
    recentErrors: [],
  };
}

interface LightweightIssue {
  id: string;
  seriesId: string;
  fileName: string;
  title: string;
  issueNumberText: string | null;
  issueNumberSort: number | null;
  volume: number | null;
  year: number | null;
  summary: string | null;
  writer: string | null;
  penciller: string | null;
  publisher: string | null;
  characters: string;
  teams: string;
  storyArcs: string;
  releaseDate: string | null;
  hasComicInfo: boolean;
  externalSource: string | null;
  externalId: string | null;
  metadataMatchedAt: number | null;
  metadataLocked: boolean;
}

class MetadataScraperService {
  private readonly emitter = new EventEmitter();
  private status: MetadataMatchStatus = createInitialStatus();
  private running = false;
  private abortController: AbortController | null = null;

  constructor() {
    this.emitter.setMaxListeners(50);
  }

  public getStatus(): MetadataMatchStatus {
    return {
      ...this.status,
      recentErrors: [...this.status.recentErrors],
    };
  }

  public subscribe(listener: (snapshot: MetadataMatchStatus) => void): () => void {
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

  public cancel(): MetadataMatchStatus {
    if (this.running && this.abortController) {
      this.abortController.abort();
      this.status.rateLimitMessage = 'Cancelling…';
      this.emitStatus();
    }
    return this.getStatus();
  }

  public async startMatch(options: { seriesId?: string; overwrite?: boolean } = {}): Promise<MetadataMatchStatus> {
    if (this.running) {
      throw new HttpError(409, 'A metadata match job is already running', this.getStatus());
    }

    const creds = await getMetadataCredentials();
    if (!creds.metronApiToken && !creds.comicVineApiKey) {
      throw new HttpError(
        400,
        'Configure a Metron API token or Comic Vine API key before running metadata matching.'
      );
    }

    let targetSeries: SeriesRow[];
    let skippedMagazines = 0;

    if (options.seriesId) {
      const [row] = await db.select().from(series).where(eq(series.id, options.seriesId)).limit(1);
      if (!row) {
        throw new HttpError(404, 'Series not found');
      }
      if (row.mediaType === 'MAGAZINE') {
        throw new HttpError(400, 'Metadata scraping is automatically skipped for magazines.');
      }
      targetSeries = [row];
    } else {
      const all = await db.select().from(series);
      targetSeries = [];
      for (const row of all) {
        if (row.mediaType === 'MAGAZINE') {
          skippedMagazines += 1;
        } else {
          targetSeries.push(row);
        }
      }
    }

    this.running = true;
    const controller = new AbortController();
    this.abortController = controller;

    this.status = {
      status: 'running',
      seriesId: options.seriesId ?? null,
      totalSeries: targetSeries.length,
      processedSeries: 0,
      totalIssues: 0,
      processedIssues: 0,
      matchedCount: 0,
      unmatchedCount: 0,
      skippedCount: 0,
      skippedMagazines,
      errorCount: 0,
      currentItem: null,
      activeProvider: null,
      rateLimitMessage: null,
      startedAt: Date.now(),
      finishedAt: null,
      recentErrors: [],
    };
    this.emitStatus();

    void this.executeMatch(targetSeries, Boolean(options.overwrite), creds, controller.signal).finally(
      () => {
        this.running = false;
        this.abortController = null;
        this.emitStatus();
      }
    );

    return this.getStatus();
  }

  private async executeMatch(
    targetSeries: SeriesRow[],
    overwrite: boolean,
    creds: Awaited<ReturnType<typeof getMetadataCredentials>>,
    signal: AbortSignal
  ): Promise<void> {
    try {
      if (targetSeries.length === 0) {
        this.status.status = 'completed';
        this.status.finishedAt = Date.now();
        return;
      }

      const seriesIds = targetSeries.map((s) => s.id);
      const allIssues: LightweightIssue[] = await db
        .select({
          id: issues.id,
          seriesId: issues.seriesId,
          fileName: issues.fileName,
          title: issues.title,
          issueNumberText: issues.issueNumberText,
          issueNumberSort: issues.issueNumberSort,
          volume: issues.volume,
          year: issues.year,
          summary: issues.summary,
          writer: issues.writer,
          penciller: issues.penciller,
          publisher: issues.publisher,
          characters: issues.characters,
          teams: issues.teams,
          storyArcs: issues.storyArcs,
          releaseDate: issues.releaseDate,
          hasComicInfo: issues.hasComicInfo,
          externalSource: issues.externalSource,
          externalId: issues.externalId,
          metadataMatchedAt: issues.metadataMatchedAt,
          metadataLocked: issues.metadataLocked,
        })
        .from(issues)
        .where(inArray(issues.seriesId, seriesIds));

      const issuesBySeries = new Map<string, LightweightIssue[]>();
      for (const iss of allIssues) {
        const list = issuesBySeries.get(iss.seriesId) ?? [];
        list.push(iss);
        issuesBySeries.set(iss.seriesId, list);
      }

      const queuedBySeries = new Map<string, LightweightIssue[]>();
      for (const s of targetSeries) {
        const list = issuesBySeries.get(s.id) ?? [];
        list.sort(compareIssues);
        // Never overwrite manually locked issues, even when overwrite=true
        const unlocked = list.filter((i) => !i.metadataLocked);
        const queued = overwrite ? unlocked : unlocked.filter((i) => i.metadataMatchedAt === null);
        this.status.skippedCount += list.length - queued.length;
        if (queued.length > 0) {
          queuedBySeries.set(s.id, queued);
          this.status.totalIssues += queued.length;
        }
      }
      this.status.totalSeries = queuedBySeries.size;
      this.emitStatus();

      const metronSeriesCache = new Map<
        string,
        { id: string; year: number | null; match: ScrapedSeriesMatch | null } | null
      >();
      const cvSeriesCache = new Map<
        string,
        { id: string; match: ScrapedSeriesMatch | null } | null
      >();

      let metronExhausted = !creds.metronApiToken;
      let cvExhausted = !creds.comicVineApiKey;
      let stoppedByQuota = false;

      const onRateLimit = (msg: string | null) => {
        if (this.status.rateLimitMessage !== msg) {
          this.status.rateLimitMessage = msg;
          this.emitStatus();
        }
      };

      for (const s of targetSeries) {
        if (signal.aborted) break;
        if (s.mediaType === 'MAGAZINE') {
          this.status.skippedMagazines += 1;
          continue;
        }

        const queued = queuedBySeries.get(s.id);
        if (!queued || queued.length === 0) continue;

        const { year: seriesStartYear } = extractSeriesNameAndYear(s.title, s.startYear);

        if (!overwrite && s.externalSource === 'metron' && s.externalId) {
          metronSeriesCache.set(s.id, { id: s.externalId, year: seriesStartYear, match: null });
        } else if (!overwrite && s.externalSource === 'comicvine' && s.externalId) {
          cvSeriesCache.set(s.id, { id: s.externalId, match: null });
        }

        let currentSeries = s;
        let seriesUpdatedAny = false;

        for (const iss of queued) {
          if (signal.aborted) break;
          if (metronExhausted && cvExhausted) {
            stoppedByQuota = true;
            break;
          }

          this.status.currentItem = `${s.title} — ${iss.issueNumberText ? `#${iss.issueNumberText}` : iss.title}`;
          this.emitStatus();

          let matchedIssue: ScrapedIssueMatch | null = null;
          let matchedSeries: ScrapedSeriesMatch | null = null;
          let hadTransientError = false;

          // 1. Metron (first tier after ComicInfo.xml)
          if (!metronExhausted && creds.metronApiToken) {
            const auth = { token: creds.metronApiToken, scheme: creds.metronAuthScheme };
            this.status.activeProvider = 'metron';
            this.emitStatus();
            try {
              let cached = metronSeriesCache.get(s.id);
              if (cached === undefined) {
                const found = await searchMetronSeries(s.title, seriesStartYear, auth, {
                  signal,
                  onRateLimit,
                });
                cached = found ? { id: found.externalId, year: found.startYear ?? seriesStartYear, match: found } : null;
                metronSeriesCache.set(s.id, cached);
                if (found) {
                  currentSeries = await this.applySeriesMatch(currentSeries, found, overwrite);
                  seriesUpdatedAny = true;
                }
              }

              if (cached) {
                matchedSeries = cached.match;
                matchedIssue = await findMetronIssue(
                  {
                    seriesExternalId: cached.id,
                    seriesTitle: s.title,
                    seriesYear: cached.year ?? seriesStartYear,
                    issueNumberText: iss.issueNumberText,
                  },
                  auth,
                  { signal, onRateLimit }
                );
              }
            } catch (err) {
              if (signal.aborted || isAbortError(err)) throw err;
              hadTransientError = true;
              if (err instanceof QuotaExceededError) {
                metronExhausted = true;
                this.status.rateLimitMessage = err.message;
                this.recordError(this.status.currentItem, err.message);
              } else if (err instanceof ProviderHttpError && (err.statusCode === 401 || err.statusCode === 403)) {
                metronExhausted = true;
                this.recordError(this.status.currentItem, `${err.message} (pausing Metron for this run)`);
              } else {
                this.recordError(this.status.currentItem, `Metron: ${(err as Error).message}`);
              }
            }
          }

          if (signal.aborted) break;

          // 2. Comic Vine fallback
          if (!matchedIssue && !cvExhausted && creds.comicVineApiKey) {
            this.status.activeProvider = 'comicvine';
            this.emitStatus();
            try {
              let cached = cvSeriesCache.get(s.id);
              if (cached === undefined) {
                const found = await searchComicVineSeries(s.title, seriesStartYear, creds.comicVineApiKey, {
                  signal,
                  onRateLimit,
                });
                cached = found ? { id: found.externalId, match: found } : null;
                cvSeriesCache.set(s.id, cached);
                if (found && (!currentSeries.externalId || overwrite)) {
                  currentSeries = await this.applySeriesMatch(currentSeries, found, overwrite);
                  seriesUpdatedAny = true;
                }
              }

              if (cached) {
                matchedSeries = matchedSeries ?? cached.match;
                matchedIssue = await findComicVineIssue(
                  {
                    volumeId: cached.id,
                    issueNumberText: iss.issueNumberText,
                  },
                  creds.comicVineApiKey,
                  { signal, onRateLimit }
                );
              }
            } catch (err) {
              if (signal.aborted || isAbortError(err)) throw err;
              hadTransientError = true;
              if (err instanceof QuotaExceededError) {
                cvExhausted = true;
                this.status.rateLimitMessage = err.message;
                this.recordError(this.status.currentItem, err.message);
              } else if (err instanceof ProviderHttpError && (err.statusCode === 401 || err.statusCode === 403)) {
                cvExhausted = true;
                this.recordError(this.status.currentItem, `${err.message} (pausing Comic Vine for this run)`);
              } else {
                this.recordError(this.status.currentItem, `Comic Vine: ${(err as Error).message}`);
              }
            }
          }

          const now = Date.now();
          if (matchedIssue) {
            await this.applyIssueMatch(iss, matchedIssue, matchedSeries, overwrite, now);
            this.status.matchedCount += 1;
            seriesUpdatedAny = true;
          } else if (!hadTransientError) {
            // Cleanly confirmed unmatched with no provider error — stamp so future runs skip it
            await db
              .update(issues)
              .set({ metadataMatchedAt: now, updatedAt: now })
              .where(eq(issues.id, iss.id));
            this.status.unmatchedCount += 1;
          }
          // If hadTransientError (5xx, network error, auth error, quota exhausted):
          // deliberately leave metadataMatchedAt untouched so future runs resume cleanly.

          this.status.processedIssues += 1;
          this.emitStatus();
        }

        if (seriesUpdatedAny) {
          await this.rollupSeriesMetadata(currentSeries.id);
        }

        this.status.processedSeries += 1;
        this.emitStatus();

        if (stoppedByQuota) break;
      }

      this.status.currentItem = null;
      this.status.activeProvider = null;
      if (!stoppedByQuota) {
        this.status.rateLimitMessage = null;
      }
      this.status.finishedAt = Date.now();
      this.status.status = signal.aborted ? 'cancelled' : 'completed';
    } catch (err) {
      this.status.currentItem = null;
      this.status.activeProvider = null;
      this.status.finishedAt = Date.now();
      if (signal.aborted || isAbortError(err)) {
        this.status.rateLimitMessage = null;
        this.status.status = 'cancelled';
      } else {
        this.recordError('metadata', (err as Error).message || 'Unexpected metadata scraper error');
        this.status.status = 'error';
      }
    }
  }

  private async applySeriesMatch(
    existing: SeriesRow,
    match: ScrapedSeriesMatch,
    overwrite: boolean
  ): Promise<SeriesRow> {
    if (existing.metadataLocked) {
      return existing;
    }
    const now = Date.now();
    const nextPublisher = overwrite ? match.publisher ?? existing.publisher : existing.publisher ?? match.publisher;
    const nextSummary = overwrite ? match.summary ?? existing.summary : existing.summary ?? match.summary;
    const nextStartYear = overwrite ? match.startYear ?? existing.startYear : existing.startYear ?? match.startYear;
    const nextRelease = overwrite ? match.releaseDate ?? existing.releaseDate : existing.releaseDate ?? match.releaseDate;

    const [updated] = await db
      .update(series)
      .set({
        externalSource: match.provider,
        externalId: match.externalId,
        publisher: nextPublisher,
        summary: nextSummary,
        startYear: nextStartYear,
        releaseDate: nextRelease,
        metadataUpdatedAt: now,
        metadataMatchedAt: now,
        updatedAt: now,
      })
      .where(eq(series.id, existing.id))
      .returning();

    return updated ?? existing;
  }

  private async applyIssueMatch(
    existing: LightweightIssue,
    match: ScrapedIssueMatch,
    matchedSeries: ScrapedSeriesMatch | null,
    overwrite: boolean,
    now: number
  ): Promise<void> {
    const pick = <T>(cur: T | null, incoming: T | null): T | null =>
      overwrite ? incoming ?? cur : cur ?? incoming;

    // Preserve ComicInfo.xml title unless overwrite is explicitly requested
    const nextTitle = overwrite
      ? match.title ?? existing.title
      : existing.hasComicInfo
        ? existing.title
        : match.title ?? existing.title;

    const existingChars = parseTagsJson(existing.characters);
    const existingTeams = parseTagsJson(existing.teams);
    const existingArcs = parseTagsJson(existing.storyArcs);

    const mergeArr = (cur: string[], incoming: string[]) =>
      overwrite
        ? JSON.stringify(incoming.length > 0 ? dedupeStringList(incoming) : cur)
        : JSON.stringify(dedupeStringList([...cur, ...incoming]));

    await db
      .update(issues)
      .set({
        title: nextTitle,
        summary: pick(existing.summary, match.summary),
        writer: pick(existing.writer, match.writer),
        penciller: pick(existing.penciller, match.penciller),
        publisher: pick(existing.publisher, match.publisher ?? matchedSeries?.publisher ?? null),
        releaseDate: pick(existing.releaseDate, match.releaseDate),
        year: pick(existing.year, match.year),
        characters: mergeArr(existingChars, match.characters),
        teams: mergeArr(existingTeams, match.teams),
        storyArcs: mergeArr(existingArcs, match.storyArcs),
        externalSource: match.provider,
        externalId: match.externalId,
        metadataMatchedAt: now,
        updatedAt: now,
      })
      .where(eq(issues.id, existing.id));
  }

  private async rollupSeriesMetadata(seriesId: string): Promise<void> {
    const [s] = await db.select().from(series).where(eq(series.id, seriesId)).limit(1);
    if (!s || s.metadataLocked) return;

    const sIssues = await db
      .select({
        publisher: issues.publisher,
        summary: issues.summary,
        characters: issues.characters,
        teams: issues.teams,
        storyArcs: issues.storyArcs,
      })
      .from(issues)
      .where(eq(issues.seriesId, seriesId));

    const chars = dedupeStringList([
      ...parseTagsJson(s.characters),
      ...sIssues.flatMap((i) => parseTagsJson(i.characters)),
    ]);
    const teams = dedupeStringList([
      ...parseTagsJson(s.teams),
      ...sIssues.flatMap((i) => parseTagsJson(i.teams)),
    ]);
    const arcs = dedupeStringList([
      ...parseTagsJson(s.storyArcs),
      ...sIssues.flatMap((i) => parseTagsJson(i.storyArcs)),
    ]);

    const publisher = s.publisher ?? sIssues.find((i) => i.publisher)?.publisher ?? null;
    const summary = s.summary ?? sIssues.find((i) => i.summary)?.summary ?? null;
    const now = Date.now();

    await db
      .update(series)
      .set({
        characters: JSON.stringify(chars),
        teams: JSON.stringify(teams),
        storyArcs: JSON.stringify(arcs),
        publisher,
        summary,
        metadataUpdatedAt: now,
        updatedAt: now,
      })
      .where(eq(series.id, seriesId));
  }
}

export const metadataScraperService = new MetadataScraperService();
