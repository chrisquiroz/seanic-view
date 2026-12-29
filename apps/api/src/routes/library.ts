import { and, eq, gte, inArray, isNotNull, lte, or, sql } from 'drizzle-orm';
import { Router } from 'express';
import {
  LibraryReadStatusFilterSchema,
  LibrarySortOptionSchema,
  LibraryViewModeSchema,
  MediaFilterSchema,
  type FranchiseGroup,
  type FranchiseSummaryOption,
  type LibraryGridItem,
  type LibraryPublisherOption,
  type LibrarySortOption,
  type MediaType,
  type SeriesResumeState,
} from '@seanic-view/shared';
import { requireAuth } from '../auth/middleware.js';
import { db } from '../db/index.js';
import {
  buildFranchiseCoverUrl,
  compareIssues,
  parsePagesJson,
  toIssueDto,
  toProgressDto,
  toSeriesDto,
  toUserIssueMetaDto,
  toUserSeriesMetaDto,
} from '../db/mappers.js';
import {
  franchiseMeta,
  issues,
  readingProgress,
  series,
  userIssueMeta,
  userSeriesMeta,
  type FranchiseMetaRow,
  type SeriesRow,
} from '../db/schema.js';
import { buildSortTitle } from '../scanner/pathRules.js';
import { normalizeFranchiseKey } from '../services/customCoverService.js';
import { getParam, HttpError } from '../utils/http.js';
import { compareNatural } from '../utils/paths.js';
import { LIGHT_ISSUE_SELECT } from './home.js';

export const libraryRouter = Router();

libraryRouter.use(requireAuth);

export async function findSiblingIssueNavigation(seriesId: string, issueId: string): Promise<{
  prevIssueId: string | null;
  nextIssueId: string | null;
}> {
  const siblingIssues = await db
    .select({
      id: issues.id,
      issueNumberSort: issues.issueNumberSort,
      volume: issues.volume,
      fileName: issues.fileName,
    })
    .from(issues)
    .where(eq(issues.seriesId, seriesId));
  siblingIssues.sort(compareIssues);

  const currentIdx = siblingIssues.findIndex((i) => i.id === issueId);
  return {
    prevIssueId: currentIdx > 0 ? siblingIssues[currentIdx - 1]?.id ?? null : null,
    nextIssueId:
      currentIdx >= 0 && currentIdx < siblingIssues.length - 1
        ? siblingIssues[currentIdx + 1]?.id ?? null
        : null,
  };
}

function escapeSqlLike(input: string): string {
  return input.replace(/[\\%_]/g, '\\$&');
}

export function buildFranchiseSummaryOptions(
  seriesRows: SeriesRow[],
  metaRows: FranchiseMetaRow[]
): FranchiseSummaryOption[] {
  const metaByKey = new Map(metaRows.map((m) => [normalizeFranchiseKey(m.franchiseKey), m]));

  const buckets = new Map<
    string,
    {
      name: string;
      rows: SeriesRow[];
      mediaTypes: Set<MediaType>;
      issueCount: number;
    }
  >();

  for (const row of seriesRows) {
    const trimmed = row.franchiseGroup?.trim();
    if (!trimmed) continue;
    const key = normalizeFranchiseKey(trimmed);
    const bucket = buckets.get(key) ?? {
      name: metaByKey.get(key)?.displayName?.trim() || trimmed,
      rows: [],
      mediaTypes: new Set<MediaType>(),
      issueCount: 0,
    };
    bucket.rows.push(row);
    bucket.mediaTypes.add(row.mediaType);
    bucket.issueCount += row.issueCount;
    buckets.set(key, bucket);
  }

  const results: FranchiseSummaryOption[] = [];
  for (const [key, bucket] of buckets.entries()) {
    const meta = metaByKey.get(key);
    const primary =
      bucket.rows.find((r) => r.title.trim().toLowerCase() === key && r.coverIssueId) ??
      bucket.rows.find((r) => r.coverIssueId) ??
      bucket.rows[0];
    const { customCoverUrl, customCoverUpdatedAt } = buildFranchiseCoverUrl(
      bucket.name,
      meta?.customCoverPath ?? null,
      meta?.updatedAt ?? 0
    );

    results.push({
      name: bucket.name,
      franchiseKey: key,
      seriesCount: bucket.rows.length,
      issueCount: bucket.issueCount,
      coverIssueId: primary?.coverIssueId ?? null,
      mediaTypes: [...bucket.mediaTypes],
      description: meta?.description ?? null,
      customCoverUrl,
      customCoverUpdatedAt,
    });
  }

  results.sort((a, b) => compareNatural(a.name, b.name));
  return results;
}

