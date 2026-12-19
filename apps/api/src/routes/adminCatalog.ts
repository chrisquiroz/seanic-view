import { eq } from 'drizzle-orm';
import { Router } from 'express';
import {
  UpdateFranchiseMetaRequestSchema,
  UpdateIssueMetadataRequestSchema,
  UpdateSeriesMetadataRequestSchema,
} from '@seanic-view/shared';
import { requireAdmin, requireAuth } from '../auth/middleware.js';
import { db } from '../db/index.js';
import {
  buildFranchiseCoverUrl,
  buildSeriesCoverUrl,
  toIssueDto,
  toSeriesDto,
} from '../db/mappers.js';
import { franchiseMeta, issues, series } from '../db/schema.js';
import { parseIssueNumberSort } from '../scanner/metadataParser.js';
import { buildSortTitle } from '../scanner/pathRules.js';
import {
  deleteCustomCoverFile,
  extractUploadedImageBuffer,
  hashFranchiseKey,
  normalizeFranchiseKey,
  processCustomCoverToWebp,
  saveCustomCoverFile,
} from '../services/customCoverService.js';
import { formatZodError, getParam, HttpError } from '../utils/http.js';

export const adminCatalogRouter = Router();

adminCatalogRouter.use(requireAuth, requireAdmin);

