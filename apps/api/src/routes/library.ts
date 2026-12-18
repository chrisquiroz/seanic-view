import { and, eq, inArray } from 'drizzle-orm';
import { Router } from 'express';
import {
  LibraryViewModeSchema,
  MediaFilterSchema,
  type FranchiseGroup,
  type LibraryGridItem,
  type MediaType,
} from '@seanic-view/shared';
import { requireAuth } from '../auth/middleware.js';
import { db } from '../db/index.js';
import { compareIssues, parsePagesJson, toIssueDto, toSeriesDto } from '../db/mappers.js';
import { issues, series } from '../db/schema.js';
import { buildSortTitle } from '../scanner/pathRules.js';
import { getParam, HttpError } from '../utils/http.js';
import { compareNatural } from '../utils/paths.js';

export const libraryRouter = Router();

libraryRouter.use(requireAuth);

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

  if (viewMode === 'series' || franchiseFilter) {
    const items: LibraryGridItem[] = filtered.map((row) => ({
      kind: 'series',
      ...toSeriesDto(row),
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
    }
  >();
  const standalones: LibraryGridItem[] = [];

  for (const row of filtered) {
    if (!row.franchiseGroup) {
      standalones.push({ kind: 'series', ...toSeriesDto(row) });
      continue;
    }
    const key = row.franchiseGroup.toLowerCase();
    const bucket = groups.get(key) ?? {
      name: row.franchiseGroup,
      rows: [],
      mediaTypes: new Set<MediaType>(),
      issueCount: 0,
    };
    bucket.rows.push(row);
    bucket.mediaTypes.add(row.mediaType);
    bucket.issueCount += row.issueCount;
    groups.set(key, bucket);
  }

  const franchiseItems: FranchiseGroup[] = [];
  for (const bucket of groups.values()) {
    // Prefer the series whose title matches the franchise name as representative cover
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

  res.json({
    series: toSeriesDto(seriesRow),
    issues: issueRows.map(toIssueDto),
    siblingSeries,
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

  const siblingIssues = await db
    .select({
      id: issues.id,
      issueNumberSort: issues.issueNumberSort,
      volume: issues.volume,
      fileName: issues.fileName,
    })
    .from(issues)
    .where(eq(issues.seriesId, seriesRow.id));
  siblingIssues.sort(compareIssues);

  const currentIdx = siblingIssues.findIndex((i) => i.id === issueRow.id);
  const prevIssueId = currentIdx > 0 ? siblingIssues[currentIdx - 1]?.id ?? null : null;
  const nextIssueId =
    currentIdx >= 0 && currentIdx < siblingIssues.length - 1
      ? siblingIssues[currentIdx + 1]?.id ?? null
      : null;

  res.json({
    issue: toIssueDto(issueRow),
    pages: parsePagesJson(issueRow.pagesJson),
    series: {
      id: seriesRow.id,
      title: seriesRow.title,
      mediaType: seriesRow.mediaType,
      franchiseGroup: seriesRow.franchiseGroup ?? null,
    },
    prevIssueId,
    nextIssueId,
  });
});
