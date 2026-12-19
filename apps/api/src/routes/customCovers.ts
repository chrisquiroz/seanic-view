import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { db } from '../db/index.js';
import { franchiseMeta, series } from '../db/schema.js';
import { normalizeFranchiseKey, readCustomCoverFile } from '../services/customCoverService.js';
import { getParam, HttpError } from '../utils/http.js';

export const customCoversRouter = Router();

customCoversRouter.use(requireAuth);

customCoversRouter.get('/franchises/:franchiseName/cover', async (req, res) => {
  const rawName = getParam(req.params.franchiseName, 'franchiseName');
  const key = normalizeFranchiseKey(rawName);
  if (!key) {
    throw new HttpError(400, 'Franchise name is required');
  }

  const [meta] = await db
    .select({ customCoverPath: franchiseMeta.customCoverPath })
    .from(franchiseMeta)
    .where(eq(franchiseMeta.franchiseKey, key))
    .limit(1);

  if (!meta?.customCoverPath) {
    throw new HttpError(404, 'Custom franchise cover not found');
  }

  const file = await readCustomCoverFile(meta.customCoverPath);
  if (!file) {
    throw new HttpError(404, 'Custom franchise cover file missing');
  }

  if (req.headers['if-none-match'] === file.etag) {
    res.status(304).end();
    return;
  }

  res.setHeader('Content-Type', 'image/webp');
  res.setHeader('Cache-Control', 'private, max-age=604800');
  res.setHeader('ETag', file.etag);
  res.send(file.buffer);
});

customCoversRouter.get('/series/:id/cover', async (req, res) => {
  const id = getParam(req.params.id, 'id');

  const [row] = await db
    .select({ customCoverPath: series.customCoverPath })
    .from(series)
    .where(eq(series.id, id))
    .limit(1);

  if (!row?.customCoverPath) {
    throw new HttpError(404, 'Custom series cover not found');
  }

  const file = await readCustomCoverFile(row.customCoverPath);
  if (!file) {
    throw new HttpError(404, 'Custom series cover file missing');
  }

  if (req.headers['if-none-match'] === file.etag) {
    res.status(304).end();
    return;
  }

  res.setHeader('Content-Type', 'image/webp');
  res.setHeader('Cache-Control', 'private, max-age=604800');
  res.setHeader('ETag', file.etag);
  res.send(file.buffer);
});