function parseOptionalYear(raw: unknown): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^\d{4}$/.test(trimmed)) return null;
  const n = Number.parseInt(trimmed, 10);
  return n >= 1800 && n <= 2150 ? n : null;
}

function parseLibrarySort(raw: unknown): LibrarySortOption {
  if (typeof raw !== 'string') return 'title-asc';
  const lowered = raw.trim().toLowerCase();
  if (lowered === 'title') return 'title-asc';
  const parsed = LibrarySortOptionSchema.safeParse(lowered);
  return parsed.success ? parsed.data : 'title-asc';
}

function compareNullableYears(
  a: number | null | undefined,
  b: number | null | undefined,
  direction: 'asc' | 'desc'
): number {
  const hasA = typeof a === 'number' && Number.isFinite(a);
  const hasB = typeof b === 'number' && Number.isFinite(b);
  if (hasA && hasB) {
    return direction === 'desc' ? b - a : a - b;
  }
  if (hasA) return -1;
  if (hasB) return 1;
  return 0;
}

function sortGridItems(items: LibraryGridItem[], sort: LibrarySortOption): LibraryGridItem[] {
  return items.sort((a, b) => {
    if (sort === 'title-desc') {
      return compareNatural(b.sortTitle, a.sortTitle);
    }
    if (sort === 'year-desc') {
      return (
        compareNullableYears(a.startYear, b.startYear, 'desc') ||
        compareNatural(a.sortTitle, b.sortTitle)
      );
    }
    if (sort === 'year-asc') {
      return (
        compareNullableYears(a.startYear, b.startYear, 'asc') ||
        compareNatural(a.sortTitle, b.sortTitle)
      );
    }
    if (sort === 'recent') {
      return (b.createdAt ?? 0) - (a.createdAt ?? 0) || compareNatural(a.sortTitle, b.sortTitle);
    }
    if (sort === 'issues-desc') {
      return b.issueCount - a.issueCount || compareNatural(a.sortTitle, b.sortTitle);
    }
    return compareNatural(a.sortTitle, b.sortTitle);
  });
}

libraryRouter.get('/franchises', async (req, res) => {
  const mediaParam = typeof req.query.mediaType === 'string' ? req.query.mediaType.toUpperCase() : 'ALL';
  const mediaParsed = MediaFilterSchema.safeParse(mediaParam);
  const mediaFilter = mediaParsed.success ? mediaParsed.data : 'ALL';

  const [seriesRows, metaRows] = await Promise.all([
    mediaFilter === 'ALL'
      ? db.select().from(series)
      : db.select().from(series).where(eq(series.mediaType, mediaFilter)),
    db.select().from(franchiseMeta),
  ]);

  const franchises = buildFranchiseSummaryOptions(seriesRows, metaRows);
  res.json({ franchises });
});

