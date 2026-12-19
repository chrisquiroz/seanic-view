import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { Router } from 'express';
import {
  MediaTypeSchema,
  type CompactSeriesRef,
  type HomeRecentIssue,
  type OnDeckItem,
  type Series,
} from '@seanic-view/shared';
import { requireAuth } from '../auth/middleware.js';
import { db } from '../db/index.js';
import {
  compareIssues,
  toIssueDto,
  toProgressDto,
  toSeriesDto,
  toUserSeriesMetaDto,
  type IssueSummaryRow,
} from '../db/mappers.js';
import {
  franchiseMeta,
  issues,
  readingLists,
  readingProgress,
  series,
  userSeriesMeta,
} from '../db/schema.js';
import {
  buildRecommendationsForUser,
  type SeriesProgressSnapshot,
} from '../services/recommendationService.js';
import { compareNatural } from '../utils/paths.js';
import { buildFranchiseSummaryOptions } from './library.js';
import { buildListSummaries } from './readingLists.js';

export const homeRouter = Router();

homeRouter.use(requireAuth);

export const LIGHT_ISSUE_SELECT = {
  id: issues.id,
  seriesId: issues.seriesId,
  libraryRootId: issues.libraryRootId,
  filePath: issues.filePath,
  fileName: issues.fileName,
  fileExtension: issues.fileExtension,
  fileSize: issues.fileSize,
  fileMtimeMs: issues.fileMtimeMs,
  title: issues.title,
  issueNumberText: issues.issueNumberText,
  issueNumberSort: issues.issueNumberSort,
  volume: issues.volume,
  year: issues.year,
  pageCount: issues.pageCount,
  coverPath: issues.coverPath,
  coverWidth: issues.coverWidth,
  coverHeight: issues.coverHeight,
  summary: issues.summary,
  writer: issues.writer,
  penciller: issues.penciller,
  publisher: issues.publisher,
  tags: issues.tags,
  characters: issues.characters,
  teams: issues.teams,
  storyArcs: issues.storyArcs,
  releaseDate: issues.releaseDate,
  hasComicInfo: issues.hasComicInfo,
  externalSource: issues.externalSource,
  externalId: issues.externalId,
  metadataMatchedAt: issues.metadataMatchedAt,
  metadataLocked: issues.metadataLocked,
  createdAt: issues.createdAt,
  updatedAt: issues.updatedAt,
};

function toCompactSeries(s: {
  id: string;
  title: string;
  mediaType: 'COMIC' | 'STRIP' | 'MAGAZINE';
  franchiseGroup: string | null;
  publisher: string | null;
}): CompactSeriesRef {
  return {
    id: s.id,
    title: s.title,
    mediaType: s.mediaType,
    franchiseGroup: s.franchiseGroup ?? null,
    publisher: s.publisher ?? null,
  };
}

