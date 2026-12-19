import { and, count, eq, gte, sql } from 'drizzle-orm';
import { Router } from 'express';
import {
  ChangePasswordRequestSchema,
  UpdateOfflineDownloadsCountRequestSchema,
  UpdateProfileRequestSchema,
  UpdateThemeRequestSchema,
} from '@seanic-view/shared';
import { setSessionCookie, signSessionToken } from '../auth/jwt.js';
import { createRateLimiter, requireAuth, toPublicUser } from '../auth/middleware.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { db } from '../db/index.js';
import {
  readingLists,
  readingProgress,
  userIssueMeta,
  userReadingActivity,
  users,
  userSeriesMeta,
} from '../db/schema.js';
import { getServerLocalDate } from '../utils/dates.js';
import { formatZodError, HttpError } from '../utils/http.js';

export const accountRouter = Router();

accountRouter.use(requireAuth);

const passwordChangeLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: 'Too many password change attempts. Please wait a few minutes and try again.',
});

accountRouter.put('/theme', async (req, res) => {
  const parsed = UpdateThemeRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const [updated] = await db
    .update(users)
    .set({ themeId: parsed.data.themeId })
    .where(eq(users.id, req.user!.id))
    .returning();

  if (!updated) {
    throw new HttpError(404, 'User not found');
  }

  res.json({ user: toPublicUser(updated) });
});

accountRouter.put('/profile', async (req, res) => {
  const parsed = UpdateProfileRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const [updated] = await db
    .update(users)
    .set({ displayName: parsed.data.displayName.trim() })
    .where(eq(users.id, req.user!.id))
    .returning();

  if (!updated) {
    throw new HttpError(404, 'User not found');
  }

  res.json({ user: toPublicUser(updated) });
});

accountRouter.put('/password', passwordChangeLimiter, async (req, res) => {
  const parsed = ChangePasswordRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const userId = req.user!.id;
  const [userRow] = await db
    .select({
      id: users.id,
      role: users.role,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!userRow) {
    throw new HttpError(404, 'User not found');
  }

  if (!verifyPassword(parsed.data.currentPassword, userRow.passwordHash)) {
    throw new HttpError(400, 'Current password is incorrect');
  }

  const nextHash = hashPassword(parsed.data.newPassword);
  const [updated] = await db
    .update(users)
    .set({
      passwordHash: nextHash,
      tokenVersion: sql`${users.tokenVersion} + 1`,
    })
    .where(eq(users.id, userId))
    .returning({
      id: users.id,
      role: users.role,
      tokenVersion: users.tokenVersion,
    });

  if (!updated) {
    throw new HttpError(500, 'Unable to update password');
  }

  // Reissue a fresh cookie for this caller so their current session stays active
  // while any other browser/device holding an older cookie is signed out immediately.
  const freshToken = signSessionToken({
    sub: updated.id,
    role: updated.role,
    tv: updated.tokenVersion,
  });
  setSessionCookie(req, res, freshToken);

  res.json({ ok: true });
});

accountRouter.get('/stats', async (req, res) => {
  const userId = req.user!.id;
  const cutoff7 = getServerLocalDate(-6);
  const cutoff30 = getServerLocalDate(-29);

  const [completedRows, activityRows, favSeriesRows, favIssueRows, listRows] = await Promise.all([
    db
      .select({ total: count() })
      .from(readingProgress)
      .where(and(eq(readingProgress.userId, userId), eq(readingProgress.isCompleted, true))),
    db
      .select({
        pages7: sql<number>`coalesce(sum(case when ${userReadingActivity.activityDate} >= ${cutoff7} then ${userReadingActivity.pagesViewed} else 0 end), 0)`,
        pages30: sql<number>`coalesce(sum(${userReadingActivity.pagesViewed}), 0)`,
      })
      .from(userReadingActivity)
      .where(
        and(
          eq(userReadingActivity.userId, userId),
          gte(userReadingActivity.activityDate, cutoff30)
        )
      ),
    db
      .select({ total: count() })
      .from(userSeriesMeta)
      .where(and(eq(userSeriesMeta.userId, userId), eq(userSeriesMeta.isFavorite, true))),
    db
      .select({ total: count() })
      .from(userIssueMeta)
      .where(and(eq(userIssueMeta.userId, userId), eq(userIssueMeta.isFavorite, true))),
    db
      .select({ total: count() })
      .from(readingLists)
      .where(eq(readingLists.userId, userId)),
  ]);

  res.json({
    totalIssuesCompleted: Number(completedRows[0]?.total ?? 0),
    pagesReadLast7Days: Number(activityRows[0]?.pages7 ?? 0),
    pagesReadLast30Days: Number(activityRows[0]?.pages30 ?? 0),
    totalFavorites:
      Number(favSeriesRows[0]?.total ?? 0) + Number(favIssueRows[0]?.total ?? 0),
    activeReadingListsCount: Number(listRows[0]?.total ?? 0),
  });
});

accountRouter.put('/offline-downloads-count', async (req, res) => {
  const parsed = UpdateOfflineDownloadsCountRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const [updated] = await db
    .update(users)
    .set({ offlineDownloadsCount: parsed.data.count })
    .where(eq(users.id, req.user!.id))
    .returning({ offlineDownloadsCount: users.offlineDownloadsCount });

  if (!updated) {
    throw new HttpError(404, 'User not found');
  }

  res.json({ offlineDownloadsCount: updated.offlineDownloadsCount });
});
