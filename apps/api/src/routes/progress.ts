import crypto from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { Router } from 'express';
import {
  CreateBookmarkRequestSchema,
  MarkProgressRequestSchema,
  UpdateProgressRequestSchema,
} from '@seanic-view/shared';
import { requireAuth } from '../auth/middleware.js';
import { db } from '../db/index.js';
import { toBookmarkDto, toProgressDto } from '../db/mappers.js';
import { bookmarks, issues, readingProgress, userReadingActivity } from '../db/schema.js';
import { formatZodError, getParam, HttpError } from '../utils/http.js';

export const issueProgressRouter = Router();
export const bookmarksRouter = Router();

issueProgressRouter.use(requireAuth);
bookmarksRouter.use(requireAuth);

function getServerLocalDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function recordReadingActivity(params: {
  userId: string;
  issueId: string;
  activityDate: string;
  pagesDelta: number;
  completedNow: boolean;
}): Promise<void> {
  if (params.pagesDelta <= 0 && !params.completedNow) return;
  const now = Date.now();
  await db
    .insert(userReadingActivity)
    .values({
      id: crypto.randomUUID(),
      userId: params.userId,
      issueId: params.issueId,
      activityDate: params.activityDate,
      pagesViewed: params.pagesDelta,
      completedIssue: params.completedNow,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        userReadingActivity.userId,
        userReadingActivity.issueId,
        userReadingActivity.activityDate,
      ],
      set: {
        pagesViewed: sql`${userReadingActivity.pagesViewed} + ${params.pagesDelta}`,
        completedIssue: params.completedNow ? true : userReadingActivity.completedIssue,
        updatedAt: now,
      },
    });
}

async function requireIssueExists(issueId: string) {
  const [issueRow] = await db
    .select({ id: issues.id, pageCount: issues.pageCount })
    .from(issues)
    .where(eq(issues.id, issueId))
    .limit(1);
  if (!issueRow) {
    throw new HttpError(404, 'Issue not found');
  }
  return issueRow;
}

issueProgressRouter.get('/:id/progress', async (req, res) => {
  const issueId = getParam(req.params.id, 'id');
  await requireIssueExists(issueId);

  const [row] = await db
    .select()
    .from(readingProgress)
    .where(and(eq(readingProgress.userId, req.user!.id), eq(readingProgress.issueId, issueId)))
    .limit(1);

  res.json({ progress: row ? toProgressDto(row) : null });
});

issueProgressRouter.put('/:id/progress', async (req, res) => {
  const issueId = getParam(req.params.id, 'id');
  const parsed = UpdateProgressRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const issueRow = await requireIssueExists(issueId);
  const effectiveTotal = issueRow.pageCount > 0 ? issueRow.pageCount : parsed.data.totalPages;
  const maxPage = effectiveTotal > 0 ? effectiveTotal - 1 : 0;
  const currentPage = Math.max(0, Math.min(maxPage, parsed.data.currentPage));

  const userId = req.user!.id;
  const [existing] = await db
    .select()
    .from(readingProgress)
    .where(and(eq(readingProgress.userId, userId), eq(readingProgress.issueId, issueId)))
    .limit(1);

  const reachedEnd = effectiveTotal > 0 && currentPage >= effectiveTotal - 1;
  const isCompleted = Boolean(existing?.isCompleted || parsed.data.isCompleted || reachedEnd);
  const completedNow = isCompleted && !existing?.isCompleted;

  const pagesDelta =
    parsed.data.pagesViewedDelta !== undefined
      ? parsed.data.pagesViewedDelta
      : existing
        ? currentPage !== existing.currentPage
          ? Math.min(Math.abs(currentPage - existing.currentPage), 2)
          : 0
        : 1;

  const now = Date.now();
  const [saved] = await db
    .insert(readingProgress)
    .values({
      id: existing?.id ?? crypto.randomUUID(),
      userId,
      issueId,
      currentPage,
      totalPages: effectiveTotal,
      isCompleted,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [readingProgress.userId, readingProgress.issueId],
      set: {
        currentPage,
        totalPages: effectiveTotal,
        isCompleted,
        updatedAt: now,
      },
    })
    .returning();

  if (!saved) {
    throw new HttpError(500, 'Failed to save reading progress');
  }

  const activityDate = parsed.data.activityDate ?? getServerLocalDate();
  await recordReadingActivity({
    userId,
    issueId,
    activityDate,
    pagesDelta,
    completedNow,
  });

  res.json({ progress: toProgressDto(saved) });
});