homeRouter.get('/', async (req, res) => {
  const userId = req.user!.id;

  // 1. Fetch user's reading progress joined with lightweight issue & series rows
  const progressRows = await db
    .select({
      progress: readingProgress,
      issue: LIGHT_ISSUE_SELECT,
      series: {
        id: series.id,
        title: series.title,
        mediaType: series.mediaType,
        franchiseGroup: series.franchiseGroup,
        publisher: series.publisher,
      },
    })
    .from(readingProgress)
    .innerJoin(issues, eq(readingProgress.issueId, issues.id))
    .innerJoin(series, eq(issues.seriesId, series.id))
    .where(eq(readingProgress.userId, userId));

  const progressByIssueId = new Map(progressRows.map((r) => [r.issue.id, toProgressDto(r.progress)]));

  interface SeriesProgressBucket {
    series: CompactSeriesRef;
    latestInProgress: { issue: IssueSummaryRow; progress: ReturnType<typeof toProgressDto>; updatedAt: number } | null;
    completedIssueIds: Set<string>;
    latestCompletedAt: number;
  }

  const bySeries = new Map<string, SeriesProgressBucket>();
  for (const row of progressRows) {
    const bucket = bySeries.get(row.series.id) ?? {
      series: toCompactSeries(row.series),
      latestInProgress: null,
      completedIssueIds: new Set<string>(),
      latestCompletedAt: 0,
    };
    const progDto = toProgressDto(row.progress);
    if (progDto.isCompleted) {
      bucket.completedIssueIds.add(row.issue.id);
      if (progDto.updatedAt > bucket.latestCompletedAt) {
        bucket.latestCompletedAt = progDto.updatedAt;
      }
    } else if (!bucket.latestInProgress || progDto.updatedAt > bucket.latestInProgress.updatedAt) {
      bucket.latestInProgress = { issue: row.issue, progress: progDto, updatedAt: progDto.updatedAt };
    }
    bySeries.set(row.series.id, bucket);
  }

  const onDeck: OnDeckItem[] = [];
  const completedOnlySeriesIds: string[] = [];

  for (const [seriesId, bucket] of bySeries.entries()) {
    if (bucket.latestInProgress) {
      onDeck.push({
        kind: 'in_progress',
        issue: { ...toIssueDto(bucket.latestInProgress.issue), progress: bucket.latestInProgress.progress },
        series: bucket.series,
        progress: bucket.latestInProgress.progress,
        lastActivityAt: bucket.latestInProgress.updatedAt,
      });
    } else if (bucket.completedIssueIds.size > 0) {
      completedOnlySeriesIds.push(seriesId);
    }
  }

  // Batched next-up lookup (zero N+1 queries)
  if (completedOnlySeriesIds.length > 0) {
    const candidateIssues = await db
      .select(LIGHT_ISSUE_SELECT)
      .from(issues)
      .where(inArray(issues.seriesId, completedOnlySeriesIds));

    const issuesBySeriesId = new Map<string, IssueSummaryRow[]>();
    for (const iss of candidateIssues) {
      const list = issuesBySeriesId.get(iss.seriesId) ?? [];
      list.push(iss);
      issuesBySeriesId.set(iss.seriesId, list);
    }

    for (const seriesId of completedOnlySeriesIds) {
      const bucket = bySeries.get(seriesId);
      const list = issuesBySeriesId.get(seriesId);
      if (!bucket || !list || list.length === 0) continue;

      list.sort(compareIssues);
      // Prefer the first uncompleted issue right after the highest completed issue, else earliest unread
      let highestCompletedIdx = -1;
      for (let i = 0; i < list.length; i += 1) {
        if (bucket.completedIssueIds.has(list[i]!.id)) highestCompletedIdx = i;
      }

      let nextUp: IssueSummaryRow | undefined;
      for (let i = highestCompletedIdx + 1; i < list.length; i += 1) {
        if (!bucket.completedIssueIds.has(list[i]!.id)) {
          nextUp = list[i];
          break;
        }
      }
      if (!nextUp) {
        nextUp = list.find((i) => !bucket.completedIssueIds.has(i.id));
      }

      if (nextUp) {
        onDeck.push({
          kind: 'next_up',
          issue: { ...toIssueDto(nextUp), progress: null },
          series: bucket.series,
          progress: null,
          lastActivityAt: bucket.latestCompletedAt,
        });
      }
    }
  }

  onDeck.sort((a, b) => b.lastActivityAt - a.lastActivityAt);
  const topOnDeck = onDeck.slice(0, 16);

  // 2. Batch-fetch remaining dashboard data in parallel (zero N+1 queries)
  const [recentIssueRows, allSeriesRows, allFranchiseMetaRows, allUserSeriesMetaRows, visibleReadingLists] =
    await Promise.all([
      db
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
        .orderBy(desc(issues.createdAt))
        .limit(16),
      db.select().from(series),
      db.select().from(franchiseMeta),
      db.select().from(userSeriesMeta).where(eq(userSeriesMeta.userId, userId)),
      db
        .select()
        .from(readingLists)
        .where(or(eq(readingLists.userId, userId), eq(readingLists.isSharedWithAll, true)))
        .orderBy(desc(readingLists.updatedAt)),
    ]);

  const recentIssues: HomeRecentIssue[] = recentIssueRows.map((row) => {
    const prog = progressByIssueId.get(row.issue.id) ?? null;
    return {
      issue: { ...toIssueDto(row.issue), progress: prog },
      series: toCompactSeries(row.series),
      progress: prog,
    };
  });

  const metaMap = new Map(allUserSeriesMetaRows.map((m) => [m.seriesId, toUserSeriesMetaDto(m)]));
  const progressSnapshotMap = new Map<string, SeriesProgressSnapshot>();
  for (const [sid, bucket] of bySeries.entries()) {
    progressSnapshotMap.set(sid, {
      readIssueCount: bucket.completedIssueIds.size,
      inProgressIssueCount: bucket.latestInProgress ? 1 : 0,
      resumeIssueId: bucket.latestInProgress?.issue.id ?? null,
    });
  }

  const hydrateSeries = (row: (typeof allSeriesRows)[number]): Series => {
    const snap = progressSnapshotMap.get(row.id);
    const readIssueCount = snap?.readIssueCount ?? 0;
    const inProgressIssueCount = snap?.inProgressIssueCount ?? 0;
    const progressPercent =
      row.issueCount > 0 ? Math.min(100, Math.round((readIssueCount / row.issueCount) * 100)) : 0;
    return {
      ...toSeriesDto(row),
      readIssueCount,
      inProgressIssueCount,
      progressPercent,
      resumeIssueId: snap?.resumeIssueId ?? null,
      userMeta: metaMap.get(row.id) ?? null,
    };
  };

  // 3. Recently Added Series
  const recentSeries: Series[] = [...allSeriesRows]
    .sort((a, b) => b.createdAt - a.createdAt || compareNatural(a.sortTitle, b.sortTitle))
    .slice(0, 16)
    .map(hydrateSeries);

  // 4. Personalized Recommendations (local scoring + cold-start fallback)
  const recommended = await buildRecommendationsForUser({
    userId,
    allSeries: allSeriesRows,
    progressBySeriesId: progressSnapshotMap,
    userSeriesMetaById: metaMap,
    limit: 12,
  });

  // 5. Top Franchises showcase (ordered by total issues desc, then series count, then name)
  const franchises = buildFranchiseSummaryOptions(allSeriesRows, allFranchiseMetaRows)
    .sort(
      (a, b) =>
        b.issueCount - a.issueCount ||
        b.seriesCount - a.seriesCount ||
        compareNatural(a.name, b.name)
    )
    .slice(0, 12);

  // 6. Start a New Run (unread series, deduplicated against Recommended when possible)
  const recommendedIds = new Set(recommended.map((r) => r.series.id));
  const allUnread = allSeriesRows
    .filter((s) => {
      if (s.issueCount <= 0) return false;
      const snap = progressSnapshotMap.get(s.id);
      return !snap || (snap.readIssueCount === 0 && snap.inProgressIssueCount === 0);
    })
    .sort((a, b) => {
      const aHasCover = a.coverIssueId || a.customCoverPath ? 1 : 0;
      const bHasCover = b.coverIssueId || b.customCoverPath ? 1 : 0;
      if (bHasCover !== aHasCover) return bHasCover - aHasCover;
      if (b.issueCount !== a.issueCount) return b.issueCount - a.issueCount;
      return b.createdAt - a.createdAt || compareNatural(a.sortTitle, b.sortTitle);
    });
  const distinctUnread = allUnread.filter((s) => !recommendedIds.has(s.id));
  const unreadRuns: Series[] = (distinctUnread.length > 0 ? distinctUnread : allUnread)
    .slice(0, 12)
    .map(hydrateSeries);

  // 7. Active Reading Lists (started & unfinished first, then unstarted, then completed)
  const allListSummaries = await buildListSummaries(visibleReadingLists, userId);
  const activeReadingLists = allListSummaries
    .filter((list) => list.matchedCount > 0)
    .sort((a, b) => {
      const rank = (l: typeof a) => {
        if (l.readCount > 0 && l.readCount < l.matchedCount) return 0; // Active in progress
        if (l.readCount === 0) return 1; // Ready to start
        return 2; // Finished
      };
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return b.updatedAt - a.updatedAt;
    })
    .slice(0, 8);

  res.json({
    onDeck: topOnDeck,
    recommended,
    franchises,
    unreadRuns,
    activeReadingLists,
    recentIssues,
    recentSeries,
  });
});

homeRouter.get('/surprise', async (req, res) => {
  const userId = req.user!.id;
  const rawType = typeof req.query.mediaType === 'string' ? req.query.mediaType.toUpperCase() : 'COMIC';
  const parsed = MediaTypeSchema.safeParse(rawType);
  const mediaType = parsed.success ? parsed.data : 'COMIC';

  const pickQuery = async (preferUnread: boolean) => {
    const baseWhere = preferUnread
      ? and(
          eq(series.mediaType, mediaType),
          sql`NOT EXISTS (
            SELECT 1 FROM reading_progress rp
            WHERE rp.user_id = ${userId} AND rp.issue_id = ${issues.id} AND rp.is_completed = 1
          )`
        )
      : eq(series.mediaType, mediaType);

    const [row] = await db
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
      .where(baseWhere)
      .orderBy(sql`RANDOM()`)
      .limit(1);

    return row ?? null;
  };

  const chosen = (await pickQuery(true)) ?? (await pickQuery(false));
  if (!chosen) {
    res.json({ pick: null });
    return;
  }

  res.json({
    pick: {
      issue: toIssueDto(chosen.issue),
      series: toCompactSeries(chosen.series),
    },
  });
});
