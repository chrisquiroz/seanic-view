import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { Router } from 'express';
import {
  AddShelfItemRequestSchema,
  CreateShelfRequestSchema,
  SmartShelfRulesSchema,
  UpdateShelfRequestSchema,
  UpdateUserIssueMetaRequestSchema,
  UpdateUserSeriesMetaRequestSchema,
  type QuickShelfSummary,
  type ReadingProgress,
  type ShelfEntry,
  type ShelfSummary,
  type SmartShelfReadStatus,
  type SmartShelfRules,
  type UserIssueMeta,
  type UserSeriesMeta,
} from '@seanic-view/shared';
import { requireAuth } from '../auth/middleware.js';
import { db } from '../db/index.js';
import {
  compareIssues,
  parseTagsJson,
  toIssueDto,
  toProgressDto,
  toSeriesDto,
  toUserIssueMetaDto,
  toUserSeriesMetaDto,
  type IssueSummaryRow,
} from '../db/mappers.js';
import {
  issues,
  readingProgress,
  series,
  userCollectionItems,
  userCollections,
  userIssueMeta,
  userSeriesMeta,
  type SeriesRow,
} from '../db/schema.js';
import { formatZodError, getParam, HttpError } from '../utils/http.js';
import { compareNatural } from '../utils/paths.js';
import { LIGHT_ISSUE_SELECT } from './home.js';

export const shelvesRouter = Router();

shelvesRouter.use(requireAuth);