libraryRouter.get('/filters', async (req, res) => {
  const mediaParam =
    typeof req.query.mediaType === 'string'
      ? req.query.mediaType.toUpperCase()
      : typeof req.query.media === 'string'
        ? req.query.media.toUpperCase()
        : 'ALL';
  const mediaParsed = MediaFilterSchema.safeParse(mediaParam);
  const mediaFilter = mediaParsed.success ? mediaParsed.data : 'ALL';
  const franchiseFilter = typeof req.query.franchise === 'string' ? req.query.franchise.trim() : '';

  const [seriesRows, metaRows] = await Promise.all([
    mediaFilter === 'ALL'
      ? db.select().from(series)
      : db.select().from(series).where(eq(series.mediaType, mediaFilter)),
    db.select().from(franchiseMeta),
  ]);

  const franchises = buildFranchiseSummaryOptions(seriesRows, metaRows);

  // When `franchise` is provided, scope publishers & year range strictly to series in that franchise
  const scopedSeriesRows = franchiseFilter
    ? (() => {
        const fKey = normalizeFranchiseKey(franchiseFilter);
        return seriesRows.filter(
          (row) => row.franchiseGroup && normalizeFranchiseKey(row.franchiseGroup) === fKey
        );
      })()
    : seriesRows;

  // Merge distinct publishers case-insensitively while preserving canonical display casing
  const pubBuckets = new Map<string, { name: string; count: number }>();
  const yearSet = new Set<number>();

  for (const row of scopedSeriesRows) {
    const pub = row.publisher?.trim();
    if (pub) {
      const key = pub.toLowerCase();
      const existing = pubBuckets.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        pubBuckets.set(key, { name: pub, count: 1 });
      }
    }
    if (typeof row.startYear === 'number' && row.startYear >= 1800 && row.startYear <= 2150) {
      yearSet.add(row.startYear);
    }
  }

  // Lean projection on issues.year (never loading pages_json) for complete year coverage
  if (scopedSeriesRows.length > 0) {
    const seriesIds = scopedSeriesRows.map((r) => r.id);
    const issueYearRows = await db
      .selectDistinct({ year: issues.year })
      .from(issues)
      .where(and(inArray(issues.seriesId, seriesIds), isNotNull(issues.year)));
    for (const r of issueYearRows) {
      if (typeof r.year === 'number' && r.year >= 1800 && r.year <= 2150) {
        yearSet.add(r.year);
      }
    }
  }

  const publishers: LibraryPublisherOption[] = [...pubBuckets.values()].sort((a, b) =>
    compareNatural(a.name, b.name)
  );
  const years = [...yearSet].sort((a, b) => b - a);
  const maxYear = years.length > 0 ? years[0]! : null;
  const minYear = years.length > 0 ? years[years.length - 1]! : null;

  res.json({
    publishers,
    years,
    minYear,
    maxYear,
    franchises,
  });
});

