import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray, isNotNull, or } from 'drizzle-orm';
import { Router } from 'express';
import {
  AddReadingListItemRequestSchema,
  CreateReadingListRequestSchema,
  ImportCblRequestSchema,
  LinkReadingListItemRequestSchema,
  ReorderReadingListRequestSchema,
  UpdateReadingListRequestSchema,
  type ReadingListContext,
  type ReadingListItem,
  type ReadingListSummary,
  type User,
} from '@seanic-view/shared';
import { requireAuth } from '../auth/middleware.js';
import { db } from '../db/index.js';
import { toIssueDto, toProgressDto, toUserIssueMetaDto } from '../db/mappers.js';
import {
  issues,
  readingListItems,
  readingLists,
  readingProgress,
  series,
  userIssueMeta,
  users,
  type ReadingListRow,
} from '../db/schema.js';
import {
  buildLocalLibraryMatchIndex,
  matchCblBook,
  parseCblXml,
  rematchMissingReadingListItems,
} from '../services/cblService.js';
import { formatZodError, getParam, HttpError } from '../utils/http.js';
import { LIGHT_ISSUE_SELECT } from './home.js';

export const readingListsRouter = Router();

readingListsRouter.use(requireAuth);

function canViewList(list: ReadingListRow, userId: string): boolean {
  return list.userId === userId || list.isSharedWithAll;
}

function assertCanEditList(list: ReadingListRow | undefined, user: User): ReadingListRow {
  if (!list || !canViewList(list, user.id)) {
    throw new HttpError(404, 'Reading list not found');
  }
  if (list.userId !== user.id) {
    throw new HttpError(403, 'You can only edit your own reading lists');
  }
  return list;
}

function formatIssueLabel(seriesTitle: string, issueNumberText: string | null, issueTitle: string): string {
  if (issueNumberText) {
    return /^(annual|special|extra)\b/i.test(issueNumberText)
      ? `${seriesTitle} ${issueNumberText}`
      : `${seriesTitle} #${issueNumberText}`;
  }
  return issueTitle || seriesTitle;
}

export async function resolveReadingListNavigation(
  listId: string,
  issueId: string,
  userId: string
): Promise<{
  prevIssueId: string | null;
  nextIssueId: string | null;
  readingList: ReadingListContext;
} | null> {
  const [list] = await db.select().from(readingLists).where(eq(readingLists.id, listId)).limit(1);
  if (!list || !canViewList(list, userId)) return null;

  const matchedRows = await db
    .select({
      itemId: readingListItems.id,
      issueId: readingListItems.issueId,
      issueTitle: issues.title,
      issueNumberText: issues.issueNumberText,
      seriesTitle: series.title,
    })
    .from(readingListItems)
    .innerJoin(issues, eq(readingListItems.issueId, issues.id))
    .innerJoin(series, eq(issues.seriesId, series.id))
    .where(
      and(
        eq(readingListItems.readingListId, list.id),
        eq(readingListItems.matchStatus, 'MATCHED'),
        isNotNull(readingListItems.issueId)
      )
    )
    .orderBy(asc(readingListItems.sortOrder), asc(readingListItems.id));

  const idx = matchedRows.findIndex((r) => r.issueId === issueId);
  if (idx < 0) return null;

  const prev = idx > 0 ? matchedRows[idx - 1] : undefined;
  const next = idx < matchedRows.length - 1 ? matchedRows[idx + 1] : undefined;

  return {
    prevIssueId: prev?.issueId ?? null,
    nextIssueId: next?.issueId ?? null,
    readingList: {
      id: list.id,
      name: list.name,
      position: idx + 1,
      totalMatched: matchedRows.length,
      prevLabel: prev ? formatIssueLabel(prev.seriesTitle, prev.issueNumberText, prev.issueTitle) : null,
      nextLabel: next ? formatIssueLabel(next.seriesTitle, next.issueNumberText, next.issueTitle) : null,
    },
  };
}