function parseRules(raw: string | null | undefined): SmartShelfRules | null {
  if (!raw) return null;
  try {
    const parsed = SmartShelfRulesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

interface SeriesProgressAgg {
  readCount: number;
  inProgressCount: number;
}

interface SmartEvalContext {
  allSeries: SeriesRow[];
  seriesById: Map<string, SeriesRow>;
  seriesMetaById: Map<string, UserSeriesMeta>;
  issueMetaById: Map<string, UserIssueMeta>;
  progressByIssueId: Map<string, ReadingProgress>;
  progressBySeriesId: Map<string, SeriesProgressAgg>;
  allIssues: IssueSummaryRow[] | null;
  issuesBySeriesId: Map<string, IssueSummaryRow[]> | null;
}

async function buildSmartEvalContext(userId: string, includeIssues: boolean): Promise<SmartEvalContext> {
  const [allSeries, sMetaRows, iMetaRows, progRows] = await Promise.all([
    db.select().from(series),
    db.select().from(userSeriesMeta).where(eq(userSeriesMeta.userId, userId)),
    db.select().from(userIssueMeta).where(eq(userIssueMeta.userId, userId)),
    db
      .select({
        progress: readingProgress,
        seriesId: issues.seriesId,
      })
      .from(readingProgress)
      .innerJoin(issues, eq(readingProgress.issueId, issues.id))
      .where(eq(readingProgress.userId, userId)),
  ]);

  const seriesById = new Map(allSeries.map((s) => [s.id, s]));
  const seriesMetaById = new Map(sMetaRows.map((m) => [m.seriesId, toUserSeriesMetaDto(m)]));
  const issueMetaById = new Map(iMetaRows.map((m) => [m.issueId, toUserIssueMetaDto(m)]));
  const progressByIssueId = new Map<string, ReadingProgress>();
  const progressBySeriesId = new Map<string, SeriesProgressAgg>();

  for (const row of progRows) {
    const dto = toProgressDto(row.progress);
    progressByIssueId.set(dto.issueId, dto);
    const agg = progressBySeriesId.get(row.seriesId) ?? { readCount: 0, inProgressCount: 0 };
    if (dto.isCompleted) agg.readCount += 1;
    else agg.inProgressCount += 1;
    progressBySeriesId.set(row.seriesId, agg);
  }

  let allIssues: IssueSummaryRow[] | null = null;
  let issuesBySeriesId: Map<string, IssueSummaryRow[]> | null = null;

  if (includeIssues) {
    allIssues = await db.select(LIGHT_ISSUE_SELECT).from(issues);
    issuesBySeriesId = new Map();
    for (const iss of allIssues) {
      const list = issuesBySeriesId.get(iss.seriesId) ?? [];
      list.push(iss);
      issuesBySeriesId.set(iss.seriesId, list);
    }
  }

  return {
    allSeries,
    seriesById,
    seriesMetaById,
    issueMetaById,
    progressByIssueId,
    progressBySeriesId,
    allIssues,
    issuesBySeriesId,
  };
}

function getSeriesReadStatus(s: SeriesRow, agg: SeriesProgressAgg | undefined): SmartShelfReadStatus {
  const read = agg?.readCount ?? 0;
  const inProg = agg?.inProgressCount ?? 0;
  if (s.issueCount > 0 && read >= s.issueCount) return 'COMPLETED';
  if (read > 0 || inProg > 0) return 'IN_PROGRESS';
  return 'UNREAD';
}

function getIssueReadStatus(prog: ReadingProgress | undefined): SmartShelfReadStatus {
  if (!prog) return 'UNREAD';
  return prog.isCompleted ? 'COMPLETED' : 'IN_PROGRESS';
}

function issueMatchesText(iss: IssueSummaryRow, qLower: string): boolean {
  const hay = [
    iss.title,
    iss.writer ?? '',
    iss.penciller ?? '',
    iss.publisher ?? '',
    ...parseTagsJson(iss.characters),
    ...parseTagsJson(iss.teams),
    ...parseTagsJson(iss.storyArcs),
    ...parseTagsJson(iss.tags),
  ]
    .join(' ')
    .toLowerCase();
  return hay.includes(qLower);
}

function seriesMatchesText(s: SeriesRow, sIssues: IssueSummaryRow[], qLower: string): boolean {
  const ownHay = [
    s.title,
    s.franchiseGroup ?? '',
    s.publisher ?? '',
    ...parseTagsJson(s.characters),
    ...parseTagsJson(s.teams),
    ...parseTagsJson(s.storyArcs),
  ]
    .join(' ')
    .toLowerCase();
  if (ownHay.includes(qLower)) return true;
  return sIssues.some((iss) => issueMatchesText(iss, qLower));
}

function evaluateSmartShelf(
  rules: SmartShelfRules,
  ctx: SmartEvalContext
): ShelfEntry[] {
  const target = rules.target ?? 'SERIES';
  const pubLower = rules.publisher?.trim().toLowerCase() || '';
  const queryLower = rules.creatorOrCharacterQuery?.trim().toLowerCase() || '';

  if (target === 'ISSUES') {
    const matched: IssueSummaryRow[] = [];
    for (const iss of ctx.allIssues ?? []) {
      const s = ctx.seriesById.get(iss.seriesId);
      if (!s) continue;
      if (rules.mediaType && s.mediaType !== rules.mediaType) continue;
      if (pubLower) {
        const pub = `${iss.publisher ?? ''} ${s.publisher ?? ''}`.toLowerCase();
        if (!pub.includes(pubLower)) continue;
      }
      const effYear = iss.year ?? s.startYear;
      if (rules.yearMin !== null && rules.yearMin !== undefined) {
        if (effYear === null || effYear < rules.yearMin) continue;
      }
      if (rules.yearMax !== null && rules.yearMax !== undefined) {
        if (effYear === null || effYear > rules.yearMax) continue;
      }
      const prog = ctx.progressByIssueId.get(iss.id);
      if (rules.readStatus && getIssueReadStatus(prog) !== rules.readStatus) continue;
      const meta = ctx.issueMetaById.get(iss.id);
      if (rules.favoriteOnly && !meta?.isFavorite) continue;
      if (rules.minRating !== null && rules.minRating !== undefined) {
        if (!meta?.rating || meta.rating < rules.minRating) continue;
      }
      if (queryLower && !issueMatchesText(iss, queryLower)) continue;
      matched.push(iss);
    }

    matched.sort((a, b) => {
      const sa = ctx.seriesById.get(a.seriesId);
      const sb = ctx.seriesById.get(b.seriesId);
      const titleCmp = compareNatural(sa?.sortTitle ?? '', sb?.sortTitle ?? '');
      if (titleCmp !== 0) return titleCmp;
      return compareIssues(a, b);
    });

    return matched.map((iss) => {
      const s = ctx.seriesById.get(iss.seriesId)!;
      return {
        kind: 'issue',
        itemId: null,
        issue: {
          ...toIssueDto(iss),
          progress: ctx.progressByIssueId.get(iss.id) ?? null,
          userMeta: ctx.issueMetaById.get(iss.id) ?? null,
        },
        series: {
          id: s.id,
          title: s.title,
          mediaType: s.mediaType,
          franchiseGroup: s.franchiseGroup ?? null,
          publisher: s.publisher ?? null,
        },
        addedAt: null,
      };
    });
  }

  // Target: SERIES
  const matched: SeriesRow[] = [];
  for (const s of ctx.allSeries) {
    if (rules.mediaType && s.mediaType !== rules.mediaType) continue;
    if (pubLower) {
      if (!(s.publisher ?? '').toLowerCase().includes(pubLower)) continue;
    }
    if (rules.yearMin !== null && rules.yearMin !== undefined) {
      if (s.startYear === null || s.startYear < rules.yearMin) continue;
    }
    if (rules.yearMax !== null && rules.yearMax !== undefined) {
      if (s.startYear === null || s.startYear > rules.yearMax) continue;
    }
    const agg = ctx.progressBySeriesId.get(s.id);
    if (rules.readStatus && getSeriesReadStatus(s, agg) !== rules.readStatus) continue;
    const meta = ctx.seriesMetaById.get(s.id);
    if (rules.favoriteOnly && !meta?.isFavorite) continue;
    if (rules.wantToReadOnly && !meta?.wantToRead) continue;
    if (rules.minRating !== null && rules.minRating !== undefined) {
      if (!meta?.rating || meta.rating < rules.minRating) continue;
    }
    if (queryLower) {
      const sIssues = ctx.issuesBySeriesId?.get(s.id) ?? [];
      if (!seriesMatchesText(s, sIssues, queryLower)) continue;
    }
    matched.push(s);
  }

  matched.sort((a, b) => compareNatural(a.sortTitle, b.sortTitle));

  return matched.map((s) => {
    const agg = ctx.progressBySeriesId.get(s.id);
    const readCount = agg?.readCount ?? 0;
    const inProg = agg?.inProgressCount ?? 0;
    return {
      kind: 'series',
      itemId: null,
      series: {
        ...toSeriesDto(s),
        readIssueCount: readCount,
        inProgressIssueCount: inProg,
        progressPercent: s.issueCount > 0 ? Math.min(100, Math.round((readCount / s.issueCount) * 100)) : 0,
        userMeta: ctx.seriesMetaById.get(s.id) ?? null,
      },
      addedAt: null,
    };
  });
}

function collectMosaicCovers(entries: ShelfEntry[], limit = 4): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const id = entry.kind === 'series' ? entry.series.coverIssueId : entry.issue.id;
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
      if (out.length >= limit) break;
    }
  }
  return out;
}

