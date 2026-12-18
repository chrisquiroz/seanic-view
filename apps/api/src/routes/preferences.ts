import { eq } from 'drizzle-orm';
import { Router } from 'express';
import {
  DEFAULT_READER_PREFERENCES,
  ReaderPreferencesSchema,
  UpdateReaderPreferencesRequestSchema,
  type ReaderPreferences,
} from '@seanic-view/shared';
import { requireAuth } from '../auth/middleware.js';
import { db } from '../db/index.js';
import { userPreferences } from '../db/schema.js';
import { formatZodError, HttpError } from '../utils/http.js';

export const preferencesRouter = Router();

preferencesRouter.use(requireAuth);

function parseStoredPreferences(raw: string | undefined): ReaderPreferences {
  if (!raw) return { ...DEFAULT_READER_PREFERENCES };
  try {
    const json: unknown = JSON.parse(raw);
    const parsed = ReaderPreferencesSchema.safeParse(json);
    return parsed.success ? parsed.data : { ...DEFAULT_READER_PREFERENCES };
  } catch {
    return { ...DEFAULT_READER_PREFERENCES };
  }
}

preferencesRouter.get('/preferences', async (req, res) => {
  const [row] = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, req.user!.id))
    .limit(1);

  res.json({
    preferences: parseStoredPreferences(row?.preferencesJson),
    updatedAt: row?.updatedAt ?? null,
  });
});

preferencesRouter.put('/preferences', async (req, res) => {
  const parsed = UpdateReaderPreferencesRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const userId = req.user!.id;
  const [existing] = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1);

  const current = parseStoredPreferences(existing?.preferencesJson);
  const merged = ReaderPreferencesSchema.parse({ ...current, ...parsed.data });
  const now = Date.now();

  await db
    .insert(userPreferences)
    .values({
      userId,
      preferencesJson: JSON.stringify(merged),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [userPreferences.userId],
      set: {
        preferencesJson: JSON.stringify(merged),
        updatedAt: now,
      },
    });

  res.json({ preferences: merged, updatedAt: now });
});