export async function buildListSummaries(
  rows: ReadingListRow[],
  userId: string
): Promise<ReadingListSummary[]> {
  if (rows.length === 0) return [];

  const listIds = rows.map((r) => r.id);
  const ownerIds = [...new Set(rows.map((r) => r.userId))];

  const [itemRows, ownerRows] = await Promise.all([
    db
      .select({
        readingListId: readingListItems.readingListId,
        issueId: readingListItems.issueId,
        matchStatus: readingListItems.matchStatus,
        sortOrder: readingListItems.sortOrder,
      })
      .from(readingListItems)
      .where(inArray(readingListItems.readingListId, listIds))
      .orderBy(asc(readingListItems.sortOrder), asc(readingListItems.id)),
    db
      .select({ id: users.id, displayName: users.displayName })
      .from(users)
      .where(inArray(users.id, ownerIds)),
  ]);

  const ownerMap = new Map(ownerRows.map((o) => [o.id, o.displayName]));
  const allMatchedIssueIds = [
    ...new Set(
      itemRows
        .filter((i) => i.matchStatus === 'MATCHED' && i.issueId)
        .map((i) => i.issueId!)
    ),
  ];

  const completedIssueIds = new Set<string>();
  const inProgressIssueIds = new Set<string>();
  if (allMatchedIssueIds.length > 0) {
    const progRows = await db
      .select({ issueId: readingProgress.issueId, isCompleted: readingProgress.isCompleted })
      .from(readingProgress)
      .where(
        and(eq(readingProgress.userId, userId), inArray(readingProgress.issueId, allMatchedIssueIds))
      );
    for (const p of progRows) {
      if (p.isCompleted) completedIssueIds.add(p.issueId);
      else inProgressIssueIds.add(p.issueId);
    }
  }

  const itemsByList = new Map<string, typeof itemRows>();
  for (const item of itemRows) {
    const list = itemsByList.get(item.readingListId) ?? [];
    list.push(item);
    itemsByList.set(item.readingListId, list);
  }

  return rows.map((list) => {
    const listItems = itemsByList.get(list.id) ?? [];
    let matchedCount = 0;
    let missingCount = 0;
    let readCount = 0;
    let resumeInProgress: string | null = null;
    let firstUnread: string | null = null;
    let firstMatched: string | null = null;
    const covers: string[] = [];
    const seenCovers = new Set<string>();

    for (const it of listItems) {
      if (it.matchStatus === 'MATCHED' && it.issueId) {
        matchedCount += 1;
        if (!firstMatched) firstMatched = it.issueId;
        if (!seenCovers.has(it.issueId) && covers.length < 4) {
          seenCovers.add(it.issueId);
          covers.push(it.issueId);
        }
        if (completedIssueIds.has(it.issueId)) {
          readCount += 1;
        } else {
          if (!firstUnread) firstUnread = it.issueId;
          if (!resumeInProgress && inProgressIssueIds.has(it.issueId)) {
            resumeInProgress = it.issueId;
          }
        }
      } else {
        missingCount += 1;
      }
    }

    const progressPercent =
      matchedCount > 0 ? Math.min(100, Math.round((readCount / matchedCount) * 100)) : 0;

    return {
      id: list.id,
      userId: list.userId,
      name: list.name,
      description: list.description ?? null,
      isSharedWithAll: list.isSharedWithAll,
      sourceFileName: list.sourceFileName ?? null,
      totalCount: listItems.length,
      matchedCount,
      missingCount,
      readCount,
      progressPercent,
      coverIssueIds: covers,
      isOwner: list.userId === userId,
      ownerDisplayName: ownerMap.get(list.userId) ?? null,
      resumeIssueId: resumeInProgress ?? firstUnread ?? firstMatched,
      createdAt: list.createdAt,
      updatedAt: list.updatedAt,
    };
  });
}

// --- List & Create ---

readingListsRouter.get('/', async (req, res) => {
  const userId = req.user!.id;
  const rows = await db
    .select()
    .from(readingLists)
    .where(or(eq(readingLists.userId, userId), eq(readingLists.isSharedWithAll, true)))
    .orderBy(desc(readingLists.updatedAt));

  const lists = await buildListSummaries(rows, userId);
  res.json({ lists });
});

