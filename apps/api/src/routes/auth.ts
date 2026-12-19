import crypto from 'node:crypto';
import { and, count, eq, isNull } from 'drizzle-orm';
import { Router } from 'express';
import { LoginRequestSchema, RegisterRequestSchema, SetupRequestSchema } from '@seanic-view/shared';
import { clearSessionCookie, setSessionCookie, signSessionToken } from '../auth/jwt.js';
import {
  createRateLimiter,
  loadRequestUser,
  recordLastActiveNow,
  requireAuth,
  toPublicUser,
  touchLastActive,
} from '../auth/middleware.js';
import { hashInviteToken, hashPassword, verifyPassword } from '../auth/password.js';
import { db } from '../db/index.js';
import { inviteTokens, users } from '../db/schema.js';
import { formatZodError, getParam, HttpError } from '../utils/http.js';

export const authRouter = Router();

const authRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many authentication attempts. Please wait a few minutes and try again.',
});

async function getUserCount(): Promise<number> {
  const [row] = await db.select({ total: count() }).from(users);
  return row?.total ?? 0;
}

authRouter.get('/status', async (req, res) => {
  const totalUsers = await getUserCount();
  if (totalUsers === 0) {
    res.json({ needsSetup: true, user: null });
    return;
  }
  const user = await loadRequestUser(req);
  res.json({ needsSetup: false, user });
});

authRouter.post('/setup', authRateLimit, async (req, res) => {
  const parsed = SetupRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const normalizedUsername = parsed.data.username.toLowerCase();
  const displayName = parsed.data.displayName.trim();
  const passwordHash = hashPassword(parsed.data.password);
  const now = Date.now();
  const id = crypto.randomUUID();

  const created = await db.transaction(async (tx) => {
    const [existingCount] = await tx.select({ total: count() }).from(users);
    if ((existingCount?.total ?? 0) > 0) {
      throw new HttpError(403, 'Initial setup has already been completed');
    }

    const [inserted] = await tx
      .insert(users)
      .values({
        id,
        username: normalizedUsername,
        displayName,
        passwordHash,
        role: 'ADMIN',
        themeId: 'modern-dark',
        isActive: true,
        lastActiveAt: now,
        createdAt: now,
      })
      .returning();

    if (!inserted) {
      throw new HttpError(500, 'Failed to create administrator account');
    }
    return inserted;
  });

  const token = signSessionToken({ sub: created.id, role: created.role, tv: created.tokenVersion });
  setSessionCookie(req, res, token);
  touchLastActive(created.id);
  res.status(201).json({ user: toPublicUser(created) });
});

authRouter.post('/login', authRateLimit, async (req, res) => {
  const parsed = LoginRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const normalizedUsername = parsed.data.username.toLowerCase();
  const [userRow] = await db.select().from(users).where(eq(users.username, normalizedUsername)).limit(1);

  if (!userRow || !verifyPassword(parsed.data.password, userRow.passwordHash)) {
    throw new HttpError(401, 'Invalid username or password');
  }

  if (!userRow.isActive) {
    throw new HttpError(403, 'This account has been deactivated');
  }

  const token = signSessionToken({ sub: userRow.id, role: userRow.role, tv: userRow.tokenVersion });
  setSessionCookie(req, res, token);
  const now = await recordLastActiveNow(userRow.id);
  res.json({ user: toPublicUser({ ...userRow, lastActiveAt: now }) });
});

authRouter.post('/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

authRouter.get('/invite/:token', async (req, res) => {
  const rawToken = getParam(req.params.token, 'token').trim();
  if (rawToken.length < 10) {
    res.json({ valid: false, reason: 'Invalid invite link' });
    return;
  }

  const tokenHash = hashInviteToken(rawToken);
  const [invite] = await db
    .select()
    .from(inviteTokens)
    .where(eq(inviteTokens.tokenHash, tokenHash))
    .limit(1);

  if (!invite) {
    res.json({ valid: false, reason: 'Invite link not found' });
    return;
  }
  if (invite.usedByUserId !== null) {
    res.json({ valid: false, reason: 'This invite link has already been used' });
    return;
  }
  if (invite.expiresAt !== null && invite.expiresAt <= Date.now()) {
    res.json({ valid: false, reason: 'This invite link has expired' });
    return;
  }

  res.json({
    valid: true,
    label: invite.label ?? null,
    expiresAt: invite.expiresAt ?? null,
  });
});

authRouter.post('/register', authRateLimit, async (req, res) => {
  const parsed = RegisterRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const totalUsers = await getUserCount();
  if (totalUsers === 0) {
    throw new HttpError(403, 'Complete initial administrator setup before registering members');
  }

  const tokenHash = hashInviteToken(parsed.data.token.trim());
  const normalizedUsername = parsed.data.username.toLowerCase();
  const displayName = parsed.data.displayName.trim();
  const passwordHash = hashPassword(parsed.data.password);
  const now = Date.now();
  const newUserId = crypto.randomUUID();

  const created = await db.transaction(async (tx) => {
    const [invite] = await tx
      .select()
      .from(inviteTokens)
      .where(eq(inviteTokens.tokenHash, tokenHash))
      .limit(1);

    if (!invite) {
      throw new HttpError(403, 'Invalid invite token');
    }
    if (invite.usedByUserId !== null) {
      throw new HttpError(403, 'This invite link has already been used');
    }
    if (invite.expiresAt !== null && invite.expiresAt <= now) {
      throw new HttpError(403, 'This invite link has expired');
    }

    const [existingUser] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, normalizedUsername))
      .limit(1);
    if (existingUser) {
      throw new HttpError(409, 'That username is already taken');
    }

    const [insertedUser] = await tx
      .insert(users)
      .values({
        id: newUserId,
        username: normalizedUsername,
        displayName,
        passwordHash,
        role: 'MEMBER',
        themeId: 'modern-dark',
        isActive: true,
        lastActiveAt: now,
        createdAt: now,
      })
      .returning();

    if (!insertedUser) {
      throw new HttpError(500, 'Failed to create account');
    }

    // Atomically mark invite consumed; throws to roll back user insert on race
    const [consumed] = await tx
      .update(inviteTokens)
      .set({ usedByUserId: insertedUser.id, usedAt: now })
      .where(and(eq(inviteTokens.id, invite.id), isNull(inviteTokens.usedByUserId)))
      .returning({ id: inviteTokens.id });

    if (!consumed) {
      throw new HttpError(403, 'This invite link has already been used');
    }

    return insertedUser;
  });

  const sessionToken = signSessionToken({ sub: created.id, role: created.role, tv: created.tokenVersion });
  setSessionCookie(req, res, sessionToken);
  touchLastActive(created.id);
  res.status(201).json({ user: toPublicUser(created) });
});
