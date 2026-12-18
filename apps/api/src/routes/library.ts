import { and, eq, inArray } from 'drizzle-orm';
import { Router } from 'express';
import {
  LibraryViewModeSchema,
  MediaFilterSchema,
  type FranchiseGroup,
  type LibraryGridItem,
  type MediaType,
  type SeriesResumeState,
} from '@seanic-view/shared';
import { requireAuth } from '../auth/middleware.js';
import { db } from '../db/index.js';
import {
  compareIssues,
  parsePagesJson,
  toIssueDto,
  toProgressDto,
  toSeriesDto,
} from '../db/mappers.js';
import { issues, readingProgress, series } from '../db/schema.js';
import { buildSortTitle } from '../scanner/pathRules.js';
import { getParam, HttpError } from '../utils/http.js';
import { compareNatural } from '../utils/paths.js';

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

libraryRouter.get('/series', async (req, res) => {
  const mediaParam = typeof req.query.mediaType === 'string' ? req.query.mediaType.toUpperCase() : 'ALL';
  const mediaParsed = MediaFilterSchema.safeParse(mediaParam);
  const mediaFilter = mediaParsed.success ? mediaParsed.data : 'ALL';

  const viewParam = typeof req.query.view === 'string' ? req.query.view.toLowerCase() : 'series';
  const viewParsed = LibraryViewModeSchema.safeParse(viewParam);
  const viewMode = viewParsed.success ? viewParsed.data : 'series';

  const query = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const franchiseFilter = typeof req.query.franchise === 'string' ? req.query.franchise.trim() : '';

  const allRows =
    mediaFilter === 'ALL'
      ? await db.select().from(series)
      : await db.select().from(series).where(eq(series.mediaType, mediaFilter));

  const filtered = allRows.filter((row) => {
    if (franchiseFilter) {
      if (!row.franchiseGroup || row.franchiseGroup.toLowerCase() !== franchiseFilter.toLowerCase()) {
        return false;
      }
    }
    if (query) {
      const hay = [row.title, row.franchiseGroup ?? '', row.publisher ?? ''].join(' ').toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  // Sort deterministically by sortTitle with natural numbering
  filtered.sort((a, b) => compareNatural(a.sortTitle, b.sortTitle));

  // Aggregate per-user reading progress for the returned series
  const progressBySeries = new Map<
    string,
    {
      readCount: number;
      inProgressCount: number;
      latestInProgress: { issueId: string; updatedAt: number } | null;
    }
  >();

  if (filtered.length > 0) {
    const seriesIds = filtered.map((r) => r.id);
    const progRows = await db
      .select({
        seriesId: issues.seriesId,
        issueId: readingProgress.issueId,
        isCompleted: readingProgress.isCompleted,
        currentPage: readingProgress.currentPage,
        updatedAt: readingProgress.updatedAt,
      })
      .from(readingProgress)
      .innerJoin(issues, eq(readingProgress.issueId, issues.id))
      .where(and(eq(readingProgress.userId, req.user!.id), inArray(issues.seriesId, seriesIds)));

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
    };
  };

  if (viewMode === 'series' || franchiseFilter) {
    const items: LibraryGridItem[] = filtered.map((row) => ({
      kind: 'series',
      ...enrichSeries(row),
    }));
    res.json({ items, total: items.length });
    return;
  }

  // Franchise view: group series sharing a franchiseGroup; keep standalone series as regular cards
  const groups = new Map<
    string,
    {
      name: string;
      rows: typeof filtered;
      mediaTypes: Set<MediaType>;
      issueCount: number;
      readIssueCount: number;
      inProgressIssueCount: number;
    }
  >();
  const standalones: LibraryGridItem[] = [];

  for (const row of filtered) {
    if (!row.franchiseGroup) {
      standalones.push({ kind: 'series', ...enrichSeries(row) });
      continue;
    }
    const key = row.franchiseGroup.toLowerCase();
    const bucket = groups.get(key) ?? {
      name: row.franchiseGroup,
      rows: [],
      mediaTypes: new Set<MediaType>(),
      issueCount: 0,
      readIssueCount: 0,
      inProgressIssueCount: 0,
    };
    const agg = progressBySeries.get(row.id);
    bucket.rows.push(row);
    bucket.mediaTypes.add(row.mediaType);
    bucket.issueCount += row.issueCount;
    bucket.readIssueCount += agg?.readCount ?? 0;
    bucket.inProgressIssueCount += agg?.inProgressCount ?? 0;
    groups.set(key, bucket);
  }

  const franchiseItems: FranchiseGroup[] = [];
  for (const bucket of groups.values()) {
    const primary =
      bucket.rows.find((r) => r.title.toLowerCase() === bucket.name.toLowerCase() && r.coverIssueId) ??
      bucket.rows.find((r) => r.coverIssueId) ??
      bucket.rows[0];

    franchiseItems.push({
      kind: 'franchise',
      name: bucket.name,
      sortTitle: buildSortTitle(bucket.name),
      seriesCount: bucket.rows.length,
      issueCount: bucket.issueCount,
      coverIssueId: primary?.coverIssueId ?? null,
      mediaTypes: [...bucket.mediaTypes],
      readIssueCount: bucket.readIssueCount,
      inProgressIssueCount: bucket.inProgressIssueCount,
      progressPercent:
        bucket.issueCount > 0
          ? Math.min(100, Math.round((bucket.readIssueCount / bucket.issueCount) * 100))
          : 0,
    });
  }

  const combined: LibraryGridItem[] = [...franchiseItems, ...standalones].sort((a, b) =>
    compareNatural(a.sortTitle, b.sortTitle)
  );

  res.json({ items: combined, total: combined.length });
});

libraryRouter.get('/series/:id', async (req, res) => {
  const id = getParam(req.params.id, 'id');

  const [seriesRow] = await db.select().from(series).where(eq(series.id, id)).limit(1);
  if (!seriesRow) {
    throw new HttpError(404, 'Series not found');
  }

  const issueRows = await db.select().from(issues).where(eq(issues.seriesId, seriesRow.id));
  issueRows.sort(compareIssues);

  const issueIds = issueRows.map((i) => i.id);
  const progressRows =
    issueIds.length > 0
      ? await db
          .select()
          .from(readingProgress)
          .where(and(eq(readingProgress.userId, req.user!.id), inArray(readingProgress.issueId, issueIds)))
      : [];
  const progressMap = new Map(progressRows.map((p) => [p.issueId, toProgressDto(p)]));

  const enrichedIssues = issueRows.map((row) => ({
    ...toIssueDto(row),
    progress: progressMap.get(row.id) ?? null,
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
    },
    issues: enrichedIssues,
    siblingSeries,
    resumeIssueId: resumeIssue?.id ?? null,
    resumeIssueNumberText: resumeIssue?.issueNumberText ?? null,
    resumeState,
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