// --- Per-User Series & Issue Meta (Favorites, Want to Read, Star Ratings) ---

shelvesRouter.get('/series/:id/meta', async (req, res) => {
  const seriesId = getParam(req.params.id, 'id');
  const [exists] = await db.select({ id: series.id }).from(series).where(eq(series.id, seriesId)).limit(1);
  if (!exists) throw new HttpError(404, 'Series not found');

  const [row] = await db
    .select()
    .from(userSeriesMeta)
    .where(and(eq(userSeriesMeta.userId, req.user!.id), eq(userSeriesMeta.seriesId, seriesId)))
    .limit(1);

  res.json({ meta: toUserSeriesMetaDto(row) });
});

shelvesRouter.put('/series/:id/meta', async (req, res) => {
  const seriesId = getParam(req.params.id, 'id');
  const parsed = UpdateUserSeriesMetaRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw new HttpError(400, formatZodError(parsed.error));

  const [exists] = await db.select({ id: series.id }).from(series).where(eq(series.id, seriesId)).limit(1);
  if (!exists) throw new HttpError(404, 'Series not found');

  const userId = req.user!.id;
  const [existing] = await db
    .select()
    .from(userSeriesMeta)
    .where(and(eq(userSeriesMeta.userId, userId), eq(userSeriesMeta.seriesId, seriesId)))
    .limit(1);

  const isFavorite = parsed.data.isFavorite ?? existing?.isFavorite ?? false;
  const wantToRead = parsed.data.wantToRead ?? existing?.wantToRead ?? false;
  const rating = parsed.data.rating !== undefined ? parsed.data.rating : (existing?.rating ?? null);
  const now = Date.now();

  const [saved] = await db
    .insert(userSeriesMeta)
    .values({
      id: existing?.id ?? crypto.randomUUID(),
      userId,
      seriesId,
      isFavorite,
      wantToRead,
      rating,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [userSeriesMeta.userId, userSeriesMeta.seriesId],
      set: { isFavorite, wantToRead, rating, updatedAt: now },
    })
    .returning();

  res.json({ meta: toUserSeriesMetaDto(saved) });
});

