import crypto from 'node:crypto';
import { and, count, eq, gte, sql } from 'drizzle-orm';
import { Router } from 'express';
import {
  AdminCreateUserRequestSchema,
  AdminResetPasswordRequestSchema,
  AdminUpdateUserRequestSchema,
  type AdminUserActivityItem,
} from '@seanic-view/shared';
import {
  clearLastActiveCache,
  requireAdmin,
  requireAuth,
  toPublicUser,
} from '../auth/middleware.js';
import { hashPassword } from '../auth/password.js';
import { db } from '../db/index.js';
import { readingProgress, userReadingActivity, users } from '../db/schema.js';
import { getServerLocalDate } from '../utils/dates.js';
import { formatZodError, getParam, HttpError } from '../utils/http.js';

export const adminUsersRouter = Router();

adminUsersRouter.use(requireAuth, requireAdmin);

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

adminUsersRouter.get('/activity', async (_req, res) => {
  const now = Date.now();
  const activeCutoffMs = now - SEVEN_DAYS_MS;
  const cutoff7 = getServerLocalDate(-6);
  const cutoff30 = getServerLocalDate(-29);

  // Strictly allowlisted aggregate queries — never select or return titles,
  // series, bookmarks, ratings, private shelves, reading lists, or password hashes.
  const [userRows, progressRows, activityRows] = await Promise.all([
    db
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        role: users.role,
        themeId: users.themeId,
        isActive: users.isActive,
        createdAt: users.createdAt,
        lastActiveAt: users.lastActiveAt,
        offlineDownloadsCount: users.offlineDownloadsCount,
      })
      .from(users),
    db
      .select({
        userId: readingProgress.userId,
        completed: sql<number>`coalesce(sum(case when ${readingProgress.isCompleted} = 1 then 1 else 0 end), 0)`,
        inProgress: sql<number>`coalesce(sum(case when ${readingProgress.isCompleted} = 0 and ${readingProgress.currentPage} > 0 then 1 else 0 end), 0)`,
      })
      .from(readingProgress)
      .groupBy(readingProgress.userId),
    db
      .select({
        userId: userReadingActivity.userId,
        pages7: sql<number>`coalesce(sum(case when ${userReadingActivity.activityDate} >= ${cutoff7} then ${userReadingActivity.pagesViewed} else 0 end), 0)`,
        pages30: sql<number>`coalesce(sum(${userReadingActivity.pagesViewed}), 0)`,
      })
      .from(userReadingActivity)
      .where(gte(userReadingActivity.activityDate, cutoff30))
      .groupBy(userReadingActivity.userId),
  ]);

  const progressByUser = new Map(
    progressRows.map((r) => [
      r.userId,
      { completed: Number(r.completed ?? 0), inProgress: Number(r.inProgress ?? 0) },
    ])
  );
  const activityByUser = new Map(
    activityRows.map((r) => [
      r.userId,
      { pages7: Number(r.pages7 ?? 0), pages30: Number(r.pages30 ?? 0) },
    ])
  );

  let activeUsersLast7Days = 0;
  let totalPagesReadLast7Days = 0;
  let totalIssuesCompleted = 0;

  const items: AdminUserActivityItem[] = userRows.map((row) => {
    const prog = progressByUser.get(row.id) ?? { completed: 0, inProgress: 0 };
    const act = activityByUser.get(row.id) ?? { pages7: 0, pages30: 0 };
    const lastActiveAt = row.lastActiveAt ?? null;

    if ((lastActiveAt !== null && lastActiveAt >= activeCutoffMs) || act.pages7 > 0) {
      activeUsersLast7Days += 1;
    }
    totalPagesReadLast7Days += act.pages7;
    totalIssuesCompleted += prog.completed;

    return {
      id: row.id,
      username: row.username,
      displayName: row.displayName,
      role: row.role,
      themeId: row.themeId,
      isActive: row.isActive,
      createdAt: row.createdAt,
      lastActiveAt,
      totalIssuesRead: prog.completed,
      inProgressIssuesCount: prog.inProgress,
      pagesReadLast7Days: act.pages7,
      pagesReadLast30Days: act.pages30,
      offlineDownloadsCount: row.offlineDownloadsCount ?? 0,
    };
  });

  // Active admins first, then active members by most recently active, then username
  items.sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    if (a.role !== b.role) return a.role === 'ADMIN' ? -1 : 1;
    const la = a.lastActiveAt ?? -1;
    const lb = b.lastActiveAt ?? -1;
    if (lb !== la) return lb - la;
    return a.username.localeCompare(b.username);
  });

  res.json({
    summary: {
      activeUsersLast7Days,
      totalPagesReadLast7Days,
      totalIssuesCompleted,
      totalUsers: items.length,
    },
    users: items,
  });
});