libraryRouter.get('/series', async (req, res) => {
  const mediaParam = typeof req.query.mediaType === 'string' ? req.query.mediaType.toUpperCase() : 'ALL';
  const mediaParsed = MediaFilterSchema.safeParse(mediaParam);
  const mediaFilter = mediaParsed.success ? mediaParsed.data : 'ALL';

  const viewParam = typeof req.query.view === 'string' ? req.query.view.toLowerCase() : 'series';
  const viewParsed = LibraryViewModeSchema.safeParse(viewParam);
  const viewMode = viewParsed.success ? viewParsed.data : 'series';

  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const franchiseFilter = typeof req.query.franchise === 'string' ? req.query.franchise.trim() : '';
  const publisherFilter = typeof req.query.publisher === 'string' ? req.query.publisher.trim() : '';
  const rawYearFrom = parseOptionalYear(req.query.yearFrom);
  const rawYearTo = parseOptionalYear(req.query.yearTo);
  const yearFrom =
    rawYearFrom !== null && rawYearTo !== null ? Math.min(rawYearFrom, rawYearTo) : rawYearFrom;
  const yearTo =
    rawYearFrom !== null && rawYearTo !== null ? Math.max(rawYearFrom, rawYearTo) : rawYearTo;

  const statusParam = typeof req.query.status === 'string' ? req.query.status.toLowerCase() : 'all';
  const statusParsed = LibraryReadStatusFilterSchema.safeParse(statusParam);
  const statusFilter = statusParsed.success ? statusParsed.data : 'all';

  const sortOption = parseLibrarySort(req.query.sort);

  let filtered;
  if (query.length > 0) {
    const pattern = `%${escapeSqlLike(query.toLowerCase())}%`;
    const issueMatches = await db
      .selectDistinct({ seriesId: issues.seriesId })
      .from(issues)
      .where(
        or(
          sql`lower(${issues.title}) LIKE ${pattern} ESCAPE '\\'`,
          sql`lower(coalesce(${issues.writer}, '')) LIKE ${pattern} ESCAPE '\\'`,
          sql`lower(coalesce(${issues.penciller}, '')) LIKE ${pattern} ESCAPE '\\'`,
          sql`lower(coalesce(${issues.publisher}, '')) LIKE ${pattern} ESCAPE '\\'`,
          sql`lower(coalesce(${issues.characters}, '')) LIKE ${pattern} ESCAPE '\\'`,
          sql`lower(coalesce(${issues.teams}, '')) LIKE ${pattern} ESCAPE '\\'`,
          sql`lower(coalesce(${issues.storyArcs}, '')) LIKE ${pattern} ESCAPE '\\'`,
          sql`lower(coalesce(${issues.tags}, '')) LIKE ${pattern} ESCAPE '\\'`
        )
      );
    const matchedSeriesIdsFromIssues = issueMatches.map((r) => r.seriesId);

    const seriesMatchCond = or(
      sql`lower(${series.title}) LIKE ${pattern} ESCAPE '\\'`,
      sql`lower(coalesce(${series.franchiseGroup}, '')) LIKE ${pattern} ESCAPE '\\'`,
      sql`lower(coalesce(${series.publisher}, '')) LIKE ${pattern} ESCAPE '\\'`,
      sql`lower(coalesce(${series.characters}, '')) LIKE ${pattern} ESCAPE '\\'`,
      sql`lower(coalesce(${series.teams}, '')) LIKE ${pattern} ESCAPE '\\'`,
      sql`lower(coalesce(${series.storyArcs}, '')) LIKE ${pattern} ESCAPE '\\'`,
      ...(matchedSeriesIdsFromIssues.length > 0 ? [inArray(series.id, matchedSeriesIdsFromIssues)] : [])
    );

    const whereCond =
      mediaFilter === 'ALL' ? seriesMatchCond : and(eq(series.mediaType, mediaFilter), seriesMatchCond);
    filtered = await db.select().from(series).where(whereCond);
  } else {
    filtered =
      mediaFilter === 'ALL'
        ? await db.select().from(series)
        : await db.select().from(series).where(eq(series.mediaType, mediaFilter));
  }

  if (franchiseFilter) {
    const fKey = normalizeFranchiseKey(franchiseFilter);
    filtered = filtered.filter(
      (row) => row.franchiseGroup && normalizeFranchiseKey(row.franchiseGroup) === fKey
    );
  }

  if (publisherFilter) {
    const pKey = publisherFilter.toLowerCase();
    filtered = filtered.filter((row) => (row.publisher?.trim().toLowerCase() ?? '') === pKey);
  }

  if ((yearFrom !== null || yearTo !== null) && filtered.length > 0) {
    // Lean projection strictly on issues.seriesId (never loading pages_json)
    const seriesIds = filtered.map((r) => r.id);
    const yearConditions = [inArray(issues.seriesId, seriesIds), isNotNull(issues.year)];
    if (yearFrom !== null) yearConditions.push(gte(issues.year, yearFrom));
    if (yearTo !== null) yearConditions.push(lte(issues.year, yearTo));

    const issueYearMatches = await db
      .selectDistinct({ seriesId: issues.seriesId })
      .from(issues)
      .where(and(...yearConditions));
    const issueMatchedSeriesSet = new Set(issueYearMatches.map((r) => r.seriesId));

    filtered = filtered.filter((row) => {
      if (issueMatchedSeriesSet.has(row.id)) return true;
      if (typeof row.startYear !== 'number') return false;
      if (yearFrom !== null && row.startYear < yearFrom) return false;
      if (yearTo !== null && row.startYear > yearTo) return false;
      return true;
    });
  }

  // Aggregate per-user reading progress & userMeta for the returned series
  const progressBySeries = new Map<
    string,
    {
      readCount: number;
      inProgressCount: number;
      latestInProgress: { issueId: string; updatedAt: number } | null;
    }
  >();
  const seriesMetaMap = new Map<string, ReturnType<typeof toUserSeriesMetaDto>>();

  if (filtered.length > 0) {
    const seriesIds = filtered.map((r) => r.id);
    const [progRows, metaRows] = await Promise.all([
      db
        .select({
          seriesId: issues.seriesId,
          issueId: readingProgress.issueId,
          isCompleted: readingProgress.isCompleted,
          currentPage: readingProgress.currentPage,
          updatedAt: readingProgress.updatedAt,
        })
        .from(readingProgress)
        .innerJoin(issues, eq(readingProgress.issueId, issues.id))
        .where(and(eq(readingProgress.userId, req.user!.id), inArray(issues.seriesId, seriesIds))),
      db
        .select()
        .from(userSeriesMeta)
        .where(and(eq(userSeriesMeta.userId, req.user!.id), inArray(userSeriesMeta.seriesId, seriesIds))),
    ]);

    for (const p of progRows) {
      const agg = progressBySeries.get(p.seriesId) ?? {
        readCount: 0,
        inProgressCount: 0,
        latestInProgress: null,
      };
      if (p.isCompleted) {
        agg.readCount += 1;
      } else if (p.currentPage >= 0) {
        agg.inProgressCount += 1;
        if (!agg.latestInProgress || p.updatedAt > agg.latestInProgress.updatedAt) {
          agg.latestInProgress = { issueId: p.issueId, updatedAt: p.updatedAt };
        }
      }
      progressBySeries.set(p.seriesId, agg);
    }

    for (const m of metaRows) {
      seriesMetaMap.set(m.seriesId, toUserSeriesMetaDto(m));
    }
  }

  if (statusFilter !== 'all') {
    filtered = filtered.filter((row) => {
      const agg = progressBySeries.get(row.id);
      const readCount = agg?.readCount ?? 0;
      const inProgCount = agg?.inProgressCount ?? 0;
      const isCompleted = row.issueCount > 0 && readCount >= row.issueCount;
      const isUnread = readCount === 0 && inProgCount === 0;
      if (statusFilter === 'completed') return isCompleted;
      if (statusFilter === 'unread') return isUnread;
      return !isCompleted && !isUnread; // in-progress
    });
  }

  const enrichSeries = (row: (typeof filtered)[number]) => {
    const dto = toSeriesDto(row);
    const agg = progressBySeries.get(row.id);
    const readIssueCount = agg?.readCount ?? 0;
    const inProgressIssueCount = agg?.inProgressCount ?? 0;
    const progressPercent =
      row.issueCount > 0 ? Math.min(100, Math.round((readIssueCount / row.issueCount) * 100)) : 0;
    return {
      ...dto,
      readIssueCount,
      inProgressIssueCount,
      progressPercent,
      resumeIssueId: agg?.latestInProgress?.issueId ?? null,
      userMeta: seriesMetaMap.get(row.id) ?? null,
    };
  };

  const hasNarrowingFilter =
    Boolean(franchiseFilter) ||
    Boolean(publisherFilter) ||
    yearFrom !== null ||
    yearTo !== null ||
    statusFilter !== 'all' ||
    query.length > 0;

  if (viewMode === 'series' || hasNarrowingFilter) {
    const items: LibraryGridItem[] = filtered.map((row) => ({
      kind: 'series',
      ...enrichSeries(row),
    }));
    sortGridItems(items, sortOption);
    res.json({ items, total: items.length });
    return;
  }

  // Franchise view: group series sharing a franchiseGroup; keep standalone series as regular cards
  const metaRows = await db.select().from(franchiseMeta);
  const metaByKey = new Map(metaRows.map((m) => [normalizeFranchiseKey(m.franchiseKey), m]));

  const groups = new Map<
    string,
    {
      key: string;
      name: string;
      rows: typeof filtered;
      mediaTypes: Set<MediaType>;
      issueCount: number;
      readIssueCount: number;
      inProgressIssueCount: number;
      minYear: number | null;
      maxYear: number | null;
      latestCreatedAt: number;
    }
  >();
  const standalones: LibraryGridItem[] = [];

  for (const row of filtered) {
    const trimmedGroup = row.franchiseGroup?.trim();
    if (!trimmedGroup) {
      standalones.push({ kind: 'series', ...enrichSeries(row) });
      continue;
    }
    const key = normalizeFranchiseKey(trimmedGroup);
    const meta = metaByKey.get(key);
    const bucket = groups.get(key) ?? {
      key,
      name: meta?.displayName?.trim() || trimmedGroup,
      rows: [],
      mediaTypes: new Set<MediaType>(),
      issueCount: 0,
      readIssueCount: 0,
      inProgressIssueCount: 0,
      minYear: null,
      maxYear: null,
      latestCreatedAt: 0,
    };
    const agg = progressBySeries.get(row.id);
    bucket.rows.push(row);
    bucket.mediaTypes.add(row.mediaType);
    bucket.issueCount += row.issueCount;
    bucket.readIssueCount += agg?.readCount ?? 0;
    bucket.inProgressIssueCount += agg?.inProgressCount ?? 0;
    if (typeof row.startYear === 'number') {
      bucket.minYear = bucket.minYear === null ? row.startYear : Math.min(bucket.minYear, row.startYear);
      bucket.maxYear = bucket.maxYear === null ? row.startYear : Math.max(bucket.maxYear, row.startYear);
    }
    if (row.createdAt > bucket.latestCreatedAt) {
      bucket.latestCreatedAt = row.createdAt;
    }
    groups.set(key, bucket);
  }

  const franchiseItems: FranchiseGroup[] = [];
  for (const bucket of groups.values()) {
    const meta = metaByKey.get(bucket.key);
    const primary =
      bucket.rows.find((r) => r.title.trim().toLowerCase() === bucket.key && r.coverIssueId) ??
      bucket.rows.find((r) => r.coverIssueId) ??
      bucket.rows[0];
    const { customCoverUrl, customCoverUpdatedAt } = buildFranchiseCoverUrl(
      bucket.name,
      meta?.customCoverPath ?? null,
      meta?.updatedAt ?? 0
    );

    franchiseItems.push({
      kind: 'franchise',
      name: bucket.name,
      sortTitle: buildSortTitle(bucket.name),
      seriesCount: bucket.rows.length,
      issueCount: bucket.issueCount,
      coverIssueId: primary?.coverIssueId ?? null,
      description: meta?.description ?? null,
      customCoverUrl,
      customCoverUpdatedAt,
      mediaTypes: [...bucket.mediaTypes],
      startYear: sortOption === 'year-desc' ? bucket.maxYear : bucket.minYear,
      createdAt: bucket.latestCreatedAt,
      readIssueCount: bucket.readIssueCount,
      inProgressIssueCount: bucket.inProgressIssueCount,
      progressPercent:
        bucket.issueCount > 0
          ? Math.min(100, Math.round((bucket.readIssueCount / bucket.issueCount) * 100))
          : 0,
    });
  }

  const combined: LibraryGridItem[] = sortGridItems([...franchiseItems, ...standalones], sortOption);

  res.json({ items: combined, total: combined.length });
});