issueProgressRouter.post('/:id/progress/mark', async (req, res) => {
  const issueId = getParam(req.params.id, 'id');
  const parsed = MarkProgressRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const issueRow = await requireIssueExists(issueId);
  const userId = req.user!.id;

  if (!parsed.data.isCompleted) {
    await db
      .delete(readingProgress)
      .where(and(eq(readingProgress.userId, userId), eq(readingProgress.issueId, issueId)));
    res.json({ progress: null });
    return;
  }

  const [existing] = await db
    .select()
    .from(readingProgress)
    .where(and(eq(readingProgress.userId, userId), eq(readingProgress.issueId, issueId)))
    .limit(1);

  const lastPage = Math.max(0, issueRow.pageCount - 1);
  const now = Date.now();
  const [saved] = await db
    .insert(readingProgress)
    .values({
      id: existing?.id ?? crypto.randomUUID(),
      userId,
      issueId,
      currentPage: lastPage,
      totalPages: issueRow.pageCount,
      isCompleted: true,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [readingProgress.userId, readingProgress.issueId],
      set: {
        currentPage: lastPage,
        totalPages: issueRow.pageCount,
        isCompleted: true,
        updatedAt: now,
      },
    })
    .returning();

  if (!saved) {
    throw new HttpError(500, 'Failed to mark issue as read');
  }

  if (!existing?.isCompleted) {
    const activityDate = parsed.data.activityDate ?? getServerLocalDate();
    await recordReadingActivity({
      userId,
      issueId,
      activityDate,
      pagesDelta: 0,
      completedNow: true,
    });
  }

  res.json({ progress: toProgressDto(saved) });
});

issueProgressRouter.get('/:id/bookmarks', async (req, res) => {
  const issueId = getParam(req.params.id, 'id');
  await requireIssueExists(issueId);

  const rows = await db
    .select()
    .from(bookmarks)
    .where(and(eq(bookmarks.userId, req.user!.id), eq(bookmarks.issueId, issueId)))
    .orderBy(asc(bookmarks.pageIndex));

  res.json({ bookmarks: rows.map(toBookmarkDto) });
});

issueProgressRouter.post('/:id/bookmarks', async (req, res) => {
  const issueId = getParam(req.params.id, 'id');
  const parsed = CreateBookmarkRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const issueRow = await requireIssueExists(issueId);
  if (issueRow.pageCount > 0 && parsed.data.pageIndex >= issueRow.pageCount) {
    throw new HttpError(
      400,
      `Page index ${parsed.data.pageIndex} is out of range (0..${issueRow.pageCount - 1})`
    );
  }

  const label = parsed.data.label && parsed.data.label.length > 0 ? parsed.data.label : null;
  const now = Date.now();
  const userId = req.user!.id;

  const [saved] = await db
    .insert(bookmarks)
    .values({
      id: crypto.randomUUID(),
      userId,
      issueId,
      pageIndex: parsed.data.pageIndex,
      label,
      createdAt: now,
    })
    .onConflictDoUpdate({
      target: [bookmarks.userId, bookmarks.issueId, bookmarks.pageIndex],
      set: {
        label,
      },
    })
    .returning();

  if (!saved) {
    throw new HttpError(500, 'Failed to save bookmark');
  }

  res.status(201).json({ bookmark: toBookmarkDto(saved) });
});

bookmarksRouter.delete('/:bookmarkId', async (req, res) => {
  const bookmarkId = getParam(req.params.bookmarkId, 'bookmarkId');
  const [deleted] = await db
    .delete(bookmarks)
    .where(and(eq(bookmarks.id, bookmarkId), eq(bookmarks.userId, req.user!.id)))
    .returning({ id: bookmarks.id });

  if (!deleted) {
    throw new HttpError(404, 'Bookmark not found');
  }

  res.json({ ok: true });
});