adminUsersRouter.post('/', async (req, res) => {
  const parsed = AdminCreateUserRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const normalizedUsername = parsed.data.username.toLowerCase();
  const displayName = parsed.data.displayName.trim();
  const passwordHash = hashPassword(parsed.data.password);
  const now = Date.now();
  const id = crypto.randomUUID();

  const created = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, normalizedUsername))
      .limit(1);
    if (existing) {
      throw new HttpError(409, 'That username is already taken');
    }

    const [inserted] = await tx
      .insert(users)
      .values({
        id,
        username: normalizedUsername,
        displayName,
        passwordHash,
        role: parsed.data.role,
        themeId: 'modern-dark',
        isActive: true,
        tokenVersion: 1,
        offlineDownloadsCount: 0,
        lastActiveAt: null,
        createdAt: now,
      })
      .returning();

    if (!inserted) {
      throw new HttpError(500, 'Failed to create user');
    }
    return inserted;
  });

  res.status(201).json({ user: toPublicUser(created) });
});

adminUsersRouter.patch('/:id', async (req, res) => {
  const targetId = getParam(req.params.id, 'id');
  const parsed = AdminUpdateUserRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const actorId = req.user!.id;

  const updated = await db.transaction(async (tx) => {
    const [target] = await tx.select().from(users).where(eq(users.id, targetId)).limit(1);
    if (!target) {
      throw new HttpError(404, 'User not found');
    }

    const nextRole = parsed.data.role ?? target.role;
    const nextIsActive = parsed.data.isActive ?? target.isActive;
    const nextDisplayName =
      parsed.data.displayName !== undefined ? parsed.data.displayName.trim() : target.displayName;

    if (target.id === actorId) {
      if (!nextIsActive) {
        throw new HttpError(400, 'You cannot disable your own account');
      }
      if (nextRole !== 'ADMIN') {
        throw new HttpError(400, 'You cannot demote your own administrator role');
      }
    }

    const losingActiveAdmin =
      target.role === 'ADMIN' && target.isActive && (!nextIsActive || nextRole !== 'ADMIN');
    if (losingActiveAdmin) {
      const [activeAdmins] = await tx
        .select({ total: count() })
        .from(users)
        .where(and(eq(users.role, 'ADMIN'), eq(users.isActive, true)));
      if (Number(activeAdmins?.total ?? 0) <= 1) {
        throw new HttpError(400, 'Cannot disable or demote the last remaining active administrator');
      }
    }

    const [row] = await tx
      .update(users)
      .set({
        displayName: nextDisplayName,
        role: nextRole,
        isActive: nextIsActive,
      })
      .where(eq(users.id, target.id))
      .returning();

    if (!row) {
      throw new HttpError(500, 'Failed to update user');
    }
    return row;
  });

  res.json({ user: toPublicUser(updated) });
});

adminUsersRouter.post('/:id/reset-password', async (req, res) => {
  const targetId = getParam(req.params.id, 'id');
  const parsed = AdminResetPasswordRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const nextHash = hashPassword(parsed.data.newPassword);
  const [updated] = await db
    .update(users)
    .set({
      passwordHash: nextHash,
      tokenVersion: sql`${users.tokenVersion} + 1`,
    })
    .where(eq(users.id, targetId))
    .returning({ id: users.id });

  if (!updated) {
    throw new HttpError(404, 'User not found');
  }

  res.json({ ok: true });
});

adminUsersRouter.delete('/:id', async (req, res) => {
  const targetId = getParam(req.params.id, 'id');
  const actorId = req.user!.id;

  await db.transaction(async (tx) => {
    const [target] = await tx.select().from(users).where(eq(users.id, targetId)).limit(1);
    if (!target) {
      throw new HttpError(404, 'User not found');
    }

    if (target.id === actorId) {
      throw new HttpError(400, 'You cannot delete your own account');
    }

    if (target.role === 'ADMIN' && target.isActive) {
      const [activeAdmins] = await tx
        .select({ total: count() })
        .from(users)
        .where(and(eq(users.role, 'ADMIN'), eq(users.isActive, true)));
      if (Number(activeAdmins?.total ?? 0) <= 1) {
        throw new HttpError(400, 'Cannot delete the last remaining active administrator');
      }
    }

    await tx.delete(users).where(eq(users.id, target.id));
  });

  clearLastActiveCache(targetId);
  res.json({ ok: true, id: targetId });
});
