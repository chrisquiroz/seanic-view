import fs from 'node:fs/promises';
import path from 'node:path';
import { and, asc, eq } from 'drizzle-orm';
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { coversCacheDir } from '../config.js';
import { db } from '../db/index.js';
import { parsePagesJson, toBookmarkDto, toIssueDto, toProgressDto } from '../db/mappers.js';
import { bookmarks, issues, issueSkippedPages, readingProgress, series } from '../db/schema.js';
import { getOrProbeManifestPages } from '../services/manifestService.js';
import {
  buildPageCacheKey,
  clampPageQuality,
  clampPageWidth,
  generateAndSaveCover,
  pageCacheService,
} from '../services/pageCacheService.js';
import { getOrDetectPagePanels } from '../services/panelDetectionService.js';
import { getParam, HttpError } from '../utils/http.js';
import { findSiblingIssueNavigation } from './library.js';
import { resolveReadingListNavigation } from './readingLists.js';

export const mediaRouter = Router();

mediaRouter.use(requireAuth);

const inFlightCovers = new Map<string, Promise<Buffer>>();

mediaRouter.get('/:id/cover', async (req, res) => {
  const id = getParam(req.params.id, 'id');
  const [issueRow] = await db.select().from(issues).where(eq(issues.id, id)).limit(1);
  if (!issueRow) {
    throw new HttpError(404, 'Issue not found');
  }

  const etag = `"cover-${issueRow.id}-${Math.trunc(issueRow.fileMtimeMs)}"`;
  if (req.get('if-none-match') === etag) {
    res.status(304).end();
    return;
  }

  let coverFile = issueRow.coverPath ? path.join(coversCacheDir, issueRow.coverPath) : null;
  let coverBuffer: Buffer | null = null;

  if (coverFile) {
    try {
      coverBuffer = await fs.readFile(coverFile);
    } catch {
      coverBuffer = null;
    }
  }

  if (!coverBuffer || coverBuffer.byteLength < 12) {
    const pages = parsePagesJson(issueRow.pagesJson);
    const firstPage = pages[0];
    if (!firstPage) {
      throw new HttpError(404, 'No cover available for this issue');
    }

    let pendingCover = inFlightCovers.get(issueRow.id);
    if (!pendingCover) {
      pendingCover = (async () => {
        const generated = await generateAndSaveCover(issueRow.id, issueRow.filePath, firstPage);
        const generatedPath = path.join(coversCacheDir, generated.coverFileName);
        const buf = await fs.readFile(generatedPath);

        await db
          .update(issues)
          .set({
            coverPath: generated.coverFileName,
            coverWidth: generated.width,
            coverHeight: generated.height,
            updatedAt: Date.now(),
          })
          .where(eq(issues.id, issueRow.id));
        return buf;
      })().finally(() => {
        inFlightCovers.delete(issueRow.id);
      });
      inFlightCovers.set(issueRow.id, pendingCover);
    }
    coverBuffer = await pendingCover;
  }

  res.setHeader('Content-Type', 'image/webp');
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'private, max-age=604800');
  res.setHeader('Content-Length', String(coverBuffer.byteLength));
  res.send(coverBuffer);
});

function parseTrimFlag(raw: unknown): boolean {
  return raw === '1' || raw === 'true' || raw === true;
}