readingListsRouter.post('/', async (req, res) => {
  const parsed = CreateReadingListRequestSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, formatZodError(parsed.error));

  const user = req.user!;
  if (parsed.data.isSharedWithAll && user.role !== 'ADMIN') {
    throw new HttpError(403, 'Only administrators can share reading lists with all users');
  }

  const now = Date.now();
  const [created] = await db
    .insert(readingLists)
    .values({
      id: crypto.randomUUID(),
      userId: user.id,
      name: parsed.data.name.trim(),
      description: parsed.data.description?.trim() || null,
      isSharedWithAll: user.role === 'ADMIN' ? Boolean(parsed.data.isSharedWithAll) : false,
      sourceFileName: null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  const [summary] = await buildListSummaries([created!], user.id);
  res.status(201).json({ list: summary });
});

// --- Import .cbl ---

readingListsRouter.post('/import-cbl', async (req, res) => {
  const parsed = ImportCblRequestSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, formatZodError(parsed.error));

  const user = req.user!;
  if (parsed.data.isSharedWithAll && user.role !== 'ADMIN') {
    throw new HttpError(403, 'Only administrators can share reading lists with all users');
  }

  let doc;
  try {
    doc = parseCblXml(parsed.data.xml);
  } catch (err) {
    throw new HttpError(400, (err as Error).message);
  }

  const fallbackName = parsed.data.fileName
    ? parsed.data.fileName.replace(/\.cbl$/i, '').trim()
    : '';
  const finalName = parsed.data.name?.trim() || doc.name || fallbackName || 'Imported Reading List';
  const finalDesc =
    parsed.data.description !== undefined
      ? parsed.data.description?.trim() || null
      : doc.description;

  const index = await buildLocalLibraryMatchIndex();
  const now = Date.now();
  const listId = crypto.randomUUID();

  const [created] = await db.transaction(async (tx) => {
    const [insertedList] = await tx
      .insert(readingLists)
      .values({
        id: listId,
        userId: user.id,
        name: finalName.slice(0, 140),
        description: finalDesc ? finalDesc.slice(0, 500) : null,
        isSharedWithAll: user.role === 'ADMIN' ? Boolean(parsed.data.isSharedWithAll) : false,
        sourceFileName: parsed.data.fileName?.trim() || null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const rowsToInsert = doc.books.map((book, idx) => {
      const match = matchCblBook(book, index);
      return {
        id: crypto.randomUUID(),
        readingListId: listId,
        sortOrder: idx,
        issueId: match.issueId,
        cblSeries: book.series,
        cblNumber: book.number,
        cblVolume: book.volume,
        cblYear: book.year,
        cblExternalSource: match.matchedSource,
        cblExternalIssueId: match.matchedExternalId,
        matchStatus: (match.issueId ? 'MATCHED' : 'MISSING') as 'MATCHED' | 'MISSING',
        createdAt: now,
      };
    });

    // Insert in chunks to stay well under SQLite variable limit
    const CHUNK = 100;
    for (let i = 0; i < rowsToInsert.length; i += CHUNK) {
      await tx.insert(readingListItems).values(rowsToInsert.slice(i, i + CHUNK));
    }

    return [insertedList!];
  });

  const [summary] = await buildListSummaries([created], user.id);
  res.status(201).json({ list: summary });
});

// --- Detail, Update, Delete ---

readingListsRouter.get('/:id', async (req, res) => {
  const listId = getParam(req.params.id, 'id');
  const userId = req.user!.id;

  const [list] = await db.select().from(readingLists).where(eq(readingLists.id, listId)).limit(1);
  if (!list || !canViewList(list, userId)) {
    throw new HttpError(404, 'Reading list not found');
  }

  const rawItems = await db
    .select()
    .from(readingListItems)
    .where(eq(readingListItems.readingListId, list.id))
    .orderBy(asc(readingListItems.sortOrder), asc(readingListItems.id));

  const issueIds = [...new Set(rawItems.map((i) => i.issueId).filter((v): v is string => Boolean(v)))];

  const [issueRows, progRows, metaRows] = await Promise.all([
    issueIds.length > 0
      ? db.select(LIGHT_ISSUE_SELECT).from(issues).where(inArray(issues.id, issueIds))
      : Promise.resolve([]),
    issueIds.length > 0
      ? db
          .select()
          .from(readingProgress)
          .where(and(eq(readingProgress.userId, userId), inArray(readingProgress.issueId, issueIds)))
      : Promise.resolve([]),
    issueIds.length > 0
      ? db
          .select()
          .from(userIssueMeta)
          .where(and(eq(userIssueMeta.userId, userId), inArray(userIssueMeta.issueId, issueIds)))
      : Promise.resolve([]),
  ]);

  const seriesIds = [...new Set(issueRows.map((i) => i.seriesId))];
  const seriesRows =
    seriesIds.length > 0
      ? await db
          .select({
            id: series.id,
            title: series.title,
            mediaType: series.mediaType,
            franchiseGroup: series.franchiseGroup,
            publisher: series.publisher,
          })
          .from(series)
          .where(inArray(series.id, seriesIds))
      : [];

  const issueMap = new Map(issueRows.map((i) => [i.id, i]));
  const seriesMap = new Map(seriesRows.map((s) => [s.id, s]));
  const progMap = new Map(progRows.map((p) => [p.issueId, toProgressDto(p)]));
  const metaMap = new Map(metaRows.map((m) => [m.issueId, toUserIssueMetaDto(m)]));

  const items: ReadingListItem[] = rawItems.map((raw) => {
    const iss = raw.issueId ? issueMap.get(raw.issueId) : undefined;
    const ser = iss ? seriesMap.get(iss.seriesId) : undefined;
    const isMatched = Boolean(iss && ser);
    return {
      id: raw.id,
      readingListId: raw.readingListId,
      sortOrder: raw.sortOrder,
      issueId: isMatched ? raw.issueId : null,
      cblSeries: raw.cblSeries ?? null,
      cblNumber: raw.cblNumber ?? null,
      cblVolume: raw.cblVolume ?? null,
      cblYear: raw.cblYear ?? null,
      cblExternalSource: raw.cblExternalSource ?? null,
      cblExternalIssueId: raw.cblExternalIssueId ?? null,
      matchStatus: isMatched ? 'MATCHED' : 'MISSING',
      issue: iss
        ? {
            ...toIssueDto(iss),
            progress: progMap.get(iss.id) ?? null,
            userMeta: metaMap.get(iss.id) ?? null,
          }
        : null,
      series: ser
        ? {
            id: ser.id,
            title: ser.title,
            mediaType: ser.mediaType,
            franchiseGroup: ser.franchiseGroup ?? null,
            publisher: ser.publisher ?? null,
          }
        : null,
      createdAt: raw.createdAt,
    };
  });

  const [summary] = await buildListSummaries([list], userId);
  res.json({ list: summary, items });
});

readingListsRouter.put('/:id', async (req, res) => {
  const listId = getParam(req.params.id, 'id');
  const parsed = UpdateReadingListRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw new HttpError(400, formatZodError(parsed.error));

  const [existing] = await db.select().from(readingLists).where(eq(readingLists.id, listId)).limit(1);
  const owned = assertCanEditList(existing, req.user!);

  if (parsed.data.isSharedWithAll !== undefined && parsed.data.isSharedWithAll && req.user!.role !== 'ADMIN') {
    throw new HttpError(403, 'Only administrators can share reading lists with all users');
  }

  const now = Date.now();
  const [updated] = await db
    .update(readingLists)
    .set({
      name: parsed.data.name?.trim() || owned.name,
      description:
        parsed.data.description !== undefined ? parsed.data.description?.trim() || null : owned.description,
      isSharedWithAll:
        parsed.data.isSharedWithAll !== undefined && req.user!.role === 'ADMIN'
          ? parsed.data.isSharedWithAll
          : owned.isSharedWithAll,
      updatedAt: now,
    })
    .where(eq(readingLists.id, owned.id))
    .returning();

  const [summary] = await buildListSummaries([updated!], req.user!.id);
  res.json({ list: summary });
});

readingListsRouter.delete('/:id', async (req, res) => {
  const listId = getParam(req.params.id, 'id');
  const [existing] = await db.select().from(readingLists).where(eq(readingLists.id, listId)).limit(1);
  const owned = assertCanEditList(existing, req.user!);

  await db.delete(readingLists).where(eq(readingLists.id, owned.id));
  res.json({ ok: true });
});

// --- Items: Add, Link/Swap, Remove, Reorder, Rematch ---

readingListsRouter.post('/:id/items', async (req, res) => {
  const listId = getParam(req.params.id, 'id');
  const parsed = AddReadingListItemRequestSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, formatZodError(parsed.error));

  const [existing] = await db.select().from(readingLists).where(eq(readingLists.id, listId)).limit(1);
  const owned = assertCanEditList(existing, req.user!);

  const [issueRow] = await db
    .select({
      id: issues.id,
      seriesId: issues.seriesId,
      issueNumberText: issues.issueNumberText,
      volume: issues.volume,
      year: issues.year,
    })
    .from(issues)
    .where(eq(issues.id, parsed.data.issueId))
    .limit(1);
  if (!issueRow) throw new HttpError(404, 'Issue not found');

  const [seriesRow] = await db
    .select({ title: series.title })
    .from(series)
    .where(eq(series.id, issueRow.seriesId))
    .limit(1);

  const lastRows = await db
    .select({ sortOrder: readingListItems.sortOrder })
    .from(readingListItems)
    .where(eq(readingListItems.readingListId, owned.id))
    .orderBy(desc(readingListItems.sortOrder))
    .limit(1);
  const nextOrder = (lastRows[0]?.sortOrder ?? -1) + 1;

  const now = Date.now();
  const id = crypto.randomUUID();
  await db.insert(readingListItems).values({
    id,
    readingListId: owned.id,
    sortOrder: nextOrder,
    issueId: issueRow.id,
    cblSeries: seriesRow?.title ?? null,
    cblNumber: issueRow.issueNumberText ?? null,
    cblVolume: issueRow.volume ?? null,
    cblYear: issueRow.year ?? null,
    cblExternalSource: null,
    cblExternalIssueId: null,
    matchStatus: 'MATCHED',
    createdAt: now,
  });
  await db.update(readingLists).set({ updatedAt: now }).where(eq(readingLists.id, owned.id));

  res.status(201).json({ itemId: id });
});

readingListsRouter.patch('/:id/items/:itemId', async (req, res) => {
  const listId = getParam(req.params.id, 'id');
  const itemId = getParam(req.params.itemId, 'itemId');
  const parsed = LinkReadingListItemRequestSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, formatZodError(parsed.error));

  const [existing] = await db.select().from(readingLists).where(eq(readingLists.id, listId)).limit(1);
  const owned = assertCanEditList(existing, req.user!);

  const [item] = await db
    .select()
    .from(readingListItems)
    .where(and(eq(readingListItems.id, itemId), eq(readingListItems.readingListId, owned.id)))
    .limit(1);
  if (!item) throw new HttpError(404, 'Reading list item not found');

  const nextIssueId = parsed.data.issueId;
  if (nextIssueId !== null) {
    const [exists] = await db.select({ id: issues.id }).from(issues).where(eq(issues.id, nextIssueId)).limit(1);
    if (!exists) throw new HttpError(404, 'Selected local issue not found');
  }

  await db
    .update(readingListItems)
    .set({
      issueId: nextIssueId,
      matchStatus: nextIssueId !== null ? 'MATCHED' : 'MISSING',
    })
    .where(eq(readingListItems.id, item.id));
  await db.update(readingLists).set({ updatedAt: Date.now() }).where(eq(readingLists.id, owned.id));

  res.json({ ok: true });
});