libraryRouter.get('/series/:id', async (req, res) => {
  const id = getParam(req.params.id, 'id');

  const [seriesRow] = await db.select().from(series).where(eq(series.id, id)).limit(1);
  if (!seriesRow) {
    throw new HttpError(404, 'Series not found');
  }

  const issueRows = await db.select(LIGHT_ISSUE_SELECT).from(issues).where(eq(issues.seriesId, seriesRow.id));
  issueRows.sort(compareIssues);

  const issueIds = issueRows.map((i) => i.id);
  const [progressRows, seriesMetaRows, issueMetaRows] = await Promise.all([
    issueIds.length > 0
      ? db
          .select()
          .from(readingProgress)
          .where(and(eq(readingProgress.userId, req.user!.id), inArray(readingProgress.issueId, issueIds)))
      : Promise.resolve([]),
    db
      .select()
      .from(userSeriesMeta)
      .where(and(eq(userSeriesMeta.userId, req.user!.id), eq(userSeriesMeta.seriesId, seriesRow.id)))
      .limit(1),
    issueIds.length > 0
      ? db
          .select()
          .from(userIssueMeta)
          .where(and(eq(userIssueMeta.userId, req.user!.id), inArray(userIssueMeta.issueId, issueIds)))
      : Promise.resolve([]),
  ]);
  const progressMap = new Map(progressRows.map((p) => [p.issueId, toProgressDto(p)]));
  const issueMetaMap = new Map(issueMetaRows.map((m) => [m.issueId, toUserIssueMetaDto(m)]));

  const enrichedIssues = issueRows.map((row) => ({
    ...toIssueDto(row),
    progress: progressMap.get(row.id) ?? null,
    userMeta: issueMetaMap.get(row.id) ?? null,
  }));

  let readIssueCount = 0;
  let inProgressIssueCount = 0;
  let latestInProgress: (typeof enrichedIssues)[number] | null = null;
  let firstUnread: (typeof enrichedIssues)[number] | null = null;

  for (const iss of enrichedIssues) {
    if (iss.progress?.isCompleted) {
      readIssueCount += 1;
    } else if (iss.progress) {
      inProgressIssueCount += 1;
      if (!latestInProgress || iss.progress.updatedAt > latestInProgress.progress!.updatedAt) {
        latestInProgress = iss;
      }
      if (!firstUnread) firstUnread = iss;
    } else if (!firstUnread) {
      firstUnread = iss;
    }
  }

  let resumeIssue: (typeof enrichedIssues)[number] | null = null;
  let resumeState: SeriesResumeState = 'start';
  if (latestInProgress) {
    resumeIssue = latestInProgress;
    resumeState = 'continue';
  } else if (readIssueCount > 0 && firstUnread) {
    resumeIssue = firstUnread;
    resumeState = 'continue';
  } else if (enrichedIssues.length > 0 && readIssueCount === enrichedIssues.length) {
    resumeIssue = enrichedIssues[0]!;
    resumeState = 'reread';
  } else if (enrichedIssues.length > 0) {
    resumeIssue = enrichedIssues[0]!;
    resumeState = 'start';
  }

  let siblingSeries: Array<{ id: string; title: string; issueCount: number }> = [];
  if (seriesRow.franchiseGroup) {
    const siblings = await db
      .select({
        id: series.id,
        title: series.title,
        sortTitle: series.sortTitle,
        issueCount: series.issueCount,
      })
      .from(series)
      .where(
        and(
          eq(series.franchiseGroup, seriesRow.franchiseGroup),
          inArray(series.mediaType, [seriesRow.mediaType])
        )
      );

    siblingSeries = siblings
      .filter((s) => s.id !== seriesRow.id)
      .sort((a, b) => compareNatural(a.sortTitle, b.sortTitle))
      .map(({ id: sid, title, issueCount }) => ({ id: sid, title, issueCount }));
  }

  const progressPercent =
    enrichedIssues.length > 0 ? Math.min(100, Math.round((readIssueCount / enrichedIssues.length) * 100)) : 0;

  res.json({
    series: {
      ...toSeriesDto(seriesRow),
      readIssueCount,
      inProgressIssueCount,
      progressPercent,
      resumeIssueId: resumeIssue?.id ?? null,
      userMeta: toUserSeriesMetaDto(seriesMetaRows[0]),
    },
    issues: enrichedIssues,
    siblingSeries,
    resumeIssueId: resumeIssue?.id ?? null,
    resumeIssueNumberText: resumeIssue?.issueNumberText ?? null,
    resumeState,
  });
});

