import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { and, asc, count, eq, isNull } from 'drizzle-orm';
import { Router } from 'express';
import { CreateLibraryRootRequestSchema } from '@seanic-view/shared';
import { requireAdmin, requireAuth } from '../auth/middleware.js';
import { coversCacheDir } from '../config.js';
import { db } from '../db/index.js';
import { issues, libraryRoots, readingListItems, series } from '../db/schema.js';
import { deleteCustomCoverFile } from '../services/customCoverService.js';
import { pageCacheService } from '../services/pageCacheService.js';
import { formatZodError, getParam, HttpError } from '../utils/http.js';
import { normalizeFsPath, pathKey } from '../utils/paths.js';

export const adminLibrariesRouter = Router();

adminLibrariesRouter.use(requireAuth, requireAdmin);

adminLibrariesRouter.get('/', async (_req, res) => {
  const roots = await db.select().from(libraryRoots).orderBy(asc(libraryRoots.name));

  const seriesCounts = await db
    .select({ libraryRootId: series.libraryRootId, total: count() })
    .from(series)
    .groupBy(series.libraryRootId);

  const issueCounts = await db
    .select({ libraryRootId: issues.libraryRootId, total: count() })
    .from(issues)
    .groupBy(issues.libraryRootId);

  const seriesMap = new Map(seriesCounts.map((r) => [r.libraryRootId, r.total]));
  const issueMap = new Map(issueCounts.map((r) => [r.libraryRootId, r.total]));

  res.json({
    libraries: roots.map((root) => ({
      ...root,
      seriesCount: seriesMap.get(root.id) ?? 0,
      issueCount: issueMap.get(root.id) ?? 0,
    })),
  });
});

adminLibrariesRouter.post('/', async (req, res) => {
  const parsed = CreateLibraryRootRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const prepared =
    process.platform === 'win32' && /^[a-zA-Z]:$/.test(parsed.data.path)
      ? `${parsed.data.path}\\`
      : parsed.data.path;
  const normalizedPath = normalizeFsPath(prepared);

  try {
    const stat = await fs.stat(normalizedPath);
    if (!stat.isDirectory()) {
      throw new HttpError(400, 'Selected path must be a folder');
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'Selected folder does not exist or cannot be accessed');
  }

  const existingRoots = await db.select().from(libraryRoots);
  const candidateKey = pathKey(normalizedPath);
  if (existingRoots.some((r) => pathKey(r.path) === candidateKey)) {
    throw new HttpError(409, 'This folder is already registered as a library root');
  }

  const [inserted] = await db
    .insert(libraryRoots)
    .values({
      id: crypto.randomUUID(),
      name: parsed.data.name.trim(),
      path: normalizedPath,
      mediaType: parsed.data.mediaType,
      createdAt: Date.now(),
    })
    .returning();

  if (!inserted) {
    throw new HttpError(500, 'Failed to save library root');
  }

  res.status(201).json({
    library: {
      ...inserted,
      seriesCount: 0,
      issueCount: 0,
    },
  });
});

adminLibrariesRouter.delete('/:id', async (req, res) => {
  const id = getParam(req.params.id, 'id');

  const [existing] = await db.select().from(libraryRoots).where(eq(libraryRoots.id, id)).limit(1);
  if (!existing) {
    throw new HttpError(404, 'Library root not found');
  }

  const [rootIssues, rootSeries] = await Promise.all([
    db
      .select({ id: issues.id, coverPath: issues.coverPath })
      .from(issues)
      .where(eq(issues.libraryRootId, id)),
    db
      .select({ customCoverPath: series.customCoverPath })
      .from(series)
      .where(eq(series.libraryRootId, id)),
  ]);

  await db.delete(libraryRoots).where(eq(libraryRoots.id, id));
  await db
    .update(readingListItems)
    .set({ matchStatus: 'MISSING' })
    .where(and(isNull(readingListItems.issueId), eq(readingListItems.matchStatus, 'MATCHED')));

  // Clean up only Seanic View's cached files; never touch original media on disk
  const issueIds = rootIssues.map((row) => row.id);
  await Promise.allSettled([
    ...rootIssues.map(async (row) => {
      if (!row.coverPath) return;
      await fs.unlink(path.join(coversCacheDir, row.coverPath)).catch(() => undefined);
    }),
    ...rootSeries.map(async (row) => {
      if (!row.customCoverPath) return;
      await deleteCustomCoverFile(row.customCoverPath);
    }),
    pageCacheService.evictIssues(issueIds),
  ]);

  res.json({ ok: true });
});