readingListsRouter.delete('/:id/items/:itemId', async (req, res) => {
  const listId = getParam(req.params.id, 'id');
  const itemId = getParam(req.params.itemId, 'itemId');

  const [existing] = await db.select().from(readingLists).where(eq(readingLists.id, listId)).limit(1);
  const owned = assertCanEditList(existing, req.user!);

  const [deleted] = await db
    .delete(readingListItems)
    .where(and(eq(readingListItems.id, itemId), eq(readingListItems.readingListId, owned.id)))
    .returning({ id: readingListItems.id });
  if (!deleted) throw new HttpError(404, 'Reading list item not found');

  await db.update(readingLists).set({ updatedAt: Date.now() }).where(eq(readingLists.id, owned.id));
  res.json({ ok: true });
});

readingListsRouter.put('/:id/reorder', async (req, res) => {
  const listId = getParam(req.params.id, 'id');
  const parsed = ReorderReadingListRequestSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, formatZodError(parsed.error));

  const [existing] = await db.select().from(readingLists).where(eq(readingLists.id, listId)).limit(1);
  const owned = assertCanEditList(existing, req.user!);

  const currentItems = await db
    .select({ id: readingListItems.id })
    .from(readingListItems)
    .where(eq(readingListItems.readingListId, owned.id));
  const currentSet = new Set(currentItems.map((i) => i.id));

  const uniqueNew = [...new Set(parsed.data.itemIds)];
  if (uniqueNew.length !== parsed.data.itemIds.length || uniqueNew.some((id) => !currentSet.has(id))) {
    throw new HttpError(400, 'Invalid itemIds list for reorder');
  }
  // Append any omitted IDs at the end so partial reorder calls never lose items
  const finalOrder = [...uniqueNew, ...currentItems.map((i) => i.id).filter((id) => !uniqueNew.includes(id))];

  await db.transaction(async (tx) => {
    for (let i = 0; i < finalOrder.length; i += 1) {
      await tx
        .update(readingListItems)
        .set({ sortOrder: i })
        .where(and(eq(readingListItems.id, finalOrder[i]!), eq(readingListItems.readingListId, owned.id)));
    }
    await tx.update(readingLists).set({ updatedAt: Date.now() }).where(eq(readingLists.id, owned.id));
  });

  res.json({ ok: true });
});

readingListsRouter.post('/:id/rematch', async (req, res) => {
  const listId = getParam(req.params.id, 'id');
  const [existing] = await db.select().from(readingLists).where(eq(readingLists.id, listId)).limit(1);
  const owned = assertCanEditList(existing, req.user!);

  const result = await rematchMissingReadingListItems(owned.id);
  res.json(result);
});