// Must be registered BEFORE /issues/:id
libraryRouter.get('/issues/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const rawLimit = Number.parseInt(String(req.query.limit ?? '25'), 10);
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1 && rawLimit <= 50 ? rawLimit : 25;

  if (!q) {
    res.json({ results: [] });
    return;
  }

  const pattern = `%${escapeSqlLike(q.toLowerCase())}%`;
  const rows = await db
    .select({
      issue: LIGHT_ISSUE_SELECT,
      series: {
        id: series.id,
        title: series.title,
        mediaType: series.mediaType,
        franchiseGroup: series.franchiseGroup,
        publisher: series.publisher,
      },
    })
    .from(issues)
    .innerJoin(series, eq(issues.seriesId, series.id))
    .where(
      or(
        sql`lower(${series.title}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${issues.title}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${issues.fileName}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(coalesce(${issues.issueNumberText}, '')) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${series.title} || ' ' || coalesce(${issues.issueNumberText}, '')) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${series.title} || ' #' || coalesce(${issues.issueNumberText}, '')) LIKE ${pattern} ESCAPE '\\'`
      )
    )
    .limit(limit * 2);

  rows.sort((a, b) => {
    const sCmp = compareNatural(a.series.title, b.series.title);
    if (sCmp !== 0) return sCmp;
    return compareIssues(a.issue, b.issue);
  });

  res.json({
    results: rows.slice(0, limit).map((r) => ({
      issue: toIssueDto(r.issue),
      series: {
        id: r.series.id,
        title: r.series.title,
        mediaType: r.series.mediaType,
        franchiseGroup: r.series.franchiseGroup ?? null,
        publisher: r.series.publisher ?? null,
      },
    })),
  });
});

libraryRouter.get('/issues/:id', async (req, res) => {
  const id = getParam(req.params.id, 'id');

  const [issueRow] = await db.select().from(issues).where(eq(issues.id, id)).limit(1);
  if (!issueRow) {
    throw new HttpError(404, 'Issue not found');
  }

  const [seriesRow] = await db.select().from(series).where(eq(series.id, issueRow.seriesId)).limit(1);
  if (!seriesRow) {
    throw new HttpError(404, 'Parent series not found');
  }

  const nav = await findSiblingIssueNavigation(seriesRow.id, issueRow.id);

  res.json({
    issue: toIssueDto(issueRow),
    pages: parsePagesJson(issueRow.pagesJson),
    series: {
      id: seriesRow.id,
      title: seriesRow.title,
      mediaType: seriesRow.mediaType,
      franchiseGroup: seriesRow.franchiseGroup ?? null,
    },
    prevIssueId: nav.prevIssueId,
    nextIssueId: nav.nextIssueId,
  });
});
