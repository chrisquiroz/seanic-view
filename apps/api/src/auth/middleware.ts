import { eq } from 'drizzle-orm';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { User } from '@seanic-view/shared';
import { db } from '../db/index.js';
import { users, type UserRow } from '../db/schema.js';
import { HttpError } from '../utils/http.js';
import { SESSION_COOKIE_NAME, verifySessionToken } from './jwt.js';

declare global {
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

const LAST_ACTIVE_THROTTLE_MS = 5 * 60 * 1000;
const lastActiveCache = new Map<string, number>();

export function toPublicUser(row: UserRow): User {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    role: row.role,
    themeId: row.themeId,
    isActive: row.isActive,
    lastActiveAt: row.lastActiveAt ?? null,
    createdAt: row.createdAt,
  };
}

export function touchLastActive(userId: string): void {
  const now = Date.now();
  const prev = lastActiveCache.get(userId);
  if (prev !== undefined && now - prev < LAST_ACTIVE_THROTTLE_MS) {
    return;
  }
  lastActiveCache.set(userId, now);
  void db
    .update(users)
    .set({ lastActiveAt: now })
    .where(eq(users.id, userId))
    .catch((err) => {
      lastActiveCache.delete(userId);
      console.warn('[auth] Failed to update lastActiveAt:', err);
    });
}

export function clearLastActiveCache(userId: string): void {
  lastActiveCache.delete(userId);
}

export async function recordLastActiveNow(userId: string): Promise<number> {
  const now = Date.now();
  lastActiveCache.set(userId, now);
  try {
    await db.update(users).set({ lastActiveAt: now }).where(eq(users.id, userId));
  } catch (err) {
    lastActiveCache.delete(userId);
    console.warn('[auth] Failed to record lastActiveAt:', err);
  }
  return now;
}

export async function loadRequestUser(req: Request): Promise<User | null> {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const rawToken = cookies?.[SESSION_COOKIE_NAME];
  if (typeof rawToken !== 'string' || rawToken.length === 0) {
    return null;
  }

  const payload = verifySessionToken(rawToken);
  if (!payload) {
    return null;
  }

  const [row] = await db.select().from(users).where(eq(users.id, payload.sub)).limit(1);
  if (!row || !row.isActive || payload.tv !== row.tokenVersion) {
    return null;
  }

  const user = toPublicUser(row);
  req.user = user;
  touchLastActive(user.id);
  return user;
}

export const requireAuth: RequestHandler = async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const user = await loadRequestUser(req);
    if (!user) {
      throw new HttpError(401, 'Authentication required');
    }
    next();
  } catch (err) {
    next(err);
  }
};

export const requireAdmin: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) {
    next(new HttpError(401, 'Authentication required'));
    return;
  }
  if (req.user.role !== 'ADMIN') {
    next(new HttpError(403, 'Administrator access required'));
    return;
  }
  next();
};

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: { windowMs: number; max: number; message?: string }): RequestHandler {
  const buckets = new Map<string, RateBucket>();
  let lastPrune = Date.now();

  return (req: Request, _res: Response, next: NextFunction) => {
    const now = Date.now();
    if (now - lastPrune > options.windowMs) {
      for (const [key, bucket] of buckets.entries()) {
        if (bucket.resetAt <= now) {
          buckets.delete(key);
        }
      }
      lastPrune = now;
    }

    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    existing.count += 1;
    if (existing.count > options.max) {
      next(new HttpError(429, options.message ?? 'Too many requests, please try again shortly'));
      return;
    }

    next();
  };
}