shelvesRouter.get('/issues/:id/meta', async (req, res) => {
  const issueId = getParam(req.params.id, 'id');
  const [exists] = await db.select({ id: issues.id }).from(issues).where(eq(issues.id, issueId)).limit(1);
  if (!exists) throw new HttpError(404, 'Issue not found');

  const [row] = await db
    .select()
    .from(userIssueMeta)
    .where(and(eq(userIssueMeta.userId, req.user!.id), eq(userIssueMeta.issueId, issueId)))
    .limit(1);

  res.json({ meta: toUserIssueMetaDto(row) });
});

shelvesRouter.put('/issues/:id/meta', async (req, res) => {
  const issueId = getParam(req.params.id, 'id');
  const parsed = UpdateUserIssueMetaRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw new HttpError(400, formatZodError(parsed.error));

  const [exists] = await db.select({ id: issues.id }).from(issues).where(eq(issues.id, issueId)).limit(1);
  if (!exists) throw new HttpError(404, 'Issue not found');

  const userId = req.user!.id;
  const [existing] = await db
    .select()
    .from(userIssueMeta)
    .where(and(eq(userIssueMeta.userId, userId), eq(userIssueMeta.issueId, issueId)))
    .limit(1);

  const isFavorite = parsed.data.isFavorite ?? existing?.isFavorite ?? false;
  const rating = parsed.data.rating !== undefined ? parsed.data.rating : (existing?.rating ?? null);
  const now = Date.now();

  const [saved] = await db
    .insert(userIssueMeta)
    .values({
      id: existing?.id ?? crypto.randomUUID(),
      userId,
      issueId,
      isFavorite,
      rating,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [userIssueMeta.userId, userIssueMeta.issueId],
      set: { isFavorite, rating, updatedAt: now },
    })
    .returning();

  res.json({ meta: toUserIssueMetaDto(saved) });
});

// --- Shelves Membership Lookup (for "+ Add to Shelf" modal) ---

shelvesRouter.get('/shelves/memberships', async (req, res) => {
  const userId = req.user!.id;
  const seriesId = typeof req.query.seriesId === 'string' && req.query.seriesId.trim() ? req.query.seriesId.trim() : null;
  const issueId = typeof req.query.issueId === 'string' && req.query.issueId.trim() ? req.query.issueId.trim() : null;

  if (Boolean(seriesId) === Boolean(issueId)) {
    throw new HttpError(400, 'Provide exactly one of seriesId or issueId');
  }

  const manualShelves = await db
    .select()
    .from(userCollections)
    .where(and(eq(userCollections.userId, userId), eq(userCollections.type, 'MANUAL')))
    .orderBy(asc(userCollections.name));

  if (manualShelves.length === 0) {
    res.json({ memberships: [] });
    return;
  }

  const shelfIds = manualShelves.map((s) => s.id);
  const matchingItems = await db
    .select()
    .from(userCollectionItems)
    .where(
      and(
        inArray(userCollectionItems.collectionId, shelfIds),
        seriesId ? eq(userCollectionItems.seriesId, seriesId) : eq(userCollectionItems.issueId, issueId!)
      )
    );
  const itemByShelf = new Map(matchingItems.map((i) => [i.collectionId, i.id]));

  res.json({
    memberships: manualShelves.map((s) => {
      const itemId = itemByShelf.get(s.id) ?? null;
      return {
        shelfId: s.id,
        name: s.name,
        contains: itemId !== null,
        itemId,
      };
    }),
  });
});

// --- Built-in Quick Shelves (Favorites & Want to Read) ---

shelvesRouter.get('/shelves/quick/:kind', async (req, res) => {
  const kind = getParam(req.params.kind, 'kind').toLowerCase();
  if (kind !== 'favorites' && kind !== 'want-to-read') {
    throw new HttpError(404, 'Unknown quick shelf');
  }

  const userId = req.user!.id;
  const ctx = await buildSmartEvalContext(userId, kind === 'favorites');
  const entries: ShelfEntry[] = [];

  if (kind === 'favorites') {
    const favSeries = evaluateSmartShelf({ target: 'SERIES', favoriteOnly: true }, ctx);
    const favIssues = evaluateSmartShelf({ target: 'ISSUES', favoriteOnly: true }, ctx);
    entries.push(...favSeries, ...favIssues);
  } else {
    const wtrSeries = evaluateSmartShelf({ target: 'SERIES', wantToReadOnly: true }, ctx);
    entries.push(...wtrSeries);
  }

  const now = Date.now();
  const shelf: ShelfSummary = {
    id: `quick:${kind}`,
    userId,
    name: kind === 'favorites' ? 'Favorites' : 'Want to Read',
    description:
      kind === 'favorites'
        ? 'Series and issues you have marked as favorites.'
        : 'Series queued up on your reading wishlist.',
    type: 'SMART',
    rules: null,
    itemCount: entries.length,
    coverIssueIds: collectMosaicCovers(entries, 4),
    createdAt: now,
    updatedAt: now,
  };

  res.json({ shelf, items: entries });
});