function normalizeNullableString(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function dedupeTagList(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

// --- Franchise Custom Covers & Description ---

adminCatalogRouter.post('/franchises/:franchiseName/cover', async (req, res) => {
  const displayName = getParam(req.params.franchiseName, 'franchiseName').trim();
  const franchiseKey = normalizeFranchiseKey(displayName);
  if (!franchiseKey) {
    throw new HttpError(400, 'Franchise name is required');
  }

  const rawBuffer = extractUploadedImageBuffer(req);
  const webpBuffer = await processCustomCoverToWebp(rawBuffer);

  const [existing] = await db
    .select()
    .from(franchiseMeta)
    .where(eq(franchiseMeta.franchiseKey, franchiseKey))
    .limit(1);

  const { fileName, timestamp } = await saveCustomCoverFile(
    `franchise_${hashFranchiseKey(franchiseKey)}`,
    webpBuffer
  );

  if (existing) {
    await db
      .update(franchiseMeta)
      .set({
        displayName: existing.displayName || displayName,
        customCoverPath: fileName,
        updatedAt: timestamp,
      })
      .where(eq(franchiseMeta.franchiseKey, franchiseKey));
    if (existing.customCoverPath && existing.customCoverPath !== fileName) {
      await deleteCustomCoverFile(existing.customCoverPath);
    }
  } else {
    await db.insert(franchiseMeta).values({
      franchiseKey,
      displayName,
      description: null,
      customCoverPath: fileName,
      updatedAt: timestamp,
    });
  }

  const effectiveDisplayName = existing?.displayName || displayName;
  const { customCoverUrl, customCoverUpdatedAt } = buildFranchiseCoverUrl(
    effectiveDisplayName,
    fileName,
    timestamp
  );

  res.json({ customCoverUrl, customCoverUpdatedAt });
});

adminCatalogRouter.delete('/franchises/:franchiseName/cover', async (req, res) => {
  const displayName = getParam(req.params.franchiseName, 'franchiseName').trim();
  const franchiseKey = normalizeFranchiseKey(displayName);
  if (!franchiseKey) {
    throw new HttpError(400, 'Franchise name is required');
  }

  const [existing] = await db
    .select()
    .from(franchiseMeta)
    .where(eq(franchiseMeta.franchiseKey, franchiseKey))
    .limit(1);

  if (existing?.customCoverPath) {
    await deleteCustomCoverFile(existing.customCoverPath);
    if (!existing.description) {
      await db.delete(franchiseMeta).where(eq(franchiseMeta.franchiseKey, franchiseKey));
    } else {
      await db
        .update(franchiseMeta)
        .set({ customCoverPath: null, updatedAt: Date.now() })
        .where(eq(franchiseMeta.franchiseKey, franchiseKey));
    }
  }

  res.json({ customCoverUrl: null, customCoverUpdatedAt: null });
});

adminCatalogRouter.patch('/franchises/:franchiseName/meta', async (req, res) => {
  const displayName = getParam(req.params.franchiseName, 'franchiseName').trim();
  const franchiseKey = normalizeFranchiseKey(displayName);
  if (!franchiseKey) {
    throw new HttpError(400, 'Franchise name is required');
  }

  const parsed = UpdateFranchiseMetaRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const description = normalizeNullableString(parsed.data.description) ?? null;
  const now = Date.now();

  const [existing] = await db
    .select()
    .from(franchiseMeta)
    .where(eq(franchiseMeta.franchiseKey, franchiseKey))
    .limit(1);

  if (existing) {
    await db
      .update(franchiseMeta)
      .set({
        displayName: existing.displayName || displayName,
        description,
        updatedAt: now,
      })
      .where(eq(franchiseMeta.franchiseKey, franchiseKey));
  } else {
    await db.insert(franchiseMeta).values({
      franchiseKey,
      displayName,
      description,
      customCoverPath: null,
      updatedAt: now,
    });
  }

  const effectiveDisplayName = existing?.displayName || displayName;
  const { customCoverUrl, customCoverUpdatedAt } = buildFranchiseCoverUrl(
    effectiveDisplayName,
    existing?.customCoverPath ?? null,
    now
  );

  res.json({
    franchise: {
      franchiseKey,
      displayName: effectiveDisplayName,
      description,
      customCoverUrl,
      customCoverUpdatedAt,
      updatedAt: now,
    },
  });
});

// --- Series Custom Covers & Metadata ---

adminCatalogRouter.post('/series/:id/cover', async (req, res) => {
  const id = getParam(req.params.id, 'id');
  const [existing] = await db.select().from(series).where(eq(series.id, id)).limit(1);
  if (!existing) {
    throw new HttpError(404, 'Series not found');
  }

  const rawBuffer = extractUploadedImageBuffer(req);
  const webpBuffer = await processCustomCoverToWebp(rawBuffer);
  const { fileName, timestamp } = await saveCustomCoverFile(`series_${id}`, webpBuffer);

  await db
    .update(series)
    .set({
      customCoverPath: fileName,
      updatedAt: timestamp,
    })
    .where(eq(series.id, id));

  if (existing.customCoverPath && existing.customCoverPath !== fileName) {
    await deleteCustomCoverFile(existing.customCoverPath);
  }

  const { customCoverUrl, customCoverUpdatedAt } = buildSeriesCoverUrl(id, fileName, timestamp);
  res.json({ customCoverUrl, customCoverUpdatedAt });
});

adminCatalogRouter.delete('/series/:id/cover', async (req, res) => {
  const id = getParam(req.params.id, 'id');
  const [existing] = await db.select().from(series).where(eq(series.id, id)).limit(1);
  if (!existing) {
    throw new HttpError(404, 'Series not found');
  }

  if (existing.customCoverPath) {
    await deleteCustomCoverFile(existing.customCoverPath);
    await db
      .update(series)
      .set({ customCoverPath: null, updatedAt: Date.now() })
      .where(eq(series.id, id));
  }

  res.json({ customCoverUrl: null, customCoverUpdatedAt: null });
});

adminCatalogRouter.patch('/series/:id/metadata', async (req, res) => {
  const id = getParam(req.params.id, 'id');
  const parsed = UpdateSeriesMetadataRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const [existing] = await db.select().from(series).where(eq(series.id, id)).limit(1);
  if (!existing) {
    throw new HttpError(404, 'Series not found');
  }

  const data = parsed.data;
  const now = Date.now();
  const patch: Partial<typeof series.$inferInsert> = {
    metadataLocked: data.metadataLocked !== undefined ? data.metadataLocked : true,
    metadataUpdatedAt: now,
    updatedAt: now,
  };

  if (data.title !== undefined) {
    patch.title = data.title;
    if (data.sortTitle === undefined) {
      patch.sortTitle = buildSortTitle(data.title);
    }
  }
  if (data.sortTitle !== undefined) {
    patch.sortTitle = data.sortTitle;
  }
  if (data.franchiseGroup !== undefined) {
    patch.franchiseGroup = normalizeNullableString(data.franchiseGroup) ?? null;
  }
  if (data.mediaType !== undefined) {
    patch.mediaType = data.mediaType;
  }
  if (data.publisher !== undefined) {
    patch.publisher = normalizeNullableString(data.publisher) ?? null;
  }
  if (data.startYear !== undefined) {
    patch.startYear = data.startYear;
  }
  if (data.summary !== undefined) {
    patch.summary = normalizeNullableString(data.summary) ?? null;
  }
  if (data.releaseDate !== undefined) {
    patch.releaseDate = normalizeNullableString(data.releaseDate) ?? null;
  }
  if (data.characters !== undefined) {
    patch.characters = JSON.stringify(dedupeTagList(data.characters));
  }
  if (data.teams !== undefined) {
    patch.teams = JSON.stringify(dedupeTagList(data.teams));
  }
  if (data.storyArcs !== undefined) {
    patch.storyArcs = JSON.stringify(dedupeTagList(data.storyArcs));
  }

  const [updated] = await db
    .update(series)
    .set(patch)
    .where(eq(series.id, id))
    .returning();

  if (!updated) {
    throw new HttpError(500, 'Failed to update series metadata');
  }

  res.json({ series: toSeriesDto(updated) });
});

// --- Issue Metadata ---

adminCatalogRouter.patch('/issues/:id/metadata', async (req, res) => {
  const id = getParam(req.params.id, 'id');
  const parsed = UpdateIssueMetadataRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const [existing] = await db.select().from(issues).where(eq(issues.id, id)).limit(1);
  if (!existing) {
    throw new HttpError(404, 'Issue not found');
  }

  const data = parsed.data;
  const now = Date.now();
  const patch: Partial<typeof issues.$inferInsert> = {
    metadataLocked: data.metadataLocked !== undefined ? data.metadataLocked : true,
    updatedAt: now,
  };

  if (data.title !== undefined) {
    patch.title = data.title;
  }
  if (data.issueNumberText !== undefined) {
    const cleanNum = normalizeNullableString(data.issueNumberText) ?? null;
    patch.issueNumberText = cleanNum;
    // Safeguard 3: auto-recompute issueNumberSort whenever issueNumberText changes and sort wasn't explicitly set
    if (data.issueNumberSort === undefined) {
      patch.issueNumberSort = cleanNum ? parseIssueNumberSort(cleanNum) : null;
    }
  }
  if (data.issueNumberSort !== undefined) {
    patch.issueNumberSort = data.issueNumberSort;
  }
  if (data.volume !== undefined) {
    patch.volume = data.volume;
  }
  if (data.year !== undefined) {
    patch.year = data.year;
  }
  if (data.releaseDate !== undefined) {
    patch.releaseDate = normalizeNullableString(data.releaseDate) ?? null;
  }
  if (data.writer !== undefined) {
    patch.writer = normalizeNullableString(data.writer) ?? null;
  }
  if (data.penciller !== undefined) {
    patch.penciller = normalizeNullableString(data.penciller) ?? null;
  }
  if (data.publisher !== undefined) {
    patch.publisher = normalizeNullableString(data.publisher) ?? null;
  }
  if (data.summary !== undefined) {
    patch.summary = normalizeNullableString(data.summary) ?? null;
  }
  if (data.characters !== undefined) {
    patch.characters = JSON.stringify(dedupeTagList(data.characters));
  }
  if (data.teams !== undefined) {
    patch.teams = JSON.stringify(dedupeTagList(data.teams));
  }
  if (data.storyArcs !== undefined) {
    patch.storyArcs = JSON.stringify(dedupeTagList(data.storyArcs));
  }
  if (data.tags !== undefined) {
    patch.tags = JSON.stringify(dedupeTagList(data.tags));
  }

  const [updated] = await db
    .update(issues)
    .set(patch)
    .where(eq(issues.id, id))
    .returning();

  if (!updated) {
    throw new HttpError(500, 'Failed to update issue metadata');
  }

  res.json({ issue: toIssueDto(updated) });
});
