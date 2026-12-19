import crypto from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import { Router } from 'express';
import { CreateInviteRequestSchema } from '@seanic-view/shared';
import { requireAdmin, requireAuth } from '../auth/middleware.js';
import { generateInviteToken, hashInviteToken } from '../auth/password.js';
import { db } from '../db/index.js';
import { inviteTokens, users } from '../db/schema.js';
import { getPublicBaseUrlSetting } from '../services/settingsService.js';
import { formatZodError, getParam, HttpError } from '../utils/http.js';

export const adminInvitesRouter = Router();

adminInvitesRouter.use(requireAuth, requireAdmin);

adminInvitesRouter.get('/', async (_req, res) => {
  const rows = await db
    .select({
      id: inviteTokens.id,
      label: inviteTokens.label,
      createdByUserId: inviteTokens.createdByUserId,
      usedByUserId: inviteTokens.usedByUserId,
      usedByUsername: users.username,
      usedAt: inviteTokens.usedAt,
      expiresAt: inviteTokens.expiresAt,
      createdAt: inviteTokens.createdAt,
    })
    .from(inviteTokens)
    .leftJoin(users, eq(inviteTokens.usedByUserId, users.id))
    .orderBy(desc(inviteTokens.createdAt));

  res.json({ invites: rows });
});

adminInvitesRouter.post('/', async (req, res) => {
  const parsed = CreateInviteRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const rawToken = generateInviteToken();
  const tokenHash = hashInviteToken(rawToken);
  const now = Date.now();
  const days = parsed.data.expiresInDays === undefined ? 7 : parsed.data.expiresInDays;
  const expiresAt = days === null ? null : now + days * 24 * 60 * 60 * 1000;
  const label = parsed.data.label && parsed.data.label.length > 0 ? parsed.data.label : null;

  const [inserted] = await db
    .insert(inviteTokens)
    .values({
      id: crypto.randomUUID(),
      tokenHash,
      label,
      createdByUserId: req.user!.id,
      usedByUserId: null,
      usedAt: null,
      expiresAt,
      createdAt: now,
    })
    .returning();

  if (!inserted) {
    throw new HttpError(500, 'Failed to create invite token');
  }

  const invitePath = `/register?token=${encodeURIComponent(rawToken)}`;
  const { publicBaseUrl } = await getPublicBaseUrlSetting();

  res.status(201).json({
    invite: {
      id: inserted.id,
      label: inserted.label ?? null,
      createdByUserId: inserted.createdByUserId,
      usedByUserId: inserted.usedByUserId ?? null,
      usedByUsername: null,
      usedAt: inserted.usedAt ?? null,
      expiresAt: inserted.expiresAt ?? null,
      createdAt: inserted.createdAt,
    },
    token: rawToken,
    invitePath,
    inviteUrl: publicBaseUrl ? `${publicBaseUrl}${invitePath}` : null,
  });
});

adminInvitesRouter.delete('/:id', async (req, res) => {
  const id = getParam(req.params.id, 'id');
  const [deleted] = await db.delete(inviteTokens).where(eq(inviteTokens.id, id)).returning({ id: inviteTokens.id });
  if (!deleted) {
    throw new HttpError(404, 'Invite not found');
  }
  res.json({ ok: true });
});