// --- Batched List All User Shelves ---

shelvesRouter.get('/shelves', async (req, res) => {
  const userId = req.user!.id;

  const [collections, sMetaRows, iMetaRows] = await Promise.all([
    db
      .select()
      .from(userCollections)
      .where(eq(userCollections.userId, userId))
      .orderBy(desc(userCollections.updatedAt)),
    db.select().from(userSeriesMeta).where(eq(userSeriesMeta.userId, userId)),
    db
      .select()
      .from(userIssueMeta)
      .where(and(eq(userIssueMeta.userId, userId), eq(userIssueMeta.isFavorite, true))),
  ]);

  const manualCollections = collections.filter((c) => c.type === 'MANUAL');
  const smartCollections = collections.filter((c) => c.type === 'SMART');

  // Batch-load all manual shelf items in one query
  const manualItems =
    manualCollections.length > 0
      ? await db
          .select()
          .from(userCollectionItems)
          .where(inArray(userCollectionItems.collectionId, manualCollections.map((c) => c.id)))
          .orderBy(asc(userCollectionItems.sortOrder), desc(userCollectionItems.addedAt))
      : [];

  const manualItemsByCollection = new Map<string, typeof manualItems>();
  const referencedSeriesIds = new Set<string>();
  for (const item of manualItems) {
    const list = manualItemsByCollection.get(item.collectionId) ?? [];
    list.push(item);
    manualItemsByCollection.set(item.collectionId, list);
    if (item.seriesId) referencedSeriesIds.add(item.seriesId);
  }
  for (const m of sMetaRows) {
    if (m.isFavorite || m.wantToRead) referencedSeriesIds.add(m.seriesId);
  }

  // Batch-load coverIssueId for all referenced series in one query
  const coverBySeriesId = new Map<string, string | null>();
  if (referencedSeriesIds.size > 0) {
    const coverRows = await db
      .select({ id: series.id, coverIssueId: series.coverIssueId })
      .from(series)
      .where(inArray(series.id, [...referencedSeriesIds]));
    for (const r of coverRows) {
      coverBySeriesId.set(r.id, r.coverIssueId ?? null);
    }
  }

  // Shared context for smart shelves (loaded once for all smart shelves)
  let smartCtx: SmartEvalContext | null = null;
  if (smartCollections.length > 0) {
    const parsedSmartRules = smartCollections.map((c) => parseRules(c.rulesJson));
    const needsIssues = parsedSmartRules.some(
      (r) => r && (r.target === 'ISSUES' || Boolean(r.creatorOrCharacterQuery))
    );
    smartCtx = await buildSmartEvalContext(userId, needsIssues);
  }

  const summaries: ShelfSummary[] = collections.map((col) => {
    if (col.type === 'MANUAL') {
      const items = manualItemsByCollection.get(col.id) ?? [];
      const covers: string[] = [];
      const seen = new Set<string>();
      for (const it of items) {
        const cid = it.issueId ?? (it.seriesId ? coverBySeriesId.get(it.seriesId) ?? null : null);
        if (cid && !seen.has(cid)) {
          seen.add(cid);
          covers.push(cid);
          if (covers.length >= 4) break;
        }
      }
      return {
        id: col.id,
        userId: col.userId,
        name: col.name,
        description: col.description ?? null,
        type: 'MANUAL',
        rules: null,
        itemCount: items.length,
        coverIssueIds: covers,
        createdAt: col.createdAt,
        updatedAt: col.updatedAt,
      };
    }

    const rules = parseRules(col.rulesJson) ?? SmartShelfRulesSchema.parse({});
    const entries = smartCtx ? evaluateSmartShelf(rules, smartCtx) : [];
    return {
      id: col.id,
      userId: col.userId,
      name: col.name,
      description: col.description ?? null,
      type: 'SMART',
      rules,
      itemCount: entries.length,
      coverIssueIds: collectMosaicCovers(entries, 4),
      createdAt: col.createdAt,
      updatedAt: col.updatedAt,
    };
  });

  // Quick shelf summaries (Favorites & Want to Read)
  const favCovers: string[] = [];
  const favSeen = new Set<string>();
  const wtrCovers: string[] = [];
  const wtrSeen = new Set<string>();
  let favCount = 0;
  let wtrCount = 0;

  for (const m of sMetaRows) {
    const cid = coverBySeriesId.get(m.seriesId) ?? null;
    if (m.isFavorite) {
      favCount += 1;
      if (cid && !favSeen.has(cid) && favCovers.length < 4) {
        favSeen.add(cid);
        favCovers.push(cid);
      }
    }
    if (m.wantToRead) {
      wtrCount += 1;
      if (cid && !wtrSeen.has(cid) && wtrCovers.length < 4) {
        wtrSeen.add(cid);
        wtrCovers.push(cid);
      }
    }
  }
  for (const m of iMetaRows) {
    favCount += 1;
    if (!favSeen.has(m.issueId) && favCovers.length < 4) {
      favSeen.add(m.issueId);
      favCovers.push(m.issueId);
    }
  }

  const quick: QuickShelfSummary = {
    favoritesCount: favCount,
    favoritesCovers: favCovers,
    wantToReadCount: wtrCount,
    wantToReadCovers: wtrCovers,
  };

  res.json({ shelves: summaries, quick });
});