mediaRouter.get('/:id/manifest', async (req, res) => {
  const id = getParam(req.params.id, 'id');
  const [issueRow] = await db.select().from(issues).where(eq(issues.id, id)).limit(1);
  if (!issueRow) {
    throw new HttpError(404, 'Issue not found');
  }

  const [seriesRow] = await db.select().from(series).where(eq(series.id, issueRow.seriesId)).limit(1);
  if (!seriesRow) {
    throw new HttpError(404, 'Parent series not found');
  }

  const userId = req.user!.id;
  const listId = typeof req.query.listId === 'string' && req.query.listId.trim() ? req.query.listId.trim() : null;

  const [skippedRows, seriesNav, listNav, progressRows, bookmarkRows] = await Promise.all([
    db
      .select({ pageIndex: issueSkippedPages.pageIndex })
      .from(issueSkippedPages)
      .where(eq(issueSkippedPages.issueId, issueRow.id)),
    findSiblingIssueNavigation(seriesRow.id, issueRow.id),
    listId ? resolveReadingListNavigation(listId, issueRow.id, userId) : Promise.resolve(null),
    db
      .select()
      .from(readingProgress)
      .where(and(eq(readingProgress.userId, userId), eq(readingProgress.issueId, issueRow.id)))
      .limit(1),
    db
      .select()
      .from(bookmarks)
      .where(and(eq(bookmarks.userId, userId), eq(bookmarks.issueId, issueRow.id)))
      .orderBy(asc(bookmarks.pageIndex)),
  ]);

  const skippedSet = new Set(skippedRows.map((r) => r.pageIndex));
  const pages = await getOrProbeManifestPages(issueRow, skippedSet);

  const progress = progressRows[0] ? toProgressDto(progressRows[0]) : null;
  const prevIssueId = listNav ? listNav.prevIssueId : seriesNav.prevIssueId;
  const nextIssueId = listNav ? listNav.nextIssueId : seriesNav.nextIssueId;

  res.json({
    issue: { ...toIssueDto(issueRow), progress },
    series: {
      id: seriesRow.id,
      title: seriesRow.title,
      mediaType: seriesRow.mediaType,
      franchiseGroup: seriesRow.franchiseGroup ?? null,
    },
    prevIssueId,
    nextIssueId,
    readingList: listNav?.readingList ?? null,
    pages,
    progress,
    bookmarks: bookmarkRows.map(toBookmarkDto),
  });
});

mediaRouter.get('/:id/pages/:pageIndex/panels', async (req, res) => {
  const id = getParam(req.params.id, 'id');
  const rawIndex = getParam(req.params.pageIndex, 'pageIndex');
  if (!/^\d+$/.test(rawIndex)) {
    throw new HttpError(400, 'Page index must be a non-negative integer');
  }
  const pageIndex = Number.parseInt(rawIndex, 10);

  const [issueRow] = await db.select().from(issues).where(eq(issues.id, id)).limit(1);
  if (!issueRow) {
    throw new HttpError(404, 'Issue not found');
  }

  const pages = parsePagesJson(issueRow.pagesJson);
  const targetPage = pages[pageIndex];
  if (!targetPage) {
    throw new HttpError(404, `Page ${pageIndex} is out of range (0..${Math.max(0, pages.length - 1)})`);
  }

  try {
    await fs.access(issueRow.filePath);
  } catch {
    throw new HttpError(404, 'Source comic file is currently unavailable on disk');
  }

  const trimmed = parseTrimFlag(req.query.trim);
  const { panels, cached } = await getOrDetectPagePanels({
    issue: issueRow,
    page: targetPage,
    trimmed,
  });

  res.setHeader('Cache-Control', 'private, max-age=604800');
  res.json({
    pageIndex,
    trimmed,
    cached,
    panels,
  });
});

mediaRouter.get('/:id/pages/:pageIndex', async (req, res) => {
  const id = getParam(req.params.id, 'id');
  const rawIndex = getParam(req.params.pageIndex, 'pageIndex');
  if (!/^\d+$/.test(rawIndex)) {
    throw new HttpError(400, 'Page index must be a non-negative integer');
  }
  const pageIndex = Number.parseInt(rawIndex, 10);

  const [issueRow] = await db.select().from(issues).where(eq(issues.id, id)).limit(1);
  if (!issueRow) {
    throw new HttpError(404, 'Issue not found');
  }

  const pages = parsePagesJson(issueRow.pagesJson);
  const targetPage = pages[pageIndex];
  if (!targetPage) {
    throw new HttpError(404, `Page ${pageIndex} is out of range (0..${Math.max(0, pages.length - 1)})`);
  }

  const width = clampPageWidth(req.query.width);
  const quality = clampPageQuality(req.query.quality);
  const trim = parseTrimFlag(req.query.trim);

  const expectedKey = buildPageCacheKey(issueRow.id, issueRow.fileMtimeMs, pageIndex, width, quality, trim);
  const etag = `"${expectedKey}"`;
  if (req.get('if-none-match') === etag) {
    res.status(304).end();
    return;
  }

  try {
    await fs.access(issueRow.filePath);
  } catch {
    throw new HttpError(404, 'Source comic file is currently unavailable on disk');
  }

  const { buffer, hit } = await pageCacheService.getOrRenderPage({
    issueId: issueRow.id,
    filePath: issueRow.filePath,
    fileMtimeMs: issueRow.fileMtimeMs,
    page: targetPage,
    width,
    quality,
    trim,
  });

  res.setHeader('Content-Type', 'image/webp');
  res.setHeader('ETag', etag);
  res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
  res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
  res.setHeader('Content-Length', String(buffer.byteLength));
  res.send(buffer);
});