// --- Create / Get / Update / Delete Shelf ---

shelvesRouter.post('/shelves', async (req, res) => {
  const parsed = CreateShelfRequestSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, formatZodError(parsed.error));

  const now = Date.now();
  const isSmart = parsed.data.type === 'SMART';
  const rules = isSmart ? SmartShelfRulesSchema.parse(parsed.data.rules ?? {}) : null;

  const [created] = await db
    .insert(userCollections)
    .values({
      id: crypto.randomUUID(),
      userId: req.user!.id,
      name: parsed.data.name.trim(),
      description: parsed.data.description?.trim() || null,
      type: parsed.data.type,
      rulesJson: rules ? JSON.stringify(rules) : null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  if (!created) throw new HttpError(500, 'Failed to create shelf');

  res.status(201).json({
    shelf: {
      id: created.id,
      userId: created.userId,
      name: created.name,
      description: created.description ?? null,
      type: created.type,
      rules,
      itemCount: 0,
      coverIssueIds: [],
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    } satisfies ShelfSummary,
  });
});

shelvesRouter.get('/shelves/:id', async (req, res) => {
  const shelfId = getParam(req.params.id, 'id');
  const userId = req.user!.id;

  const [col] = await db
    .select()
    .from(userCollections)
    .where(and(eq(userCollections.id, shelfId), eq(userCollections.userId, userId)))
    .limit(1);

  if (!col) throw new HttpError(404, 'Shelf not found');

  if (col.type === 'SMART') {
    const rules = parseRules(col.rulesJson) ?? SmartShelfRulesSchema.parse({});
    const needsIssues = rules.target === 'ISSUES' || Boolean(rules.creatorOrCharacterQuery);
    const ctx = await buildSmartEvalContext(userId, needsIssues);
    const items = evaluateSmartShelf(rules, ctx);
    const summary: ShelfSummary = {
      id: col.id,
      userId: col.userId,
      name: col.name,
      description: col.description ?? null,
      type: 'SMART',
      rules,
      itemCount: items.length,
      coverIssueIds: collectMosaicCovers(items, 4),
      createdAt: col.createdAt,
      updatedAt: col.updatedAt,
    };
    res.json({ shelf: summary, items });
    return;
  }

  // Manual shelf: batched hydration
  const rawItems = await db
    .select()
    .from(userCollectionItems)
    .where(eq(userCollectionItems.collectionId, col.id))
    .orderBy(asc(userCollectionItems.sortOrder), desc(userCollectionItems.addedAt));

  const seriesIds = [...new Set(rawItems.map((i) => i.seriesId).filter((v): v is string => Boolean(v)))];
  const issueIds = [...new Set(rawItems.map((i) => i.issueId).filter((v): v is string => Boolean(v)))];

  const [issueRows, sMetaRows, iMetaRows] = await Promise.all([
    issueIds.length > 0
      ? db.select(LIGHT_ISSUE_SELECT).from(issues).where(inArray(issues.id, issueIds))
      : Promise.resolve([] as IssueSummaryRow[]),
    seriesIds.length > 0
      ? db
          .select()
          .from(userSeriesMeta)
          .where(and(eq(userSeriesMeta.userId, userId), inArray(userSeriesMeta.seriesId, seriesIds)))
      : Promise.resolve([]),
    issueIds.length > 0
      ? db
          .select()
          .from(userIssueMeta)
          .where(and(eq(userIssueMeta.userId, userId), inArray(userIssueMeta.issueId, issueIds)))
      : Promise.resolve([]),
  ]);

  const allNeededSeriesIds = [...new Set([...seriesIds, ...issueRows.map((i) => i.seriesId)])];
  const seriesRows =
    allNeededSeriesIds.length > 0
      ? await db.select().from(series).where(inArray(series.id, allNeededSeriesIds))
      : [];

  const progRows =
    allNeededSeriesIds.length > 0
      ? await db
          .select({ progress: readingProgress, seriesId: issues.seriesId })
          .from(readingProgress)
          .innerJoin(issues, eq(readingProgress.issueId, issues.id))
          .where(and(eq(readingProgress.userId, userId), inArray(issues.seriesId, allNeededSeriesIds)))
      : [];

  const seriesMap = new Map(seriesRows.map((s) => [s.id, s]));
  const issueMap = new Map(issueRows.map((i) => [i.id, i]));
  const sMetaMap = new Map(sMetaRows.map((m) => [m.seriesId, toUserSeriesMetaDto(m)]));
  const iMetaMap = new Map(iMetaRows.map((m) => [m.issueId, toUserIssueMetaDto(m)]));
  const progByIssue = new Map<string, ReadingProgress>();
  const progBySeries = new Map<string, SeriesProgressAgg>();

  for (const r of progRows) {
    const dto = toProgressDto(r.progress);
    progByIssue.set(dto.issueId, dto);
    const agg = progBySeries.get(r.seriesId) ?? { readCount: 0, inProgressCount: 0 };
    if (dto.isCompleted) agg.readCount += 1;
    else agg.inProgressCount += 1;
    progBySeries.set(r.seriesId, agg);
  }

  const entries: ShelfEntry[] = [];
  for (const raw of rawItems) {
    if (raw.seriesId) {
      const s = seriesMap.get(raw.seriesId);
      if (!s) continue;
      const agg = progBySeries.get(s.id);
      const readCount = agg?.readCount ?? 0;
      entries.push({
        kind: 'series',
        itemId: raw.id,
        series: {
          ...toSeriesDto(s),
          readIssueCount: readCount,
          inProgressIssueCount: agg?.inProgressCount ?? 0,
          progressPercent: s.issueCount > 0 ? Math.min(100, Math.round((readCount / s.issueCount) * 100)) : 0,
          userMeta: sMetaMap.get(s.id) ?? null,
        },
        addedAt: raw.addedAt,
      });
    } else if (raw.issueId) {
      const iss = issueMap.get(raw.issueId);
      const s = iss ? seriesMap.get(iss.seriesId) : undefined;
      if (!iss || !s) continue;
      entries.push({
        kind: 'issue',
        itemId: raw.id,
        issue: {
          ...toIssueDto(iss),
          progress: progByIssue.get(iss.id) ?? null,
          userMeta: iMetaMap.get(iss.id) ?? null,
        },
        series: {
          id: s.id,
          title: s.title,
          mediaType: s.mediaType,
          franchiseGroup: s.franchiseGroup ?? null,
          publisher: s.publisher ?? null,
        },
        addedAt: raw.addedAt,
      });
    }
  }

  const summary: ShelfSummary = {
    id: col.id,
    userId: col.userId,
    name: col.name,
    description: col.description ?? null,
    type: 'MANUAL',
    rules: null,
    itemCount: entries.length,
    coverIssueIds: collectMosaicCovers(entries, 4),
    createdAt: col.createdAt,
    updatedAt: col.updatedAt,
  };

  res.json({ shelf: summary, items: entries });
});

shelvesRouter.put('/shelves/:id', async (req, res) => {
  const shelfId = getParam(req.params.id, 'id');
  const parsed = UpdateShelfRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw new HttpError(400, formatZodError(parsed.error));

  const [existing] = await db
    .select()
    .from(userCollections)
    .where(and(eq(userCollections.id, shelfId), eq(userCollections.userId, req.user!.id)))
    .limit(1);

  if (!existing) throw new HttpError(404, 'Shelf not found');

  const nextName = parsed.data.name?.trim() || existing.name;
  const nextDesc =
    parsed.data.description !== undefined ? parsed.data.description?.trim() || null : existing.description;
  const nextRules =
    existing.type === 'SMART'
      ? parsed.data.rules !== undefined
        ? SmartShelfRulesSchema.parse(parsed.data.rules ?? {})
        : parseRules(existing.rulesJson) ?? SmartShelfRulesSchema.parse({})
      : null;

  const now = Date.now();
  const [updated] = await db
    .update(userCollections)
    .set({
      name: nextName,
      description: nextDesc,
      rulesJson: nextRules ? JSON.stringify(nextRules) : null,
      updatedAt: now,
    })
    .where(eq(userCollections.id, existing.id))
    .returning();

  res.json({
    shelf: {
      id: updated!.id,
      userId: updated!.userId,
      name: updated!.name,
      description: updated!.description ?? null,
      type: updated!.type,
      rules: nextRules,
      itemCount: 0,
      coverIssueIds: [],
      createdAt: updated!.createdAt,
      updatedAt: updated!.updatedAt,
    } satisfies ShelfSummary,
  });
});

shelvesRouter.delete('/shelves/:id', async (req, res) => {
  const shelfId = getParam(req.params.id, 'id');
  const [deleted] = await db
    .delete(userCollections)
    .where(and(eq(userCollections.id, shelfId), eq(userCollections.userId, req.user!.id)))
    .returning({ id: userCollections.id });

  if (!deleted) throw new HttpError(404, 'Shelf not found');
  res.json({ ok: true });
});

// --- Manual Shelf Items ---

shelvesRouter.post('/shelves/:id/items', async (req, res) => {
  const shelfId = getParam(req.params.id, 'id');
  const parsed = AddShelfItemRequestSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, formatZodError(parsed.error));

  const [col] = await db
    .select()
    .from(userCollections)
    .where(and(eq(userCollections.id, shelfId), eq(userCollections.userId, req.user!.id)))
    .limit(1);

  if (!col) throw new HttpError(404, 'Shelf not found');
  if (col.type !== 'MANUAL') {
    throw new HttpError(400, 'Items cannot be manually added to a smart shelf');
  }

  const { seriesId, issueId } = parsed.data;
  if (seriesId) {
    const [exists] = await db.select({ id: series.id }).from(series).where(eq(series.id, seriesId)).limit(1);
    if (!exists) throw new HttpError(404, 'Series not found');
  } else if (issueId) {
    const [exists] = await db.select({ id: issues.id }).from(issues).where(eq(issues.id, issueId)).limit(1);
    if (!exists) throw new HttpError(404, 'Issue not found');
  }

  // Idempotent on duplicate
  const [existingItem] = await db
    .select()
    .from(userCollectionItems)
    .where(
      and(
        eq(userCollectionItems.collectionId, col.id),
        seriesId ? eq(userCollectionItems.seriesId, seriesId) : eq(userCollectionItems.issueId, issueId!)
      )
    )
    .limit(1);

  if (existingItem) {
    res.json({ itemId: existingItem.id, alreadyPresent: true });
    return;
  }

  const now = Date.now();
  const id = crypto.randomUUID();
  await db.insert(userCollectionItems).values({
    id,
    collectionId: col.id,
    seriesId: seriesId ?? null,
    issueId: issueId ?? null,
    sortOrder: 0,
    addedAt: now,
  });
  await db.update(userCollections).set({ updatedAt: now }).where(eq(userCollections.id, col.id));

  res.status(201).json({ itemId: id, alreadyPresent: false });
});

shelvesRouter.delete('/shelves/:id/items/:itemId', async (req, res) => {
  const shelfId = getParam(req.params.id, 'id');
  const itemId = getParam(req.params.itemId, 'itemId');

  const [col] = await db
    .select({ id: userCollections.id })
    .from(userCollections)
    .where(and(eq(userCollections.id, shelfId), eq(userCollections.userId, req.user!.id)))
    .limit(1);

  if (!col) throw new HttpError(404, 'Shelf not found');

  const [deleted] = await db
    .delete(userCollectionItems)
    .where(and(eq(userCollectionItems.id, itemId), eq(userCollectionItems.collectionId, col.id)))
    .returning({ id: userCollectionItems.id });

  if (!deleted) throw new HttpError(404, 'Shelf item not found');

  await db.update(userCollections).set({ updatedAt: Date.now() }).where(eq(userCollections.id, col.id));
  res.json({ ok: true });
});
